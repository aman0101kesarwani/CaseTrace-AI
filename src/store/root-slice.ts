import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { InitialRootState } from "../types";
import { api } from "@/services/api";
import { toLegacyCase } from "./case-slice";

export const fetchDashboardData = createAsyncThunk(
  "dashboard/fetchDashboardData",
  async (_, { rejectWithValue }) => {
    try {
      const [data, cases] = await Promise.all([
        api.dashboardStats(),
        api.cases(),
      ]);

      const statusCounts: Record<string, number> =
        Object.create(null);

      for (const item of cases) {
        const status = item.status?.trim().toUpperCase() || "UNKNOWN";
        statusCounts[status] = (statusCounts[status] || 0) + 1;
      }

      const ongoingCases = cases
        .filter(item =>
          ["ACTIVE", "ONGOING"].includes(
            item.status?.trim().toUpperCase() || ""
          )
        )
        .sort((a, b) => {
          const first = Date.parse(a.created_at || "") || 0;
          const second = Date.parse(b.created_at || "") || 0;
          return second - first || b.id - a.id;
        })
        .map(toLegacyCase);

      return {
        totalDocuments: data.total_documents,
        totalCases: data.total_cases,
        totalOngoingCases: data.total_ongoing_cases,
        totalUsers: data.total_users,
        totalOngoingCasesData: ongoingCases,
        casesCountByLabel: { ...statusCounts },
      };
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Failed to load dashboard");
    }
  }
);

const initialState: InitialRootState = {
  totalDocuments: 0, totalCases: 0, totalOngoingCases: 0, totalUsers: 0,
  totalOngoingCasesData: [], casesCountByLabel: {}, isDashboardDataLoading: false, isDashboardDataError: null,
};

const rootSlice = createSlice({
  name: "rootState", initialState,
  reducers: {
    setStats: (state, { payload }) => Object.assign(state, payload),
  },
  extraReducers: builder => {
    builder.addCase(fetchDashboardData.pending, state => { state.isDashboardDataLoading = true; state.isDashboardDataError = null; })
      .addCase(fetchDashboardData.fulfilled, (state, { payload }) => { state.isDashboardDataLoading = false; Object.assign(state, payload); })
      .addCase(fetchDashboardData.rejected, (state, { payload }) => { state.isDashboardDataLoading = false; state.isDashboardDataError = payload as string; });
  },
});

export const { setStats } = rootSlice.actions;
export default rootSlice.reducer;

import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { CourtCaseWithId, InitialCaseState } from "../types";
import { api, ApiCase } from "@/services/api";

export function toLegacyCase(c: ApiCase): CourtCaseWithId {
  return {
    id: String(c.id),
    Title: c.title || `Case ${c.id}`,
    Nature: c.case_type || "",
    label: c.status || "ACTIVE",
    CompanyName: "",
    Year: c.created_at ? new Date(c.created_at).getFullYear() : 0,
    CaseNumber: c.case_number || `CASE-${c.id}`,
    CourtHouse: c.jurisdiction || "",
    FacilityNumber: "",
    Value: "",
    FirstDefendantName: "",
    FiledOn: c.created_at ? new Date(c.created_at).toLocaleDateString() : "",
    SupportDate: "",
    PreviousDate: "",
    PreviousStep: "",
    NextDate: "",
    NextStep: "",
    Remark: c.description || "",
  };
}

export const fetchCasesData = createAsyncThunk(
  "cases/fetchCasesData",
  async (_, { rejectWithValue }) => {
    try {
      const fetchedCases = await api.cases();
      return fetchedCases.map(toLegacyCase);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to load cases";
      return rejectWithValue(message);
    }
  }
);

type CaseRequestState = InitialCaseState & {
  activeRequestId: string | null;
  hasLoadedCases: boolean;
};

const initialState: CaseRequestState = {
  activeRequestId: null,
  hasLoadedCases: false,
  cases: [],
  selectedCase: null,
  isCasesDataLoading: false,
  isCasesDataError: null,
};

const caseSlice = createSlice({
  name: "caseState",
  initialState,
  reducers: {
    setCases: (state, { payload }) => { state.cases = payload; },
    setSelectedCase: (state, { payload }) => { state.selectedCase = payload; },
    clearCases: (state) => {
      state.cases = [];
      state.selectedCase = null;
      state.activeRequestId = null;
      state.hasLoadedCases = false;
      state.isCasesDataLoading = false;
      state.isCasesDataError = null;
    },
    clearSelectedCase: (state) => { state.selectedCase = null; },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchCasesData.pending, (state, action) => {
        state.activeRequestId = action.meta.requestId;
        state.isCasesDataLoading = true;
        state.isCasesDataError = null;
      })
      .addCase(fetchCasesData.fulfilled, (state, action) => {
        if (state.activeRequestId !== action.meta.requestId) {
          return;
        }

        state.activeRequestId = null;
        state.isCasesDataLoading = false;
        state.isCasesDataError = null;
        state.hasLoadedCases = true;
        state.cases = action.payload;
      })
      .addCase(fetchCasesData.rejected, (state, action) => {
        if (state.activeRequestId !== action.meta.requestId) {
          return;
        }

        state.activeRequestId = null;
        state.isCasesDataLoading = false;

        if (action.meta.aborted) {
          return;
        }

        state.cases = [];
        state.selectedCase = null;
        state.hasLoadedCases = false;
        state.isCasesDataError =
          typeof action.payload === "string"
            ? action.payload
            : action.error.message || "Failed to load cases";
      });
  },
});

export const { setCases, clearCases, setSelectedCase, clearSelectedCase } = caseSlice.actions;
export default caseSlice.reducer;

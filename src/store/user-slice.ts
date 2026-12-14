import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { api, type ApiUser } from "@/services/api";
import { USER_ROLE } from "@/enums";

import { InitialUsersState, User } from "../types";

type UsersState = InitialUsersState & {
  activeRequestId: string | null;
};

function toUser(user: ApiUser): User {
  return {
    id: String(user.id),
    name: user.name,
    email: user.email,
    role: user.role,
    company: user.company ?? "",
  };
}

export const fetchUsersData = createAsyncThunk<
  User[],
  void,
  {
    state: { usersState: UsersState };
    rejectValue: string;
  }
>(
  "users/fetchUsersData",
  async (_, { rejectWithValue, signal }) => {
    try {
      const users = await api.listUsers(signal);
      return users.map(toUser);
    } catch (error) {
      return rejectWithValue(
        error instanceof Error
          ? error.message
          : "Failed to load users."
      );
    }
  },
  {
    condition: (_, { getState }) =>
      getState().usersState.loggedInUser?.role === USER_ROLE.ADMIN,
  }
);

const initialState: UsersState = {
  users: [],
  loggedInUser: null,
  selectedUser: null,
  isUsersDataLoading: false,
  isUsersDataError: null,
  activeRequestId: null,
};

const userSlice = createSlice({
  name: "userState",
  initialState,
  reducers: {
    setUsers: (state, { payload }) => {
      state.users = payload;
    },

    setLoggedInUser: (state, { payload }) => {
      state.loggedInUser = payload;
    },

    setSelectedUser: (state, { payload }) => {
      state.selectedUser = payload;
    },

    clearUsers: (state) => {
      state.users = [];
      state.selectedUser = null;
      state.activeRequestId = null;
      state.isUsersDataLoading = false;
      state.isUsersDataError = null;
    },

    logoutUser: (state) => {
      state.loggedInUser = null;
      state.users = [];
      state.selectedUser = null;
      state.activeRequestId = null;
      state.isUsersDataLoading = false;
      state.isUsersDataError = null;
    },

    clearSelectedUser: (state) => {
      state.selectedUser = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchUsersData.pending, (state, action) => {
        state.activeRequestId = action.meta.requestId;
        state.isUsersDataLoading = true;
        state.isUsersDataError = null;
      })
      .addCase(fetchUsersData.fulfilled, (state, action) => {
        if (state.activeRequestId !== action.meta.requestId) {
          return;
        }

        state.activeRequestId = null;
        state.isUsersDataLoading = false;

        if (state.loggedInUser?.role === USER_ROLE.ADMIN) {
          state.users = action.payload;
        } else {
          state.users = [];
        }
      })
      .addCase(fetchUsersData.rejected, (state, action) => {
        if (state.activeRequestId !== action.meta.requestId) {
          return;
        }

        state.activeRequestId = null;
        state.isUsersDataLoading = false;

        if (!action.meta.aborted) {
          state.users = [];
          state.isUsersDataError =
            action.payload ??
            action.error.message ??
            "Failed to load users.";
        }
      });
  },
});

export const {
  setUsers,
  setLoggedInUser,
  clearUsers,
  logoutUser,
  setSelectedUser,
  clearSelectedUser,
} = userSlice.actions;

export default userSlice.reducer;
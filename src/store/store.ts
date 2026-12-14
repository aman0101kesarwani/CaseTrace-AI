import { useDispatch, TypedUseSelectorHook, useSelector } from "react-redux";
import { combineReducers, configureStore } from "@reduxjs/toolkit";

import rootReducer from "./root-slice";
import caseReducer from "./case-slice";
import userReducer, { setLoggedInUser } from "./user-slice";
import { clearSession, getSession } from "@/services/session";

const combinedReducers = combineReducers({
  rootState: rootReducer,
  caseState: caseReducer,
  usersState: userReducer,
});

export const store = configureStore({
  reducer: combinedReducers,
  devTools: import.meta.env.DEV,
});

// Remove cached data left by the previous persistence implementation.
localStorage.removeItem("persist:root");

const session = getSession();

if (session) {
  store.dispatch(setLoggedInUser(session.user));
} else {
  clearSession();
}

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
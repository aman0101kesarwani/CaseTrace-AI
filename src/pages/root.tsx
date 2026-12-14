import { RootState, useAppSelector } from "@/store/store";
import { RootLayout } from "@/templates";
import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import {
  endSession,
  getSession,
  SESSION_TOKEN_KEY,
} from "@/services/session";

export const Root = () => {
  const { loggedInUser } = useAppSelector(
    (state: RootState) => state.usersState
  );

  const session = getSession();

  const token = session?.token;
  const expiresAt = session?.expiresAt;

  useEffect(() => {
    if (!token || !expiresAt) {
      endSession();
      return;
    }

    const timeout = window.setTimeout(
      () => {
        if (localStorage.getItem(SESSION_TOKEN_KEY) === token) {
          endSession();
        }
      },
      Math.min(
        Math.max(expiresAt - Date.now(), 0),
        2147483647
      )
    );

    const checkSession = () => {
      const current = getSession();

      if (!current) {
        endSession();
      } else if (current.token !== token) {
        window.location.reload();
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (
        event.key === SESSION_TOKEN_KEY ||
        event.key === null
      ) {
        checkSession();
      }
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", checkSession);

    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", checkSession);
    };
  }, [token, expiresAt]);

  if (
    !session ||
    !loggedInUser ||
    loggedInUser.id !== session.user.id
  ) {
    return <Navigate to="/sign-in" replace />;
  }

  return <RootLayout />;
};
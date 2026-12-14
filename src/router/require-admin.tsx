import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { USER_ROLE } from "@/enums";
import { useAppSelector } from "@/store/store";
import { getSession } from "@/services/session";

type RequireAdminProps = {
  children: ReactNode;
};

export const RequireAdmin = ({
  children,
}: RequireAdminProps) => {
  const loggedInUser = useAppSelector(
    (state) => state.usersState.loggedInUser
  );

  const session = getSession();

  if (
    !session ||
    !loggedInUser ||
    loggedInUser.id !== session.user.id
  ) {
    return <Navigate to="/sign-in" replace />;
  }

  if (
    loggedInUser.role !== USER_ROLE.ADMIN ||
    session.user.role !== USER_ROLE.ADMIN
  ) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
};

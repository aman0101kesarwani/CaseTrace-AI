import { useEffect } from "react";
import { userColumns, DataTable } from "@/organisms";
import { TABLE_TYPE, USER_ROLE } from "@/enums";
import { useAppDispatch, useAppSelector } from "@/store/store";
import { fetchUsersData, clearUsers } from "@/store/user-slice";
import { Spinner } from "@/molecules";
import { Button } from "@/atoms/button";

export const UsersTemplate = () => {
  const dispatch = useAppDispatch();

  const {
    users,
    loggedInUser,
    isUsersDataLoading,
    isUsersDataError,
  } = useAppSelector((state) => state.usersState);

  const isAdmin = loggedInUser?.role === USER_ROLE.ADMIN;

  useEffect(() => {
    if (!isAdmin) {
      dispatch(clearUsers());
      return;
    }

    const request = dispatch(fetchUsersData());

    return () => {
      request.abort();
      dispatch(clearUsers());
    };
  }, [dispatch, isAdmin, loggedInUser?.id]);

  if (!isAdmin) {
    return null;
  }

  return (
    <div className="flex-1 flex-col space-y-4 xl:p-6 2xl:p-8 md:flex">
      {isUsersDataLoading && (
        <div
          role="status"
          className="flex items-center gap-2 p-3"
        >
          <Spinner color="text-blue-700" size="8" />
          <span>Loading users...</span>
        </div>
      )}

      {isUsersDataError && (
        <div
          role="alert"
          className="rounded-md border border-red-300 p-4"
        >
          <p className="text-sm text-red-700">
            {isUsersDataError}
          </p>

          <Button
            type="button"
            variant="outline"
            className="mt-3"
            disabled={isUsersDataLoading}
            onClick={() => {
              void dispatch(fetchUsersData());
            }}
          >
            Retry
          </Button>
        </div>
      )}

      <DataTable
        data={users}
        columns={userColumns}
        type={TABLE_TYPE.USER}
      />
    </div>
  );
};

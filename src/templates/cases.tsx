import { TABLE_TYPE } from "@/enums";
import { Button } from "@/atoms/button";
import { Spinner } from "@/molecules";
import { columns, DataTable } from "@/organisms";
import {
  RootState,
  useAppDispatch,
  useAppSelector,
} from "@/store/store";
import { fetchCasesData } from "@/store/case-slice";

export const CasesTemplate = () => {
  const dispatch = useAppDispatch();

  const {
    cases,
    isCasesDataLoading,
    isCasesDataError,
    hasLoadedCases,
  } = useAppSelector(
    (state: RootState) => state.caseState
  );

  if (isCasesDataLoading || (!hasLoadedCases && !isCasesDataError)) {
    return (
      <div
        className="h-full w-full flex items-center justify-center"
        role="status"
        aria-label="Loading cases"
      >
        <Spinner color="text-blue-700" size="8" />
      </div>
    );
  }

  if (isCasesDataError) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 p-8">
        <div role="alert" className="text-center">
          <h2 className="font-semibold">
            Unable to load cases
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {isCasesDataError}
          </p>
        </div>

        <Button
          onClick={() => {
            void dispatch(fetchCasesData());
          }}
        >
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex-col space-y-2 xl:p-6 2xl:p-8 md:flex">
      <DataTable
        data={cases}
        columns={columns}
        type={TABLE_TYPE.CASE}
      />
    </div>
  );
};
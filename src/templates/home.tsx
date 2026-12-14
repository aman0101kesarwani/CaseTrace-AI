import { Spinner, SummaryCard } from "@/molecules";
import { DashboardPieChart, DashboardTable } from "@/organisms";
import { RootState, useAppSelector } from "@/store/store";
import { BriefcaseBusiness, File, FilePen, UsersRound } from "lucide-react";

export const HomeTemplate = () => {
  const {
    totalDocuments,
    totalCases,
    totalOngoingCases,
    totalUsers,
    isDashboardDataLoading,
    isDashboardDataError,
  } = useAppSelector((state: RootState) => state.rootState);

  if (isDashboardDataLoading)
    return (
      <div className="h-full w-full flex items-center justify-center">
        <Spinner color="text-blue-700" size="8" />
      </div>
    );

  if (isDashboardDataError)
    return (
      <div role="alert" className="rounded-md border p-6">
        <p className="font-semibold">Unable to load dashboard</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {isDashboardDataError}
        </p>
        <button
          className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-white"
          onClick={() => window.location.reload()}
        >
          Retry
        </button>
      </div>
    );

  return (
    <div className="xl:space-y-6 2xl:space-y-10 ">
      <div className="grid gap-4 md:grid-cols-2 md:gap-8 lg:grid-cols-4">
        <SummaryCard
          title="Total Documents"
          value={totalDocuments}
          comparison="Documents in accessible cases."
          icon={BriefcaseBusiness}
        />
        <SummaryCard
          title="Total Cases"
          value={totalCases}
          comparison="Cases accessible to your account."
          icon={File}
        />
        <SummaryCard
          title="Total Ongoing Cases"
          value={totalOngoingCases}
          comparison="Active and ongoing cases."
          icon={FilePen}
        />
        <SummaryCard
          title="No. of Users"
          value={totalUsers}
          comparison="Users visible to your account."
          icon={UsersRound}
        />
      </div>
      <div className="grid xl:grid-cols-3 gap-8">
        <div className="xl:col-span-2  py-4">
          <DashboardTable />
        </div>

        <div className="py-4">
          <DashboardPieChart />
        </div>
      </div>
    </div>
  );
};

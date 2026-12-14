import { Pie, PieChart, Cell, Tooltip } from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/atoms/card";
import { ChartContainer } from "@/atoms/chart";
import { useAppSelector } from "@/store/store";

export const description = "Case status distribution";

const colors = [
  "#2563eb",
  "#60a5fa",
  "#059669",
  "#d97706",
  "#64748b",
  "#7c3aed",
];

export const DashboardPieChart = () => {
  const counts = useAppSelector(
    state => state.rootState.casesCountByLabel
  );

  const chartData = Object.entries(counts)
    .filter(([, count]) => Number.isFinite(count) && count > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([status, count], index) => ({
      name: status,
      value: count,
      fill: colors[index % colors.length],
    }));

  const totalCases = chartData.reduce(
    (total, item) => total + item.value,
    0
  );

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <CardTitle>Case Overview</CardTitle>
        <CardDescription>
          Distribution by case status
        </CardDescription>
      </CardHeader>

      <CardContent>
        {totalCases === 0 ? (
          <div className="flex min-h-[220px] items-center justify-center text-sm text-muted-foreground">
            No accessible cases.
          </div>
        ) : (
          <>
            <ChartContainer
              config={{}}
              className="mx-auto aspect-square max-h-[250px]"
            >
              <PieChart>
                <Tooltip />
                <Pie
                  data={chartData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={55}
                  outerRadius={90}
                  paddingAngle={2}
                >
                  {chartData.map(item => (
                    <Cell key={item.name} fill={item.fill} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>

            <div className="mb-4 text-center">
              <p className="text-2xl font-bold">{totalCases}</p>
              <p className="text-sm text-muted-foreground">
                Total accessible cases
              </p>
            </div>

            <div className="space-y-3">
              {chartData.map(item => (
                <div
                  key={item.name}
                  className="flex items-center justify-between text-sm"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-sm"
                      style={{ backgroundColor: item.fill }}
                    />
                    <span>{item.name}</span>
                  </div>
                  <span className="font-medium">
                    {item.value} ({Math.round(
                      item.value / totalCases * 100
                    )}%)
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </CardContent>

      <CardFooter className="text-xs text-muted-foreground">
        Based on cases accessible to your account.
      </CardFooter>
    </Card>
  );
};

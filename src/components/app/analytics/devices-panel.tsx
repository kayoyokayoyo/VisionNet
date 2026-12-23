import { Monitor, Smartphone, Tablet } from "lucide-react";
import { Bar, BarChart, Cell, Pie, PieChart, XAxis, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { StatCard } from "@/components/app/stat-card";
import type { DevicesSummary } from "@/lib/analytics-intelligence";

const CHART_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

const deviceConfig = {
  desktop: { label: "Ordinateur", color: "var(--chart-1)" },
  mobile: { label: "Smartphone", color: "var(--chart-2)" },
  tablet: { label: "Tablette", color: "var(--chart-3)" },
  bot: { label: "Bot", color: "var(--chart-4)" },
} satisfies ChartConfig;

const barConfig = {
  count: { label: "Visites", color: "var(--chart-1)" },
} satisfies ChartConfig;

export function DevicesChartCard({ data, loading }: { data: DevicesSummary; loading: boolean }) {
  return (
    <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
      <div className="mb-4 flex items-center gap-2">
        <div className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
          <Smartphone className="size-4" />
        </div>
        <h2 className="text-sm font-medium">Appareils</h2>
      </div>
      {loading ? (
        <Skeleton className="h-52 w-full" />
      ) : !data.devices.length ? (
        <EmptyState icon={Smartphone} title="Aucune donnée" />
      ) : (
        <div className="animate-fade-in min-w-0 space-y-4">
          <ChartContainer config={deviceConfig} className="mx-auto aspect-square h-44 w-full max-w-[220px]">
            <PieChart>
              <ChartTooltip content={<ChartTooltipContent nameKey="label" />} />
              <Pie
                data={data.devices}
                dataKey="count"
                nameKey="label"
                innerRadius={46}
                outerRadius={72}
                paddingAngle={2}
                strokeWidth={0}
              >
                {data.devices.map((d, idx) => (
                  <Cell key={d.key} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                ))}
              </Pie>
            </PieChart>
          </ChartContainer>
          <div className="space-y-2 text-xs sm:text-sm">
            {data.devices.map((d, idx) => (
              <div key={d.key} className="flex min-w-0 items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                  />
                  <span className="truncate font-medium">{d.label}</span>
                </div>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  <strong className="text-foreground">{d.count}</strong> · {d.share}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export function DevicesPanel({ data, loading }: { data: DevicesSummary; loading: boolean }) {
  const desktop = data.devices.find((d) => d.key === "desktop");
  const mobile = data.devices.find((d) => d.key === "mobile");
  const tablet = data.devices.find((d) => d.key === "tablet");

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatCard
          label={`Smartphones${mobile ? ` · ${mobile.share}%` : ""}`}
          value={mobile?.count ?? 0}
          icon={Smartphone}
          loading={loading}
        />
        <StatCard
          label={`Ordinateurs${desktop ? ` · ${desktop.share}%` : ""}`}
          value={desktop?.count ?? 0}
          icon={Monitor}
          loading={loading}
        />
        <StatCard
          label={`Tablettes${tablet ? ` · ${tablet.share}%` : ""}`}
          value={tablet?.count ?? 0}
          icon={Tablet}
          loading={loading}
        />
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3">
        <DevicesChartCard data={data} loading={loading} />

        <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
          <h2 className="mb-3 text-sm font-medium">Systèmes (OS)</h2>
          {loading ? (
            <Skeleton className="h-52 w-full" />
          ) : !data.os.length ? (
            <EmptyState icon={Monitor} title="Aucune donnée" />
          ) : (
            <div className="min-w-0 overflow-hidden">
              <ChartContainer config={barConfig} className="h-52 w-full">
                <BarChart data={data.os.slice(0, 7)} layout="vertical" margin={{ left: 0, right: 12 }}>
                  <XAxis type="number" hide allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={76}
                    tickLine={false}
                    axisLine={false}
                    className="text-[11px]"
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="count" fill="var(--chart-2)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ChartContainer>
            </div>
          )}
        </Card>

        <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
          <h2 className="mb-3 text-sm font-medium">Navigateurs</h2>
          {loading ? (
            <Skeleton className="h-52 w-full" />
          ) : !data.browsers.length ? (
            <EmptyState icon={Monitor} title="Aucune donnée" />
          ) : (
            <div className="min-w-0 overflow-hidden">
              <ChartContainer config={barConfig} className="h-52 w-full">
                <BarChart data={data.browsers.slice(0, 7)} layout="vertical" margin={{ left: 0, right: 12 }}>
                  <XAxis type="number" hide allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={86}
                    tickLine={false}
                    axisLine={false}
                    className="text-[11px]"
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="count" fill="var(--chart-3)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ChartContainer>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

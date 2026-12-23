import { Monitor, Smartphone, Tablet, Info } from "lucide-react";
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

export function DevicesPanel({ data, loading }: { data: DevicesSummary; loading: boolean }) {
  const desktop = data.devices.find((d) => d.key === "desktop");
  const mobile = data.devices.find((d) => d.key === "mobile");
  const tablet = data.devices.find((d) => d.key === "tablet");

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={`Smartphones${mobile ? ` (${mobile.share}%)` : ""}`} value={mobile?.count ?? 0} icon={Smartphone} loading={loading} />
        <StatCard label={`Ordinateurs${desktop ? ` (${desktop.share}%)` : ""}`} value={desktop?.count ?? 0} icon={Monitor} loading={loading} />
        <StatCard label={`Tablettes${tablet ? ` (${tablet.share}%)` : ""}`} value={tablet?.count ?? 0} icon={Tablet} loading={loading} />
      </div>

      {!loading && data.unknownTotal > 0 && (
        <div className="flex items-start gap-2.5 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>
            {data.unknownTotal} visite{data.unknownTotal > 1 ? "s" : ""} antérieure{data.unknownTotal > 1 ? "s" : ""} ou sans en-tête User-Agent n'ont pas pu être classées. Les nouvelles visites via tracker.js et /r/ enregistrent désormais automatiquement l'appareil, l'OS et le navigateur.
          </span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Répartition par type d'appareil</h2>
          {loading ? (
            <Skeleton className="h-56 w-full" />
          ) : !data.devices.length ? (
            <EmptyState icon={Smartphone} title="Aucune donnée d'appareil" description="Les appareils sont détectés à partir de l'en-tête User-Agent réel." />
          ) : (
            <div className="space-y-4">
              <ChartContainer config={deviceConfig} className="mx-auto h-48 w-full">
                <PieChart>
                  <ChartTooltip content={<ChartTooltipContent nameKey="label" />} />
                  <Pie data={data.devices} dataKey="count" nameKey="label" innerRadius={48} outerRadius={78} paddingAngle={2}>
                    {data.devices.map((d, idx) => (
                      <Cell key={d.key} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                </PieChart>
              </ChartContainer>
              <div className="space-y-2 text-xs">
                {data.devices.map((d, idx) => (
                  <div key={d.key} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="size-2.5 rounded-full" style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }} />
                      <span>{d.label}</span>
                    </div>
                    <span className="tabular-nums text-muted-foreground">
                      <strong className="text-foreground">{d.count}</strong> · {d.share}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Systèmes d'exploitation</h2>
          {loading ? (
            <Skeleton className="h-56 w-full" />
          ) : !data.os.length ? (
            <EmptyState icon={Monitor} title="Aucun OS détecté" />
          ) : (
            <ChartContainer config={barConfig} className="h-56 w-full">
              <BarChart data={data.os.slice(0, 7)} layout="vertical" margin={{ left: 0, right: 16 }}>
                <XAxis type="number" hide allowDecimals={false} />
                <YAxis type="category" dataKey="label" width={88} tickLine={false} axisLine={false} className="text-xs" />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="count" fill="var(--chart-2)" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ChartContainer>
          )}
        </Card>

        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Navigateurs</h2>
          {loading ? (
            <Skeleton className="h-56 w-full" />
          ) : !data.browsers.length ? (
            <EmptyState icon={Monitor} title="Aucun navigateur détecté" />
          ) : (
            <ChartContainer config={barConfig} className="h-56 w-full">
              <BarChart data={data.browsers.slice(0, 7)} layout="vertical" margin={{ left: 0, right: 16 }}>
                <XAxis type="number" hide allowDecimals={false} />
                <YAxis type="category" dataKey="label" width={104} tickLine={false} axisLine={false} className="text-xs" />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="count" fill="var(--chart-3)" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ChartContainer>
          )}
        </Card>
      </div>
    </div>
  );
}

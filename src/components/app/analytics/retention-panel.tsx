import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Repeat, Timer, UserCheck, UserPlus } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { StatCard } from "@/components/app/stat-card";
import type { RetentionSummary } from "@/lib/analytics-intelligence";
import { cn } from "@/lib/utils";

const dailyConfig = {
  nouveaux: { label: "Nouveaux", color: "var(--chart-1)" },
  recurrents: { label: "Récurrents", color: "var(--chart-3)" },
} satisfies ChartConfig;

const curveConfig = {
  rate: { label: "Rétention %", color: "var(--chart-1)" },
} satisfies ChartConfig;

const COHORT_HEADERS = ["J0", "J1", "J3", "J7", "J14", "J30"];

function cellShade(rate: number | null) {
  if (rate === null) return "bg-muted/30 text-muted-foreground";
  if (rate >= 50) return "bg-primary text-primary-foreground font-medium";
  if (rate >= 25) return "bg-primary/60 text-primary-foreground font-medium";
  if (rate >= 10) return "bg-primary/25 text-foreground";
  if (rate > 0) return "bg-primary/10 text-foreground";
  return "bg-muted/50 text-muted-foreground";
}

export function RetentionPanel({ data, loading }: { data: RetentionSummary; loading: boolean }) {
  const newPct = data.uniqueVisitors > 0 ? Math.round((data.newVisitors / data.uniqueVisitors) * 100) : 0;
  const retPct = data.uniqueVisitors > 0 ? Math.round((data.returningVisitors / data.uniqueVisitors) * 100) : 0;

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <StatCard label={`Nouveaux · ${newPct}%`} value={data.newVisitors} icon={UserPlus} loading={loading} />
        <StatCard label={`Récurrents · ${retPct}%`} value={data.returningVisitors} icon={UserCheck} loading={loading} />
        <StatCard label="Rétention" value={`${data.retentionRate}%`} icon={Repeat} loading={loading} />
        <StatCard
          label="Délai médian abo."
          value={
            data.medianHoursToSubscribe === null
              ? "—"
              : data.medianHoursToSubscribe < 1
                ? `${Math.round(data.medianHoursToSubscribe * 60)} min`
                : `${data.medianHoursToSubscribe} h`
          }
          icon={Timer}
          loading={loading}
        />
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Nouveaux vs récurrents</h2>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-chart-1" />
                Nouveaux
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-chart-3" />
                Récurrents
              </span>
            </div>
          </div>
          {loading ? (
            <Skeleton className="h-52 w-full sm:h-56" />
          ) : data.uniqueVisitors === 0 ? (
            <EmptyState icon={UserPlus} title="Aucune donnée" />
          ) : (
            <ChartContainer config={dailyConfig} className="h-52 w-full min-w-0 sm:h-56">
              <BarChart data={data.daily} margin={{ left: -24, right: 6, top: 4 }}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                  tickFormatter={(v: string) => format(new Date(v), "d MMM", { locale: fr })}
                />
                <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={32} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="nouveaux" stackId="a" fill="var(--color-nouveaux)" />
                <Bar dataKey="recurrents" stackId="a" fill="var(--color-recurrents)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartContainer>
          )}
        </Card>

        <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Courbe de rétention</h2>
          {loading ? (
            <Skeleton className="h-52 w-full sm:h-56" />
          ) : data.cohortCurve.length < 2 ? (
            <EmptyState icon={Repeat} title="Horizon insuffisant" />
          ) : (
            <ChartContainer config={curveConfig} className="h-52 w-full min-w-0 sm:h-56">
              <LineChart data={data.cohortCurve} margin={{ left: -16, right: 12, top: 4 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="horizon" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} domain={[0, 100]} unit="%" width={40} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line dataKey="rate" type="monotone" stroke="var(--color-rate)" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ChartContainer>
          )}
        </Card>
      </div>

      <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
        <h2 className="mb-4 text-sm font-medium">Cohortes hebdomadaires</h2>
        {loading ? (
          <Skeleton className="h-44 w-full" />
        ) : !data.cohorts.length ? (
          <EmptyState icon={Repeat} title="Aucune cohorte disponible" />
        ) : (
          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <table className="w-full min-w-[440px] text-xs">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Semaine</th>
                  <th className="py-2 pr-3 text-right font-medium">Taille</th>
                  {COHORT_HEADERS.map((h) => (
                    <th key={h} className="px-1 py-2 text-center font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.cohorts.map((row) => (
                  <tr key={row.cohort}>
                    <td className="py-2 pr-3 font-mono whitespace-nowrap">
                      {format(new Date(`${row.cohort}T00:00:00`), "d MMM", { locale: fr })}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-muted-foreground">{row.size}</td>
                    {row.rates.map((r, idx) => (
                      <td key={idx} className="p-1">
                        <div className={cn("rounded px-1.5 py-1 text-center tabular-nums", cellShade(r))}>
                          {r === null ? "—" : `${r}%`}
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Fréquence des visites</h2>
          {loading ? (
            <Skeleton className="h-36 w-full" />
          ) : (
            <div className="space-y-2.5">
              {data.frequencyBuckets.map((b) => (
                <div key={b.label} className="min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium">{b.label}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {b.users} ({b.share}%)
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-chart-3" style={{ width: `${b.share}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="min-w-0 gap-0 overflow-hidden p-4 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Actions par visiteur ({data.avgEventsPerUser} moy.)</h2>
          {loading ? (
            <Skeleton className="h-36 w-full" />
          ) : (
            <div className="space-y-2.5">
              {data.engagementBuckets.map((b) => (
                <div key={b.label} className="min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium">{b.label}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {b.users} ({b.share}%)
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${b.share}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

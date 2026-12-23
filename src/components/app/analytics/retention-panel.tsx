import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Repeat, Timer, UserCheck, UserPlus, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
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
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Nouveaux visiteurs" value={data.newVisitors} icon={UserPlus} loading={loading} />
        <StatCard label="Visiteurs récurrents" value={data.returningVisitors} icon={UserCheck} loading={loading} />
        <StatCard label="Taux de rétention" value={`${data.retentionRate}%`} icon={Repeat} loading={loading} />
        <StatCard label="Actions / visiteur" value={data.avgEventsPerUser} icon={Users} loading={loading} />
      </div>

      <Card className="gap-0 p-5 sm:p-6">
        <h2 className="mb-1 text-sm font-medium">Nouveaux vs récurrents par jour</h2>
        <p className="mb-4 text-xs text-muted-foreground">
          Un visiteur est compté comme récurrent lorsqu'il revient sur un jour ultérieur à sa première apparition dans la période.
        </p>
        {loading ? (
          <Skeleton className="h-60 w-full" />
        ) : data.uniqueVisitors === 0 ? (
          <EmptyState icon={Users} title="Aucune donnée de fidélisation" description="Les visites et événements identifiés par visiteur ou utilisateur s'afficheront ici." />
        ) : (
          <ChartContainer config={dailyConfig} className="h-60 w-full">
            <BarChart data={data.daily} margin={{ left: -20, right: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                minTickGap={24}
                tickFormatter={(v: string) => format(new Date(v), "d MMM", { locale: fr })}
              />
              <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="nouveaux" stackId="a" fill="var(--color-nouveaux)" radius={[0, 0, 0, 0]} />
              <Bar dataKey="recurrents" stackId="a" fill="var(--color-recurrents)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartContainer>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-1 text-sm font-medium">Matrice de rétention par cohorte hebdomadaire</h2>
          <p className="mb-4 text-xs text-muted-foreground">
            Les cases « — » indiquent un horizon pas encore écoulé pour la cohorte.
          </p>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !data.cohorts.length ? (
            <EmptyState icon={Repeat} title="Aucune cohorte disponible" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Semaine</th>
                    <th className="py-2 pr-3 text-right font-medium">Taille</th>
                    {COHORT_HEADERS.map((h) => (
                      <th key={h} className="px-1 py-2 text-center font-medium">{h}</th>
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

        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Analyse des comportements</h2>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : (
            <div className="space-y-4">
              <div className="space-y-2.5">
                {data.engagementBuckets.map((b) => (
                  <div key={b.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{b.label}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {b.users} ({b.share}%)
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${b.share}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-3">
                <Timer className="size-4 shrink-0 text-primary" />
                <div className="min-w-0 text-xs">
                  <div className="text-muted-foreground">Délai médian inscription → abonnement</div>
                  <div className="font-semibold tabular-nums">
                    {data.medianHoursToSubscribe === null
                      ? "Données insuffisantes"
                      : data.medianHoursToSubscribe < 1
                        ? `${Math.round(data.medianHoursToSubscribe * 60)} min`
                        : `${data.medianHoursToSubscribe} h`}
                  </div>
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

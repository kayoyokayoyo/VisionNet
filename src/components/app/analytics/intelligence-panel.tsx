import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { AlertTriangle, Lightbulb, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import type { IntelligenceSummary } from "@/lib/analytics-intelligence";
import { cn } from "@/lib/utils";

const forecastConfig = {
  visitesActual: { label: "Visites (réel)", color: "var(--chart-1)" },
  visitesForecast: { label: "Visites (estimation)", color: "var(--chart-1)" },
  inscriptionsActual: { label: "Inscriptions (réel)", color: "var(--chart-2)" },
  inscriptionsForecast: { label: "Inscriptions (estimation)", color: "var(--chart-2)" },
} satisfies ChartConfig;

const priorityStyles = {
  high: { label: "Haute", className: "border-destructive/30 bg-destructive/10 text-destructive" },
  medium: { label: "Moyenne", className: "border-warning/30 bg-warning/10 text-warning-foreground dark:text-warning" },
  low: { label: "Info", className: "border-border bg-muted text-muted-foreground" },
} as const;

function reliabilityBadge(r2: number) {
  if (r2 >= 0.7) return { label: `Fiabilité élevée (R² ${r2})`, className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20" };
  if (r2 >= 0.4) return { label: `Fiabilité moyenne (R² ${r2})`, className: "bg-warning/10 text-warning-foreground dark:text-warning border-warning/20" };
  return { label: `Fiabilité faible (R² ${r2})`, className: "bg-muted text-muted-foreground border-border" };
}

export function IntelligencePanel({ data, loading }: { data: IntelligenceSummary; loading: boolean }) {
  const rel = reliabilityBadge(data.forecastQuality.visitsR2);

  return (
    <div className="space-y-4">
      {/* Real trends strip */}
      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        {loading
          ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)
          : data.trends.map((t) => (
              <Card key={t.metric} className="gap-0 p-4 sm:p-5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-2">
                    {t.label}
                    <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                      Réel
                    </Badge>
                  </span>
                  {t.direction === "up" ? (
                    <TrendingUp className="size-4 text-emerald-500" />
                  ) : t.direction === "down" ? (
                    <TrendingDown className="size-4 text-destructive" />
                  ) : null}
                </div>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-semibold">{t.secondHalf.toLocaleString("fr-FR")}</span>
                  <span className="text-xs text-muted-foreground">vs {t.firstHalf.toLocaleString("fr-FR")}</span>
                  {t.deltaPct !== null && (
                    <span
                      className={cn(
                        "ml-auto text-xs font-semibold",
                        t.deltaPct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive",
                      )}
                    >
                      {t.deltaPct >= 0 ? "+" : ""}
                      {t.deltaPct}%
                    </span>
                  )}
                </div>
              </Card>
            ))}
      </div>

      {/* Forecast chart: real vs estimate clearly separated */}
      <Card className="gap-0 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-medium">Projection 7 jours</h2>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="h-0.5 w-4 rounded-full bg-chart-1" />
              Réel
            </span>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-chart-1" />
              Estimation
            </span>
          </div>
          {data.hasEnoughForForecast && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums", rel.className)}>
                {rel.label}
              </span>
              <Badge variant="secondary" className="tabular-nums">
                Est. visites : ~{data.forecastQuality.projected7dVisits}
              </Badge>
              <Badge variant="outline" className="tabular-nums">
                Est. inscr. : ~{data.forecastQuality.projected7dSignups}
              </Badge>
            </div>
          )}
        </div>
        {loading ? (
          <Skeleton className="h-60 w-full" />
        ) : !data.hasEnoughForForecast ? (
          <EmptyState
            icon={Sparkles}
            title={`Données insuffisantes (${data.daysWithData}/4 jours actifs)`}
          />
        ) : (
          <ChartContainer config={forecastConfig} className="h-60 w-full">
            <LineChart data={data.forecast} margin={{ left: -20, right: 8 }}>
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
              <Line dataKey="visitesActual" type="monotone" stroke="var(--color-visitesActual)" strokeWidth={2} dot={false} connectNulls={false} />
              <Line dataKey="visitesForecast" type="monotone" stroke="var(--color-visitesForecast)" strokeWidth={2} strokeDasharray="5 5" dot={{ r: 2 }} connectNulls={false} />
              <Line dataKey="inscriptionsActual" type="monotone" stroke="var(--color-inscriptionsActual)" strokeWidth={2} dot={false} connectNulls={false} />
              <Line dataKey="inscriptionsForecast" type="monotone" stroke="var(--color-inscriptionsForecast)" strokeWidth={2} strokeDasharray="5 5" dot={{ r: 2 }} connectNulls={false} />
            </LineChart>
          </ChartContainer>
        )}
      </Card>

      {/* Recommendations & Anomalies */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="gap-0 p-5 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lightbulb className="size-4 text-primary" />
              <h2 className="text-sm font-medium">Recommandations</h2>
            </div>
            <Badge variant="outline" className="text-[11px] font-normal tabular-nums">
              {data.recommendations.length}
            </Badge>
          </div>
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : !data.recommendations.length ? (
            <EmptyState icon={Lightbulb} title="Aucune action prioritaire" />
          ) : (
            <div className="space-y-2.5">
              {data.recommendations.map((rec) => {
                const st = priorityStyles[rec.priority];
                return (
                  <div key={rec.id} className="space-y-1.5 rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{rec.title}</span>
                      <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium", st.className)}>
                        {st.label}
                      </span>
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{rec.evidence}</div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="gap-0 p-5 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-warning-foreground dark:text-warning" />
              <h2 className="text-sm font-medium">Anomalies détectées</h2>
            </div>
            <Badge variant="outline" className="text-[11px] font-normal tabular-nums">
              {data.anomalies.length}
            </Badge>
          </div>
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : !data.anomalies.length ? (
            <EmptyState icon={AlertTriangle} title="Aucune anomalie" />
          ) : (
            <div className="space-y-2">
              {data.anomalies.map((a, idx) => (
                <div key={`${a.date}-${a.metric}-${idx}`} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{a.metric}</span>
                      <Badge variant={a.kind === "spike" ? "default" : "destructive"} className="h-5 text-[10px]">
                        {a.kind === "spike" ? "Pic" : "Chute"} {a.zScore > 0 ? `+${a.zScore}σ` : `${a.zScore}σ`}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      {format(new Date(a.date), "d MMM yyyy", { locale: fr })} · moy. {a.average}
                    </div>
                  </div>
                  <span className="text-base font-semibold tabular-nums">{a.value}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

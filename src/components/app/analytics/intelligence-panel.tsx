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
  visitesActual: { label: "Visites (réelles)", color: "var(--chart-1)" },
  visitesForecast: { label: "Visites (prévision)", color: "var(--chart-1)" },
  inscriptionsActual: { label: "Inscriptions (réelles)", color: "var(--chart-2)" },
  inscriptionsForecast: { label: "Inscriptions (prévision)", color: "var(--chart-2)" },
} satisfies ChartConfig;

const priorityStyles = {
  high: { label: "Priorité haute", className: "border-destructive/30 bg-destructive/10 text-destructive" },
  medium: { label: "Priorité moyenne", className: "border-warning/30 bg-warning/10 text-warning-foreground dark:text-warning" },
  low: { label: "Info", className: "border-border bg-muted text-muted-foreground" },
} as const;

export function IntelligencePanel({ data, loading }: { data: IntelligenceSummary; loading: boolean }) {
  return (
    <div className="space-y-4">
      <Card className="gap-3 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
              <Sparkles className="size-4" />
            </div>
            <div>
              <h2 className="text-sm font-medium">Analyse automatique</h2>
              <p className="text-xs text-muted-foreground">Calculée exclusivement sur vos données réelles collectées.</p>
            </div>
          </div>
          <Badge variant="outline">Modèle statistique déterministe</Badge>
        </div>
        {loading ? <Skeleton className="h-12 w-full" /> : <p className="text-sm leading-relaxed text-foreground/90">{data.summaryText}</p>}
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {loading
          ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-28 w-full rounded-xl" />)
          : data.trends.map((t) => (
              <Card key={t.metric} className="gap-0 p-5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t.label} (1re vs 2e moitié)</span>
                  {t.direction === "up" ? (
                    <TrendingUp className="size-4 text-success" />
                  ) : t.direction === "down" ? (
                    <TrendingDown className="size-4 text-destructive" />
                  ) : null}
                </div>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-semibold">{t.secondHalf}</span>
                  <span className="text-xs text-muted-foreground">vs {t.firstHalf}</span>
                  {t.deltaPct !== null && (
                    <span className={cn("ml-auto text-xs font-medium", t.deltaPct >= 0 ? "text-success" : "text-destructive")}>
                      {t.deltaPct >= 0 ? "+" : ""}
                      {t.deltaPct}%
                    </span>
                  )}
                </div>
              </Card>
            ))}
      </div>

      <Card className="gap-0 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium">Prévisions à 7 jours (régression linéaire)</h2>
            <p className="text-xs text-muted-foreground">
              Trait plein : données réelles. Trait pointillé : projection basée sur la tendance observée.
            </p>
          </div>
          {data.hasEnoughForForecast && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="secondary">R² visites : {data.forecastQuality.visitsR2}</Badge>
              <Badge variant="outline">Proj. 7j : ~{data.forecastQuality.projected7dVisits} visites</Badge>
            </div>
          )}
        </div>
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : !data.hasEnoughForForecast ? (
          <EmptyState
            icon={Sparkles}
            title="Données insuffisantes pour prédire"
            description={`Au moins 4 jours avec de l'activité sont requis pour calculer une projection fiable (actuellement : ${data.daysWithData} jour${data.daysWithData > 1 ? "s" : ""}).`}
          />
        ) : (
          <ChartContainer config={forecastConfig} className="h-64 w-full">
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

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="gap-0 p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <Lightbulb className="size-4 text-primary" />
            <h2 className="text-sm font-medium">Recommandations intelligentes</h2>
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !data.recommendations.length ? (
            <EmptyState icon={Lightbulb} title="Aucune recommandation pour l'instant" description="Dès que des écarts significatifs apparaissent entre vos canaux ou étapes, des actions prioritaires seront proposées." />
          ) : (
            <div className="space-y-3">
              {data.recommendations.map((rec) => {
                const st = priorityStyles[rec.priority];
                return (
                  <div key={rec.id} className="rounded-lg border p-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium">{rec.title}</span>
                      <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", st.className)}>{st.label}</span>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">{rec.description}</p>
                    <div className="pt-1 font-mono text-[11px] text-foreground/80">{rec.evidence}</div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="gap-0 p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <AlertTriangle className="size-4 text-warning-foreground dark:text-warning" />
            <h2 className="text-sm font-medium">Anomalies & pics détectés (z-score ≥ 1,8)</h2>
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !data.anomalies.length ? (
            <EmptyState icon={AlertTriangle} title="Aucune anomalie statistique" description="La distribution quotidienne est régulière sur la période sélectionnée." />
          ) : (
            <div className="space-y-2.5">
              {data.anomalies.map((a, idx) => (
                <div key={`${a.date}-${a.metric}-${idx}`} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{a.metric}</span>
                      <Badge variant={a.kind === "spike" ? "default" : "destructive"}>
                        {a.kind === "spike" ? "Pic" : "Chute"} ({a.zScore > 0 ? `+${a.zScore}σ` : `${a.zScore}σ`})
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {format(new Date(a.date), "d MMMM yyyy", { locale: fr })} · Moyenne : {a.average}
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

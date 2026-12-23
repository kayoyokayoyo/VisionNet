import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { subDays, format, formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  Activity,
  ArrowRight,
  Boxes,
  CreditCard,
  LayoutDashboard,
  MousePointerClick,
  Percent,
  UserPlus,
  Zap,
} from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { StatusBadge } from "@/components/app/status-badge";
import { GeoPanel } from "@/components/app/analytics/geo-panel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartSkeleton, ListRowsSkeleton } from "@/components/app/loading-skeletons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { LiveIndicator } from "@/components/app/live-indicator";
import { useLiveAnalytics } from "@/hooks/use-live-analytics";
import { channelStats, dailySeries, eventUserName, kpis } from "@/lib/analytics";
import { computeGeo } from "@/lib/analytics-intelligence";
import { channelLabel } from "@/lib/channels";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Tableau de bord · VisionNet" },
      { name: "description", content: "Vue globale en temps réel de tous vos SaaS connectés." },
      { property: "og:title", content: "Tableau de bord · VisionNet" },
      { property: "og:description", content: "Vue globale en temps réel de tous vos SaaS connectés." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

const chartConfig = {
  clics: { label: "Visites", color: "var(--chart-1)" },
  inscriptions: { label: "Inscriptions", color: "var(--chart-2)" },
  abonnements: { label: "Abonnements", color: "var(--chart-3)" },
} satisfies ChartConfig;

const EVENT_LABEL: Record<string, string> = {
  signup: "Inscription",
  onboarding_step: "Étape",
  activation: "Activation",
  subscription_activated: "Abonnement",
  subscription_cancelled: "Annulation",
};

const EVENT_TONE: Record<string, "primary" | "success" | "warning" | "danger" | "neutral"> = {
  signup: "primary",
  onboarding_step: "neutral",
  activation: "success",
  subscription_activated: "success",
  subscription_cancelled: "danger",
};

function Page() {
  const [range, setRange] = useState<DateRange>({ from: subDays(new Date(), 29), to: new Date() });
  const [saasId, setSaasId] = useState("all");
  const from = range.from ?? subDays(new Date(), 29);
  const to = range.to ?? from;

  const q = useLiveAnalytics(from, to);
  const d = q.data;
  const loading = q.isLoading;

  const scopedLinks = useMemo(
    () => (d ? (saasId === "all" ? d.links : d.links.filter((l) => l.saas_id === saasId)) : []),
    [d, saasId],
  );
  const scopedClicks = useMemo(
    () => (d ? (saasId === "all" ? d.clicks : d.clicks.filter((c) => c.saas_id === saasId)) : []),
    [d, saasId],
  );
  const scopedEvents = useMemo(
    () => (d ? (saasId === "all" ? d.events : d.events.filter((e) => e.saas_id === saasId)) : []),
    [d, saasId],
  );
  const scopedRawClicks = useMemo(
    () => (d ? (saasId === "all" ? d.rawClicks : d.rawClicks.filter((c) => c.saas_id === saasId)) : []),
    [d, saasId],
  );
  const scopedVisitEvents = useMemo(
    () => (d ? (saasId === "all" ? d.visitEvents : d.visitEvents.filter((e) => e.saas_id === saasId)) : []),
    [d, saasId],
  );

  const k = useMemo(() => (d ? kpis(scopedClicks, scopedEvents) : null), [d, scopedClicks, scopedEvents]);
  const series = useMemo(
    () => (d ? dailySeries(from, to, scopedClicks, scopedEvents) : []),
    [d, from, to, scopedClicks, scopedEvents],
  );
  const hasSeriesData = useMemo(
    () => series.some((pt) => pt.clics > 0 || pt.inscriptions > 0 || pt.abonnements > 0),
    [series],
  );
  const sources = useMemo(
    () => (d ? channelStats(scopedLinks, scopedClicks, scopedEvents).slice(0, 5) : []),
    [d, scopedLinks, scopedClicks, scopedEvents],
  );
  const geo = useMemo(
    () => computeGeo(scopedRawClicks, scopedVisitEvents),
    [scopedRawClicks, scopedVisitEvents],
  );
  const saasName = useMemo(() => new Map(d?.saas.map((s) => [s.id, s.name])), [d]);
  const userNames = useMemo(() => {
    const map = new Map<string, string>();
    if (!d) return map;
    for (const e of d.events) {
      const name = eventUserName(e.metadata);
      if (name) map.set(`${e.saas_id}:${e.external_user_id}`, name);
    }
    return map;
  }, [d]);
  const recent = useMemo(() => [...scopedEvents].reverse().slice(0, 6), [scopedEvents]);

  const projectStats = useMemo(() => {
    if (!d) return [];
    const targetSaas = saasId === "all" ? d.saas : d.saas.filter((s) => s.id === saasId);
    return targetSaas
      .map((s) => {
        const sClicks = d.clicks.filter((c) => c.saas_id === s.id);
        const sEvents = d.events.filter((e) => e.saas_id === s.id);
        const stats = kpis(sClicks, sEvents);
        return { id: s.id, name: s.name, ...stats };
      })
      .sort((a, b) => b.clicks - a.clicks || b.signups - a.signups)
      .slice(0, 5);
  }, [d, saasId]);

  const maxProjectClicks = projectStats[0]?.clicks ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tableau de bord"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {d && d.saas.length > 1 && (
              <Select value={saasId} onValueChange={setSaasId}>
                <SelectTrigger className="w-[170px]" aria-label="Filtrer par SaaS">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les SaaS</SelectItem>
                  {d.saas.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <LiveIndicator
              live={q.live}
              onToggle={q.toggleLive}
              isFetching={q.isFetching}
              dataUpdatedAt={q.dataUpdatedAt}
              realtimeConnected={q.realtimeConnected}
              onRefresh={() => q.refetch()}
            />
            <DateRangePicker value={range} onChange={setRange} />
          </div>
        }
      />

      {q.isError ? (
        <ErrorState
          title="Impossible de charger le tableau de bord"
          onRetry={() => q.refetch()}
        />
      ) : (
        <>
          {/* KPI Row */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
            <StatCard label="Visites" value={k?.clicks.toLocaleString("fr-FR") ?? 0} icon={MousePointerClick} loading={loading} />
            <StatCard label="Inscriptions" value={k?.signups.toLocaleString("fr-FR") ?? 0} icon={UserPlus} loading={loading} />
            <StatCard label="Activations" value={k?.activations.toLocaleString("fr-FR") ?? 0} icon={Zap} loading={loading} />
            <StatCard label="Abonnements" value={k?.subscriptions.toLocaleString("fr-FR") ?? 0} icon={CreditCard} loading={loading} />
            <StatCard label="Conversion" value={`${k?.conversion ?? 0}%`} icon={Percent} loading={loading} />
          </div>

          {/* Primary Chart + Connected Projects */}
          <div className="grid min-w-0 gap-4 lg:grid-cols-12">
            <Card className="min-w-0 gap-0 p-5 sm:p-6 lg:col-span-8">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-medium">Performance globale</h2>
                <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  {(["clics", "inscriptions", "abonnements"] as const).map((key) => (
                    <span key={key} className="flex items-center gap-1.5">
                      <span className="size-2 rounded-full" style={{ backgroundColor: chartConfig[key].color }} />
                      {chartConfig[key].label}
                    </span>
                  ))}
                </div>
              </div>
              {loading ? (
                <ChartSkeleton className="h-64 sm:h-72" />
              ) : !hasSeriesData ? (
                <EmptyState icon={Activity} title="Aucune activité sur cette période" />
              ) : (
                <ChartContainer config={chartConfig} className="animate-fade-in h-64 w-full sm:h-72">
                  <AreaChart data={series} margin={{ left: -20, right: 8 }}>
                    <defs>
                      {(["clics", "inscriptions", "abonnements"] as const).map((key) => (
                        <linearGradient key={key} id={`fill-${key}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={`var(--color-${key})`} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={`var(--color-${key})`} stopOpacity={0.01} />
                        </linearGradient>
                      ))}
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.5} />
                    <XAxis
                      dataKey="date"
                      tickLine={false}
                      axisLine={false}
                      minTickGap={28}
                      tickFormatter={(v: string) => format(new Date(v), "d MMM", { locale: fr })}
                    />
                    <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    {(["clics", "inscriptions", "abonnements"] as const).map((key) => (
                      <Area
                        key={key}
                        dataKey={key}
                        type="monotone"
                        stroke={`var(--color-${key})`}
                        fill={`url(#fill-${key})`}
                        strokeWidth={2}
                        activeDot={{ r: 4, strokeWidth: 0 }}
                      />
                    ))}
                  </AreaChart>
                </ChartContainer>
              )}
            </Card>

            <Card className="min-w-0 gap-0 p-5 sm:p-6 lg:col-span-4">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium">Projets connectés</h2>
                <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                  <Link to="/saas">
                    Gérer <ArrowRight />
                  </Link>
                </Button>
              </div>
              {loading ? (
                <ListRowsSkeleton count={4} />
              ) : !projectStats.length ? (
                <EmptyState
                  icon={Boxes}
                  title="Aucun SaaS connecté"
                  action={
                    <Button asChild variant="outline" size="sm">
                      <Link to="/saas">Ajouter</Link>
                    </Button>
                  }
                />
              ) : (
                <ul className="animate-fade-in space-y-4 text-sm">
                  {projectStats.map((p) => {
                    const ratio = maxProjectClicks > 0 ? Math.min(100, (p.clicks / maxProjectClicks) * 100) : 0;
                    return (
                      <li key={p.id} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium">{p.name}</span>
                          <span className="shrink-0 text-xs font-medium tabular-nums text-foreground">
                            {p.conversion}%
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-300"
                            style={{ width: `${ratio}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground">
                          <span>{p.clicks.toLocaleString("fr-FR")} vis.</span>
                          <span>{p.signups.toLocaleString("fr-FR")} inscr.</span>
                          <span>{p.subscriptions.toLocaleString("fr-FR")} abo.</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          {/* Interactive Geographic Map (reuses existing GeoPanel) */}
          <GeoPanel data={geo} loading={loading} />

          {/* Sources + Recent Activity */}
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <Card className="min-w-0 gap-0 p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium">Sources d'acquisition</h2>
                <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                  <Link to="/analytique">
                    Analytique <ArrowRight />
                  </Link>
                </Button>
              </div>
              {loading ? (
                <ListRowsSkeleton count={4} />
              ) : !sources.length ? (
                <EmptyState icon={LayoutDashboard} title="Aucune source" />
              ) : (
                <ul className="animate-fade-in space-y-3.5 text-sm">
                  {sources.map((s) => (
                    <li key={s.channel} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate font-medium">{channelLabel(s.channel)}</span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          <strong className="text-foreground">{s.share}%</strong> · {s.clicks} vis. · {s.signups} inscr. · {s.subscriptions} abo.
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-300"
                          style={{ width: `${Math.min(100, s.share)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="min-w-0 gap-0 p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium">Activité récente</h2>
                <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                  <Link to="/evenements">
                    Voir plus <ArrowRight />
                  </Link>
                </Button>
              </div>
              {loading ? (
                <ListRowsSkeleton count={5} />
              ) : !recent.length ? (
                <EmptyState icon={Activity} title="Aucun événement" />
              ) : (
                <ul className="animate-fade-in divide-y text-sm">
                  {recent.map((e, i) => (
                    <li key={`${e.saas_id}-${e.external_user_id}-${e.created_at}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {saasName.get(e.saas_id) ?? "SaaS"}
                          {e.step ? <span className="font-normal text-muted-foreground"> · {e.step}</span> : null}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {userNames.get(`${e.saas_id}:${e.external_user_id}`) ?? e.external_user_id} · {formatDistanceToNow(new Date(e.created_at), { locale: fr, addSuffix: true })}
                        </div>
                      </div>
                      <StatusBadge tone={EVENT_TONE[e.event_type] ?? "neutral"}>
                        {EVENT_LABEL[e.event_type] ?? e.event_type}
                      </StatusBadge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

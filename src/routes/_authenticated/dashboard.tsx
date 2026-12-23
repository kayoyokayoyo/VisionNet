import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { differenceInCalendarDays, format, formatDistanceToNow, subDays } from "date-fns";
import { fr } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, XAxis, YAxis } from "recharts";
import {
  Activity,
  ArrowRight,
  Boxes,
  CreditCard,
  Layers,
  Lightbulb,
  Share2,
  Sparkles,
  UserPlus,
  Users,
  Zap,
} from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { KpiSparkCard } from "@/components/app/kpi-spark-card";
import { GeoOverviewCard } from "@/components/app/geo-overview-card";
import { FlowMap } from "@/components/app/flow-map";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ChartSkeleton, ListRowsSkeleton } from "@/components/app/loading-skeletons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { LiveIndicator } from "@/components/app/live-indicator";
import { useLiveAnalytics } from "@/hooks/use-live-analytics";
import { channelStats, eventUserName, kpis, sankey } from "@/lib/analytics";
import { computeGeo, computeIntelligence } from "@/lib/analytics-intelligence";
import { channelLabel } from "@/lib/channels";
import { extractPath } from "@/lib/user-agent";
import { cn } from "@/lib/utils";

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
  visites: { label: "Visiteurs", color: "var(--chart-1)" },
  inscriptions: { label: "Inscriptions", color: "var(--chart-2)" },
  activations: { label: "Activations", color: "var(--chart-3)" },
  abonnements: { label: "Abonnements", color: "var(--chart-4)" },
} satisfies ChartConfig;

const DONUT_COLORS = [
  "var(--chart-2)",
  "var(--chart-1)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--muted-foreground)",
];

const EVENT_LABEL: Record<string, string> = {
  signup: "Inscription",
  onboarding_step: "Étape",
  activation: "Activation",
  subscription_activated: "Abonnement",
  subscription_cancelled: "Annulation",
};

const EVENT_DOT_CLASS: Record<string, string> = {
  signup: "bg-chart-2",
  onboarding_step: "bg-muted-foreground",
  activation: "bg-chart-3",
  subscription_activated: "bg-success",
  subscription_cancelled: "bg-destructive",
};

const EVENT_TONE: Record<string, "primary" | "success" | "warning" | "danger" | "neutral"> = {
  signup: "primary",
  onboarding_step: "neutral",
  activation: "success",
  subscription_activated: "success",
  subscription_cancelled: "danger",
};

function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function buildFourSeries(
  from: Date,
  to: Date,
  clicks: { created_at: string | null }[],
  events: { event_type: string; created_at: string }[],
) {
  const isSingleDay = differenceInCalendarDays(to, from) === 0;
  if (isSingleDay) {
    const hours = Array.from({ length: 24 }, (_, h) => ({
      date: `${String(h).padStart(2, "0")}:00`,
      visites: 0,
      inscriptions: 0,
      activations: 0,
      abonnements: 0,
    }));
    const startDay = dayKey(from);
    for (const c of clicks) {
      if (!c.created_at) continue;
      const dt = new Date(c.created_at);
      if (dayKey(dt) !== startDay) continue;
      hours[dt.getHours()]!.visites++;
    }
    for (const e of events) {
      const dt = new Date(e.created_at);
      if (dayKey(dt) !== startDay) continue;
      const h = hours[dt.getHours()]!;
      if (e.event_type === "signup") h.inscriptions++;
      if (e.event_type === "onboarding_step" || e.event_type === "activation") h.activations++;
      if (e.event_type === "subscription_activated") h.abonnements++;
    }
    return hours;
  }

  const days: {
    date: string;
    visites: number;
    inscriptions: number;
    activations: number;
    abonnements: number;
  }[] = [];
  const idx = new Map<string, number>();
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const end = new Date(to);
  end.setHours(0, 0, 0, 0);
  while (d <= end) {
    const k = dayKey(d);
    idx.set(k, days.length);
    days.push({ date: k, visites: 0, inscriptions: 0, activations: 0, abonnements: 0 });
    d.setDate(d.getDate() + 1);
  }
  for (const c of clicks) {
    if (!c.created_at) continue;
    const i = idx.get(dayKey(new Date(c.created_at)));
    if (i !== undefined) days[i]!.visites++;
  }
  for (const e of events) {
    const i = idx.get(dayKey(new Date(e.created_at)));
    if (i === undefined) continue;
    if (e.event_type === "signup") days[i]!.inscriptions++;
    if (e.event_type === "onboarding_step" || e.event_type === "activation") days[i]!.activations++;
    if (e.event_type === "subscription_activated") days[i]!.abonnements++;
  }
  return days;
}

const PERIOD_PRESETS = [
  { label: "7J", days: 6 },
  { label: "30J", days: 29 },
  { label: "90J", days: 89 },
] as const;

function Page() {
  const [range, setRange] = useState<DateRange>({ from: subDays(new Date(), 29), to: new Date() });
  const [saasId, setSaasId] = useState("all");
  const from = range.from ?? subDays(new Date(), 29);
  const to = range.to ?? from;
  const activeSpan = Math.max(0, differenceInCalendarDays(to, from));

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
    () => (d ? buildFourSeries(from, to, scopedClicks, scopedEvents) : []),
    [d, from, to, scopedClicks, scopedEvents],
  );
  const hasSeriesData = useMemo(
    () => series.some((pt) => pt.visites > 0 || pt.inscriptions > 0 || pt.activations > 0 || pt.abonnements > 0),
    [series],
  );

  const sources = useMemo(
    () => (d ? channelStats(scopedLinks, scopedClicks, scopedEvents).slice(0, 5) : []),
    [d, scopedLinks, scopedClicks, scopedEvents],
  );

  const donutData = useMemo(
    () =>
      sources.map((s, i) => ({
        name: channelLabel(s.channel),
        value: s.clicks > 0 ? s.clicks : s.signups,
        share: s.share,
        color: DONUT_COLORS[i % DONUT_COLORS.length]!,
      })),
    [sources],
  );
  const hasDonutData = donutData.some((x) => x.value > 0);

  const geo = useMemo(
    () => computeGeo(scopedRawClicks, scopedVisitEvents),
    [scopedRawClicks, scopedVisitEvents],
  );

  const flow = useMemo(
    () =>
      d
        ? sankey(
            scopedLinks,
            scopedClicks,
            scopedEvents,
            channelLabel,
            saasId === "all" ? undefined : saasId,
            "channel",
          )
        : { nodes: [], links: [], totalVisits: 0, totalUsers: 0 },
    [d, scopedLinks, scopedClicks, scopedEvents, saasId],
  );

  const topPages = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of scopedVisitEvents) {
      const m = v.metadata as Record<string, unknown> | null | undefined;
      const p =
        (typeof m?.["page_path"] === "string" && m["page_path"].trim()) ||
        extractPath(typeof m?.["url"] === "string" ? m["url"] : null);
      if (p) map.set(p, (map.get(p) ?? 0) + 1);
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([path, views]) => ({ path, views }));
  }, [scopedVisitEvents]);

  const intelligence = useMemo(
    () =>
      d
        ? computeIntelligence(
            from,
            to,
            scopedLinks,
            scopedClicks,
            scopedEvents,
            scopedRawClicks,
            scopedVisitEvents,
            saasId === "all" ? undefined : saasId,
          )
        : null,
    [d, from, to, scopedLinks, scopedClicks, scopedEvents, scopedRawClicks, scopedVisitEvents, saasId],
  );

  const trendDelta = (key: string) =>
    intelligence?.trends.find((t) => t.label.toLowerCase().includes(key))?.deltaPct ?? null;

  const saasMap = useMemo(
    () => new Map(d?.saas.map((s) => [s.id, s])),
    [d],
  );
  const userNames = useMemo(() => {
    const map = new Map<string, string>();
    if (!d) return map;
    for (const e of d.events) {
      const name = eventUserName(e.metadata);
      if (name) map.set(`${e.saas_id}:${e.external_user_id}`, name);
    }
    return map;
  }, [d]);
  const recent = useMemo(() => [...scopedEvents].reverse().slice(0, 5), [scopedEvents]);

  const projectStats = useMemo(() => {
    if (!d) return [];
    const targetSaas = saasId === "all" ? d.saas : d.saas.filter((s) => s.id === saasId);
    const totalClicks = d.clicks.length;
    return targetSaas
      .map((s) => {
        const sClicks = d.clicks.filter((c) => c.saas_id === s.id);
        const sEvents = d.events.filter((e) => e.saas_id === s.id);
        const stats = kpis(sClicks, sEvents);
        const share = totalClicks > 0 ? Math.round((stats.clicks / totalClicks) * 1000) / 10 : 0;
        return { id: s.id, name: s.name, logo_url: s.logo_url, share, ...stats };
      })
      .sort((a, b) => b.clicks - a.clicks || b.signups - a.signups)
      .slice(0, 4);
  }, [d, saasId]);

  const maxProjectClicks = projectStats[0]?.clicks ?? 0;

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Tableau de bord"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {d && d.saas.length > 1 && (
              <Select value={saasId} onValueChange={setSaasId}>
                <SelectTrigger className="w-[155px] sm:w-[170px]" aria-label="Filtrer par SaaS">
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
            <DateRangePicker value={range} onChange={setRange} />
            <LiveIndicator
              live={q.live}
              onToggle={q.toggleLive}
              isFetching={q.isFetching}
              dataUpdatedAt={q.dataUpdatedAt}
              realtimeConnected={q.realtimeConnected}
              onRefresh={() => q.refetch()}
            />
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
          {/* Row 1: 4 KPI Sparkline Cards */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <KpiSparkCard
              id="visites"
              label="Visiteurs"
              value={k?.clicks.toLocaleString("fr-FR") ?? 0}
              delta={trendDelta("visit")}
              icon={Users}
              color="var(--chart-1)"
              sparkData={series.map((s) => s.visites)}
              loading={loading}
            />
            <KpiSparkCard
              id="inscriptions"
              label="Inscriptions"
              value={k?.signups.toLocaleString("fr-FR") ?? 0}
              delta={trendDelta("inscr")}
              icon={UserPlus}
              color="var(--chart-2)"
              sparkData={series.map((s) => s.inscriptions)}
              loading={loading}
            />
            <KpiSparkCard
              id="activations"
              label="Activations"
              value={k?.activations.toLocaleString("fr-FR") ?? 0}
              delta={trendDelta("activ")}
              icon={Zap}
              color="var(--chart-3)"
              sparkData={series.map((s) => s.activations)}
              loading={loading}
            />
            <KpiSparkCard
              id="abonnements"
              label="Abonnements"
              value={k?.subscriptions.toLocaleString("fr-FR") ?? 0}
              delta={trendDelta("abonn")}
              icon={CreditCard}
              color="var(--chart-4)"
              sparkData={series.map((s) => s.abonnements)}
              loading={loading}
            />
          </div>

          {/* Row 2: Global Performance Area Chart */}
          <Card className="min-w-0 gap-0 p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <h2 className="text-sm font-medium sm:text-base">Performance globale</h2>
                <div className="hidden flex-wrap items-center gap-4 text-xs text-muted-foreground sm:flex">
                  {(["visites", "inscriptions", "activations", "abonnements"] as const).map((key) => (
                    <span key={key} className="flex items-center gap-1.5">
                      <span className="size-2 rounded-full" style={{ backgroundColor: chartConfig[key].color }} />
                      {chartConfig[key].label}
                    </span>
                  ))}
                </div>
              </div>

              <div className="inline-flex items-center rounded-lg border bg-muted/40 p-0.5 text-xs">
                {PERIOD_PRESETS.map((p) => {
                  const active = Math.abs(activeSpan - p.days) <= 1;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setRange({ from: subDays(new Date(), p.days), to: new Date() })}
                      className={cn(
                        "rounded-md px-2.5 py-1 font-medium transition-colors",
                        active
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {loading ? (
              <ChartSkeleton className="h-60 sm:h-72" />
            ) : !hasSeriesData ? (
              <EmptyState icon={Activity} title="Aucune activité sur cette période" />
            ) : (
              <>
                <ChartContainer config={chartConfig} className="animate-fade-in h-60 w-full sm:h-72">
                  <AreaChart data={series} margin={{ left: -20, right: 8, top: 6 }}>
                    <defs>
                      {(["visites", "inscriptions", "activations", "abonnements"] as const).map((key) => (
                        <linearGradient key={key} id={`perf-fill-${key}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={`var(--color-${key})`} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={`var(--color-${key})`} stopOpacity={0.01} />
                        </linearGradient>
                      ))}
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.45} />
                    <XAxis
                      dataKey="date"
                      tickLine={false}
                      axisLine={false}
                      minTickGap={28}
                      tickFormatter={(v: string) =>
                        v.includes(":") ? v : format(new Date(v), "d MMM", { locale: fr })
                      }
                    />
                    <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    {(["visites", "inscriptions", "activations", "abonnements"] as const).map((key) => (
                      <Area
                        key={key}
                        dataKey={key}
                        type="monotone"
                        stroke={`var(--color-${key})`}
                        fill={`url(#perf-fill-${key})`}
                        strokeWidth={2}
                        activeDot={{ r: 4, strokeWidth: 0 }}
                      />
                    ))}
                  </AreaChart>
                </ChartContainer>

                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground sm:hidden">
                  {(["visites", "inscriptions", "activations", "abonnements"] as const).map((key) => (
                    <span key={key} className="flex items-center gap-1.5">
                      <span className="size-2 rounded-full" style={{ backgroundColor: chartConfig[key].color }} />
                      {chartConfig[key].label}
                    </span>
                  ))}
                </div>
              </>
            )}
          </Card>

          {/* Row 3: Geographic Map + Sources Donut */}
          <div className="grid min-w-0 gap-4 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7">
              <GeoOverviewCard data={geo} loading={loading} />
            </div>

            <Card className="min-w-0 gap-0 p-5 sm:p-6 lg:col-span-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                    <Share2 className="size-4" />
                  </div>
                  <h2 className="text-sm font-medium">Sources d'acquisition</h2>
                </div>
                <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                  <Link to="/analytique">
                    Voir plus <ArrowRight />
                  </Link>
                </Button>
              </div>

              {loading ? (
                <div className="flex items-center justify-center gap-6 py-4">
                  <Skeleton className="size-36 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2.5">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-4 w-2/3" />
                  </div>
                </div>
              ) : !hasDonutData ? (
                <EmptyState icon={Share2} title="Aucune source" />
              ) : (
                <div className="animate-fade-in grid items-center gap-4 sm:grid-cols-12">
                  <div className="relative mx-auto flex size-44 items-center justify-center sm:col-span-6">
                    <ChartContainer config={{}} className="h-full w-full">
                      <PieChart>
                        <ChartTooltip content={<ChartTooltipContent hideLabel />} />
                        <Pie
                          data={donutData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={52}
                          outerRadius={76}
                          paddingAngle={2}
                          strokeWidth={0}
                        >
                          {donutData.map((entry, idx) => (
                            <Cell key={`${entry.name}-${idx}`} fill={entry.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ChartContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-lg font-semibold tabular-nums leading-none">
                        {k?.clicks.toLocaleString("fr-FR") ?? 0}
                      </span>
                      <span className="mt-1 text-[11px] text-muted-foreground">Trafic total</span>
                    </div>
                  </div>

                  <ul className="space-y-2.5 text-xs sm:col-span-6 sm:text-sm">
                    {donutData.map((s) => (
                      <li key={s.name} className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: s.color }}
                          />
                          <span className="truncate font-medium">{s.name}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {s.share.toFixed(1)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          </div>

          {/* Row 4: Connected Projects + Recent Activity + AI Insights */}
          <div className="grid min-w-0 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {/* Connected Projects */}
            <Card className="min-w-0 gap-0 p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                    <Layers className="size-4" />
                  </div>
                  <h2 className="text-sm font-medium">Projets connectés</h2>
                </div>
                <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                  <Link to="/saas">
                    Voir tout <ArrowRight />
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
                      <li key={p.id} className="flex items-center gap-3">
                        {p.logo_url ? (
                          <img src={p.logo_url} alt="" className="size-9 shrink-0 rounded-lg border object-cover" />
                        ) : (
                          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-sm font-semibold text-primary">
                            {p.name.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium">{p.name}</span>
                            <span className="shrink-0 text-xs tabular-nums">
                              <strong className="font-semibold text-foreground">{p.clicks.toLocaleString("fr-FR")}</strong>{" "}
                              <span className="text-muted-foreground">{p.share.toFixed(1)}%</span>
                            </span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary transition-all duration-300"
                              style={{ width: `${ratio}%` }}
                            />
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            {/* Recent Activity Timeline */}
            <Card className="min-w-0 gap-0 p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                    <Activity className="size-4" />
                  </div>
                  <h2 className="text-sm font-medium">Activité récente</h2>
                </div>
                <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                  <Link to="/evenements">
                    Voir tout <ArrowRight />
                  </Link>
                </Button>
              </div>
              {loading ? (
                <ListRowsSkeleton count={4} />
              ) : !recent.length ? (
                <EmptyState icon={Activity} title="Aucun événement" />
              ) : (
                <ul className="animate-fade-in relative space-y-3 text-sm before:absolute before:inset-y-2 before:left-[7px] before:w-px before:bg-border">
                  {recent.map((e, i) => (
                    <li
                      key={`${e.saas_id}-${e.external_user_id}-${e.created_at}-${i}`}
                      className="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3"
                    >
                      <span
                        className={cn(
                          "relative z-10 size-3.5 shrink-0 rounded-full ring-4 ring-card",
                          EVENT_DOT_CLASS[e.event_type] ?? "bg-muted-foreground",
                        )}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {EVENT_LABEL[e.event_type] ?? e.event_type}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {saasMap.get(e.saas_id)?.name ?? "SaaS"}
                          {userNames.get(`${e.saas_id}:${e.external_user_id}`)
                            ? ` · ${userNames.get(`${e.saas_id}:${e.external_user_id}`)}`
                            : ""}
                          {" · "}
                          {formatDistanceToNow(new Date(e.created_at), { locale: fr, addSuffix: true })}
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

            {/* AI Insights (strictly real data from computeIntelligence) */}
            <Card className="flex min-w-0 flex-col justify-between gap-4 p-5 sm:p-6 md:col-span-2 lg:col-span-1">
              <div>
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                      <Sparkles className="size-4" />
                    </div>
                    <h2 className="text-sm font-medium">Insights IA</h2>
                  </div>
                  <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                    <Link to="/analytique">
                      Détails <ArrowRight />
                    </Link>
                  </Button>
                </div>

                {loading ? (
                  <div className="space-y-3">
                    <Skeleton className="h-16 w-full rounded-lg" />
                    <Skeleton className="h-12 w-full rounded-lg" />
                  </div>
                ) : !intelligence || intelligence.daysWithData === 0 ? (
                  <EmptyState icon={Lightbulb} title="En attente de données" />
                ) : (
                  <div className="animate-fade-in space-y-3">
                    <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
                      <div className="flex items-start gap-3">
                        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
                          <Lightbulb className="size-4" />
                        </div>
                        <p className="text-xs leading-relaxed text-foreground sm:text-sm">
                          {intelligence.summaryText}
                        </p>
                      </div>
                    </div>

                    {intelligence.recommendations.slice(0, 2).map((rec, idx) => (
                      <div key={idx} className="rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs">
                        <div className="font-medium text-foreground">{rec.title}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <Button asChild variant="outline" size="sm" className="w-full">
                <Link to="/analytique">
                  Voir les détails <ArrowRight className="ml-1.5 size-3.5" />
                </Link>
              </Button>
            </Card>
          </div>

          {/* Row 5: Cartographie du parcours (interactive FlowMap card only) */}
          <Card className="min-w-0 gap-0 p-4 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                  <Activity className="size-4" />
                </div>
                <h2 className="text-sm font-medium sm:text-base">Cartographie du parcours</h2>
              </div>
              <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                <Link to="/analytique" search={{ tab: "flow" }}>
                  Voir plus <ArrowRight />
                </Link>
              </Button>
            </div>
            {loading ? (
              <ChartSkeleton className="h-64" />
            ) : (
              <div className="animate-fade-in">
                <FlowMap data={flow} topPages={topPages} />
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

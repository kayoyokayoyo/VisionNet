import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { format, subDays } from "date-fns";
import { fr } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ArrowRight,
  BarChart3,
  Filter,
  Globe,
  Laptop,
  OctagonAlert,
  PlayCircle,
  Radio,
  Repeat,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DevicesPanel } from "@/components/app/analytics/devices-panel";
import { FunnelsPanel } from "@/components/app/analytics/funnels-panel";
import { GeoPanel } from "@/components/app/analytics/geo-panel";
import { IntelligencePanel } from "@/components/app/analytics/intelligence-panel";
import { RealtimePanel } from "@/components/app/analytics/realtime-panel";
import { RetentionPanel } from "@/components/app/analytics/retention-panel";
import { SessionsPanel } from "@/components/app/analytics/sessions-panel";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { EmptyState } from "@/components/app/empty-state";
import { FlowMap } from "@/components/app/flow-map";
import { FunnelChart } from "@/components/app/funnel-chart";
import { LiveIndicator } from "@/components/app/live-indicator";
import { PageHeader } from "@/components/app/page-header";
import { useLiveAnalytics, useRealtimeWindow } from "@/hooks/use-live-analytics";
import { blockingBreakdown, channelStats, dailySeries, funnel, sankey } from "@/lib/analytics";
import {
  computeDevices,
  computeGeo,
  computeIntelligence,
  computeRealtime,
  computeRetention,
} from "@/lib/analytics-intelligence";
import { channelLabel, conversionRate } from "@/lib/channels";
import { extractPath } from "@/lib/user-agent";

type AnalyticsTab = "overview" | "realtime" | "funnels" | "sessions" | "ai" | "retention" | "devices" | "geo";
const VALID_TABS: AnalyticsTab[] = ["overview", "realtime", "funnels", "sessions", "ai", "retention", "devices", "geo"];

export const Route = createFileRoute("/_authenticated/analytique")({
  validateSearch: (search: Record<string, unknown>): { tab?: AnalyticsTab } => {
    const raw = typeof search["tab"] === "string" ? search["tab"] : undefined;
    return raw && VALID_TABS.includes(raw as AnalyticsTab) ? { tab: raw as AnalyticsTab } : {};
  },
  head: () => ({
    meta: [
      { title: "Analytique · VisionNet" },
      { name: "description", content: "Analytique intelligente en temps réel — VisionNet" },
      { property: "og:title", content: "Analytique · VisionNet" },
      { property: "og:description", content: "Analytique intelligente en temps réel — VisionNet" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

const barConfig = {
  clicks: { label: "Visites", color: "var(--chart-1)" },
  signups: { label: "Inscriptions", color: "var(--chart-2)" },
  subscriptions: { label: "Abonnements", color: "var(--chart-3)" },
} satisfies ChartConfig;
const trendConfig = {
  clics: { label: "Visites", color: "var(--chart-1)" },
  inscriptions: { label: "Inscriptions", color: "var(--chart-2)" },
  abonnements: { label: "Abonnements", color: "var(--chart-3)" },
} satisfies ChartConfig;

function Page() {
  const { tab = "overview" } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [range, setRange] = useState<DateRange>({ from: subDays(new Date(), 29), to: new Date() });
  const [saasId, setSaasId] = useState("");
  const [groupBy, setGroupBy] = useState<"channel" | "link">("channel");

  const from = range.from ?? subDays(new Date(), 29);
  const to = range.to ?? from;
  const q = useLiveAnalytics(from, to);
  const rtQuery = useRealtimeWindow(q.live, 30);
  const d = q.data;

  useEffect(() => {
    if (!saasId && d?.saas[0]) setSaasId(d.saas[0].id);
  }, [d, saasId]);

  const setTab = (next: string) => {
    if (!VALID_TABS.includes(next as AnalyticsTab)) return;
    navigate({ search: { tab: next as AnalyticsTab }, replace: true });
  };

  const links = useMemo(() => (Array.isArray(d?.links) ? d.links : []), [d?.links]);
  const saasLinks = useMemo(() => links.filter((l) => l.saas_id === saasId), [links, saasId]);
  const saasLinkIds = useMemo(() => new Set(saasLinks.map((l) => l.id)), [saasLinks]);

  const filteredClicks = useMemo(
    () => (Array.isArray(d?.clicks) ? d.clicks.filter((c) => c.saas_id === saasId) : []),
    [d?.clicks, saasId],
  );
  const filteredEvents = useMemo(
    () => (Array.isArray(d?.events) ? d.events.filter((e) => e.saas_id === saasId) : []),
    [d?.events, saasId],
  );
  const filteredRawClicks = useMemo(
    () => (Array.isArray(d?.rawClicks) ? d.rawClicks.filter((c) => saasLinkIds.has(c.link_id)) : []),
    [d?.rawClicks, saasLinkIds],
  );
  const filteredVisitEvents = useMemo(
    () => (Array.isArray(d?.visitEvents) ? d.visitEvents.filter((v) => v.saas_id === saasId) : []),
    [d?.visitEvents, saasId],
  );

  // Real-time data scoped to this SaaS, always from the trailing 30 minutes
  const rtData = rtQuery.data;
  const rtRawClicks = useMemo(
    () => (rtData ? rtData.rawClicks.filter((c) => saasLinkIds.has(c.link_id)) : []),
    [rtData, saasLinkIds],
  );
  const rtVisitEvents = useMemo(
    () => (rtData ? rtData.visitEvents.filter((v) => v.saas_id === saasId) : []),
    [rtData, saasId],
  );
  const rtEvents = useMemo(
    () => (rtData ? rtData.events.filter((e) => e.saas_id === saasId) : []),
    [rtData, saasId],
  );

  const steps = useMemo(
    () => (d && saasId ? funnel(saasId, links, Array.isArray(d.clicks) ? d.clicks : [], Array.isArray(d.events) ? d.events : []) : []),
    [d, saasId, links],
  );
  const blocking = useMemo(
    () => (d && saasId ? blockingBreakdown(saasId, Array.isArray(d.events) ? d.events : []) : { totalBlocked: 0, steps: [] }),
    [d, saasId],
  );
  const block = blocking.steps[0] ?? null;
  const channels = useMemo(
    () => (d ? channelStats(saasLinks, filteredClicks, filteredEvents) : []),
    [d, saasLinks, filteredClicks, filteredEvents],
  );
  const flow = useMemo(
    () =>
      d && saasId
        ? sankey(links, Array.isArray(d.clicks) ? d.clicks : [], Array.isArray(d.events) ? d.events : [], channelLabel, saasId, groupBy)
        : { nodes: [], links: [], totalVisits: 0, totalUsers: 0 },
    [d, saasId, links, groupBy],
  );
  const topPages = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of filteredVisitEvents) {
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
  }, [filteredVisitEvents]);

  const trend = useMemo(
    () => (d ? dailySeries(from, to, filteredClicks, filteredEvents) : []),
    [d, from, to, filteredClicks, filteredEvents],
  );

  const realtime = useMemo(
    () => computeRealtime(saasLinks, rtRawClicks, rtVisitEvents, rtEvents, rtQuery.dataUpdatedAt || Date.now()),
    [saasLinks, rtRawClicks, rtVisitEvents, rtEvents, rtQuery.dataUpdatedAt],
  );
  const intelligence = useMemo(
    () => computeIntelligence(from, to, saasLinks, filteredClicks, filteredEvents, filteredRawClicks, filteredVisitEvents, saasId),
    [from, to, saasLinks, filteredClicks, filteredEvents, filteredRawClicks, filteredVisitEvents, saasId],
  );
  const retention = useMemo(
    () => computeRetention(from, to, filteredRawClicks, filteredVisitEvents, filteredEvents),
    [from, to, filteredRawClicks, filteredVisitEvents, filteredEvents],
  );
  const devices = useMemo(
    () => computeDevices(filteredRawClicks, filteredVisitEvents),
    [filteredRawClicks, filteredVisitEvents],
  );
  const geo = useMemo(
    () => computeGeo(filteredRawClicks, filteredVisitEvents),
    [filteredRawClicks, filteredVisitEvents],
  );

  if (!q.isLoading && !d?.saas.length) {
    return (
      <>
        <PageHeader title="Analytique" />
        <EmptyState icon={BarChart3} title="Ajoutez d'abord un SaaS" />
      </>
    );
  }

  const loading = q.isLoading;

  return (
    <>
      <PageHeader
        title="Analytique"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <LiveIndicator
              live={q.live}
              onToggle={q.toggleLive}
              isFetching={q.isFetching || rtQuery.isFetching}
              dataUpdatedAt={q.dataUpdatedAt}
              realtimeConnected={q.realtimeConnected}
              onRefresh={() => {
                q.refetch();
                rtQuery.refetch();
              }}
            />
            <DateRangePicker value={range} onChange={setRange} />
          </div>
        }
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-xs">
          <Select value={saasId} onValueChange={setSaasId}>
            <SelectTrigger aria-label="SaaS">
              <SelectValue placeholder="Choisir un SaaS" />
            </SelectTrigger>
            <SelectContent>
              {d?.saas.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button asChild variant="outline" className="w-full sm:w-auto">
          <Link to="/evolution">
            Suivre chaque utilisateur <ArrowRight />
          </Link>
        </Button>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <div className="overflow-x-auto pb-1">
          <TabsList className="inline-flex h-auto w-max gap-1 p-1">
            <TabsTrigger value="overview" className="gap-1.5 text-xs sm:text-sm">
              <BarChart3 className="size-3.5" />
              Vue d'ensemble
            </TabsTrigger>
            <TabsTrigger value="realtime" className="gap-1.5 text-xs sm:text-sm">
              <Radio className="size-3.5" />
              Temps réel
              {!rtQuery.isLoading && realtime.active5m > 0 && (
                <span className="ml-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                  {realtime.active5m}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="funnels" className="gap-1.5 text-xs sm:text-sm">
              <Filter className="size-3.5" />
              Tunnels
            </TabsTrigger>
            <TabsTrigger value="sessions" className="gap-1.5 text-xs sm:text-sm">
              <PlayCircle className="size-3.5" />
              Sessions
            </TabsTrigger>
            <TabsTrigger value="ai" className="gap-1.5 text-xs sm:text-sm">
              <Sparkles className="size-3.5" />
              IA & Prédictions
            </TabsTrigger>
            <TabsTrigger value="retention" className="gap-1.5 text-xs sm:text-sm">
              <Repeat className="size-3.5" />
              Fidélisation
            </TabsTrigger>
            <TabsTrigger value="devices" className="gap-1.5 text-xs sm:text-sm">
              <Laptop className="size-3.5" />
              Appareils
            </TabsTrigger>
            <TabsTrigger value="geo" className="gap-1.5 text-xs sm:text-sm">
              <Globe className="size-3.5" />
              Géolocalisation
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="space-y-4">
          <Card className="gap-0 p-5 sm:p-6">
            <h2 className="mb-4 text-sm font-medium">Évolution dans le temps</h2>
            {loading ? (
              <Skeleton className="h-64 w-full" />
            ) : (
              <ChartContainer config={trendConfig} className="h-64 w-full">
                <AreaChart data={trend} margin={{ left: -20, right: 8 }}>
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
                  {(["clics", "inscriptions", "abonnements"] as const).map((key) => (
                    <Area
                      key={key}
                      dataKey={key}
                      type="monotone"
                      stroke={`var(--color-${key})`}
                      fill={`var(--color-${key})`}
                      fillOpacity={0.12}
                      strokeWidth={2}
                    />
                  ))}
                </AreaChart>
              </ChartContainer>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card className="gap-0 p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium">Entonnoir</h2>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={() => setTab("funnels")}>
                  Tunnels personnalisés <ArrowRight className="ml-1 size-3" />
                </Button>
              </div>
              {loading ? <Skeleton className="h-48 w-full" /> : <FunnelChart steps={steps} />}
            </Card>
            <Card className="flex flex-col gap-0 p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium">Étape de blocage</h2>
                {blocking.totalBlocked > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {blocking.totalBlocked} bloqué{blocking.totalBlocked > 1 ? "s" : ""}
                  </span>
                )}
              </div>
              {loading ? (
                <Skeleton className="h-32 w-full" />
              ) : block ? (
                <div className="flex flex-1 flex-col justify-between gap-5">
                  <div className="space-y-4">
                    <div className="flex items-start gap-3 rounded-lg border bg-warning/5 p-3.5">
                      <div className="grid size-10 shrink-0 place-items-center rounded-full bg-warning/15 text-warning-foreground dark:text-warning">
                        <OctagonAlert className="size-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-muted-foreground">Principal point d'arrêt</div>
                        <div className="truncate text-base font-semibold">{block.step}</div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          {block.users} bloqué{block.users > 1 ? "s" : ""} · {block.pct}%
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {blocking.steps.slice(0, 5).map((item) => (
                        <div key={item.step} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-medium">{item.step}</span>
                            <span className="shrink-0 tabular-nums text-muted-foreground">
                              {item.users} ({item.pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-warning/70" style={{ width: `${item.pct}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <Button asChild variant="outline" size="sm" className="w-full">
                    <Link to="/evolution" search={{ blockingStep: block.step }}>
                      Voir les utilisateurs concernés <ArrowRight />
                    </Link>
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Aucun blocage détecté.</p>
              )}
            </Card>
          </div>

          <Card className="gap-0 p-5 sm:p-6">
            <h2 className="mb-4 text-sm font-medium">Performance par canal</h2>
            {loading ? (
              <Skeleton className="h-56 w-full" />
            ) : !channels.length ? (
              <EmptyState title="Aucune donnée" />
            ) : (
              <>
                <ChartContainer config={barConfig} className="h-56 w-full">
                  <BarChart data={channels.map((c) => ({ ...c, name: channelLabel(c.channel) }))} margin={{ left: -20 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} />
                    <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey="clicks" fill="var(--color-clicks)" radius={4} />
                    <Bar dataKey="signups" fill="var(--color-signups)" radius={4} />
                    <Bar dataKey="subscriptions" fill="var(--color-subscriptions)" radius={4} />
                  </BarChart>
                </ChartContainer>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="py-2 font-medium">Canal</th>
                        <th className="text-right font-medium">Part</th>
                        <th className="text-right font-medium">Visites</th>
                        <th className="text-right font-medium">Inscr.</th>
                        <th className="text-right font-medium">Abo.</th>
                        <th className="text-right font-medium">Conv.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y tabular-nums">
                      {channels.map((c) => (
                        <tr key={c.channel}>
                          <td className="py-2">{channelLabel(c.channel)}</td>
                          <td className="text-right">{c.share}%</td>
                          <td className="text-right">{c.clicks}</td>
                          <td className="text-right">{c.signups}</td>
                          <td className="text-right">{c.subscriptions}</td>
                          <td className="text-right">{conversionRate(c.subscriptions, c.clicks)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          <Card className="gap-0 p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-medium">Cartographie du parcours utilisateur</h2>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground">Grouper par</span>
                <Select value={groupBy} onValueChange={(v) => setGroupBy(v as "channel" | "link")}>
                  <SelectTrigger className="h-7 w-[120px] text-xs" aria-label="Grouper par">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="channel">Canal</SelectItem>
                    <SelectItem value="link">Lien affilié</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {loading ? (
              <Skeleton className="h-72 w-full" />
            ) : !flow.links.length ? (
              <EmptyState title="Aucun parcours attribué" />
            ) : (
              <FlowMap data={flow} topPages={topPages} />
            )}
          </Card>
        </TabsContent>

        <TabsContent value="realtime">
          <RealtimePanel data={realtime} loading={rtQuery.isLoading} live={q.live} />
        </TabsContent>

        <TabsContent value="funnels">
          <FunnelsPanel
            saasId={saasId}
            links={saasLinks}
            clicks={filteredClicks}
            events={filteredEvents}
            loading={loading}
          />
        </TabsContent>

        <TabsContent value="sessions">
          <SessionsPanel
            links={saasLinks}
            rawClicks={filteredRawClicks}
            visitEvents={filteredVisitEvents}
            events={filteredEvents}
            loading={loading}
          />
        </TabsContent>

        <TabsContent value="ai">
          <IntelligencePanel data={intelligence} loading={loading} />
        </TabsContent>

        <TabsContent value="retention">
          <RetentionPanel data={retention} loading={loading} />
        </TabsContent>

        <TabsContent value="devices">
          <DevicesPanel data={devices} loading={loading} />
        </TabsContent>

        <TabsContent value="geo">
          <GeoPanel data={geo} loading={loading} />
        </TabsContent>
      </Tabs>
    </>
  );
}

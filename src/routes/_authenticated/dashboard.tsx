import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { subDays, format, formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ArrowRight,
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
import { DateRangePicker } from "@/components/app/date-range-picker";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ChartSkeleton } from "@/components/app/loading-skeletons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { LiveIndicator } from "@/components/app/live-indicator";
import { useLiveAnalytics } from "@/hooks/use-live-analytics";
import { channelStats, dailySeries, eventUserName, kpis } from "@/lib/analytics";
import { channelLabel } from "@/lib/channels";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Tableau de bord · VisionNet" },
      { name: "description", content: "Tableau de bord — VisionNet" },
      { property: "og:title", content: "Tableau de bord · VisionNet" },
      { property: "og:description", content: "Tableau de bord — VisionNet" },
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

  const k = d ? kpis(scopedClicks, scopedEvents) : null;
  const series = d ? dailySeries(from, to, scopedClicks, scopedEvents) : [];
  const sources = d ? channelStats(scopedLinks, scopedClicks, scopedEvents).slice(0, 5) : [];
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

  return (
    <>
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

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <StatCard label="Visites" value={k?.clicks.toLocaleString("fr-FR") ?? 0} icon={MousePointerClick} loading={loading} />
        <StatCard label="Inscriptions" value={k?.signups.toLocaleString("fr-FR") ?? 0} icon={UserPlus} loading={loading} />
        <StatCard label="Activations" value={k?.activations.toLocaleString("fr-FR") ?? 0} icon={Zap} loading={loading} />
        <StatCard label="Abonnements" value={k?.subscriptions.toLocaleString("fr-FR") ?? 0} icon={CreditCard} loading={loading} />
        <StatCard label="Conversion" value={`${k?.conversion ?? 0}%`} icon={Percent} loading={loading} />
      </div>

      <Card className="mt-4 gap-0 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Évolution sur la période</h2>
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
          <ChartSkeleton className="h-64" />
        ) : (
          <ChartContainer config={chartConfig} className="animate-fade-in h-64 w-full">
            <AreaChart data={series} margin={{ left: -20, right: 8 }}>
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

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="gap-0 p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Top sources</h2>
            <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
              <Link to="/analytique">
                Analytique <ArrowRight />
              </Link>
            </Button>
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !sources.length ? (
            <EmptyState icon={LayoutDashboard} title="Aucune donnée" />
          ) : (
            <ul className="space-y-3.5 text-sm">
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
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${Math.min(100, s.share)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="gap-0 p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Derniers événements</h2>
            <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
              <Link to="/evenements">
                Voir plus <ArrowRight />
              </Link>
            </Button>
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !recent.length ? (
            <EmptyState title="Aucun événement" />
          ) : (
            <ul className="divide-y text-sm">
              {recent.map((e, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5">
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
  );
}

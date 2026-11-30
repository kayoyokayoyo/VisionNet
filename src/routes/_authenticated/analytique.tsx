import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { subDays } from "date-fns";
import type { DateRange } from "react-day-picker";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Link } from "@tanstack/react-router";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { ArrowRight, BarChart3, OctagonAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { FlowMap } from "@/components/app/flow-map";
import { FunnelChart } from "@/components/app/funnel-chart";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { LiveIndicator } from "@/components/app/live-indicator";
import { useLiveAnalytics } from "@/hooks/use-live-analytics";
import { blockingBreakdown, channelStats, dailySeries, funnel, sankey } from "@/lib/analytics";
import { channelLabel, conversionRate } from "@/lib/channels";

export const Route = createFileRoute("/_authenticated/analytique")({
  head: () => ({
    meta: [
      { title: "Analytique · VisionNet" },
      { name: "description", content: "Analytique — VisionNet" },
      { property: "og:title", content: "Analytique · VisionNet" },
      { property: "og:description", content: "Analytique — VisionNet" },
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
  const [range, setRange] = useState<DateRange>({ from: subDays(new Date(), 29), to: new Date() });
  const [saasId, setSaasId] = useState("");
  const [groupBy, setGroupBy] = useState<"channel" | "link">("channel");
  const from = range.from ?? subDays(new Date(), 29); const to = range.to ?? from;
  const q = useLiveAnalytics(from, to);
  const d = q.data;
  useEffect(() => { if (!saasId && d?.saas[0]) setSaasId(d.saas[0].id); }, [d, saasId]);

  if (!q.isLoading && !d?.saas.length) return (<><PageHeader title="Analytique" /><EmptyState icon={BarChart3} title="Ajoutez d'abord un SaaS" /></>);

  const clicks = Array.isArray(d?.clicks) ? d.clicks : [];
  const events = Array.isArray(d?.events) ? d.events : [];
  const saasLinks = Array.isArray(d?.links) ? d.links.filter((l) => l.saas_id === saasId) : [];
  const steps = d && saasId ? funnel(saasId, Array.isArray(d.links) ? d.links : [], clicks, events) : [];
  const blocking = d && saasId ? blockingBreakdown(saasId, events) : { totalBlocked: 0, steps: [] };
  const block = blocking.steps[0] ?? null;
  const channels = d ? channelStats(saasLinks, clicks.filter((c) => c.saas_id === saasId), events.filter((e) => e.saas_id === saasId)) : [];
  const flow = d && saasId ? sankey(Array.isArray(d.links) ? d.links : [], clicks, events, channelLabel, saasId, groupBy) : { nodes: [], links: [], totalVisits: 0, totalUsers: 0 };
  const trend = d ? dailySeries(from, to, clicks.filter((c) => c.saas_id === saasId), events.filter((e) => e.saas_id === saasId)) : [];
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
              isFetching={q.isFetching}
              dataUpdatedAt={q.dataUpdatedAt}
              realtimeConnected={q.realtimeConnected}
              onRefresh={() => q.refetch()}
            />
            <DateRangePicker value={range} onChange={setRange} />
          </div>
        }
      />
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-xs">
        <Select value={saasId} onValueChange={setSaasId}>
          <SelectTrigger aria-label="SaaS"><SelectValue placeholder="Choisir un SaaS" /></SelectTrigger>
          <SelectContent>{d?.saas.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
        </Select>
        </div>
        <Button asChild variant="outline" className="w-full sm:w-auto"><Link to="/evolution">Suivre chaque utilisateur <ArrowRight /></Link></Button>
      </div>

      <Card className="mb-4 gap-0 p-5 sm:p-6">
        <h2 className="mb-4 text-sm font-medium">Évolution dans le temps</h2>
        {loading ? <Skeleton className="h-64 w-full" /> : (
          <ChartContainer config={trendConfig} className="h-64 w-full">
            <AreaChart data={trend} margin={{ left: -20, right: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={24} tickFormatter={(v: string) => format(new Date(v), "d MMM", { locale: fr })} />
              <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              {(["clics", "inscriptions", "abonnements"] as const).map((key) => (
                <Area key={key} dataKey={key} type="monotone" stroke={`var(--color-${key})`} fill={`var(--color-${key})`} fillOpacity={0.12} strokeWidth={2} />
              ))}
            </AreaChart>
          </ChartContainer>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Entonnoir</h2>
          {loading ? <Skeleton className="h-48 w-full" /> : <FunnelChart steps={steps} />}
        </Card>
        <Card className="flex flex-col gap-0 p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Étape de blocage</h2>
            {blocking.totalBlocked > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {blocking.totalBlocked} non-abonné{blocking.totalBlocked > 1 ? "s" : ""}
              </span>
            )}
          </div>
          {loading ? <Skeleton className="h-32 w-full" /> : block ? (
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
                      {block.users} utilisateur{block.users > 1 ? "s" : ""} bloqué{block.users > 1 ? "s" : ""} · {block.pct}% des non-abonnés
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-medium text-muted-foreground">Répartition des arrêts</div>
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
            <p className="text-sm text-muted-foreground">Aucun blocage détecté sur cette période.</p>
          )}
        </Card>
      </div>

      <Card className="mt-4 gap-0 p-5 sm:p-6">
        <h2 className="mb-4 text-sm font-medium">Performance par canal</h2>
        {loading ? <Skeleton className="h-56 w-full" /> : !channels.length ? <EmptyState title="Aucune donnée" /> : (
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
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2 font-medium">Canal</th><th className="text-right font-medium">Part</th><th className="text-right font-medium">Visites</th><th className="text-right font-medium">Inscr.</th><th className="text-right font-medium">Abo.</th><th className="text-right font-medium">Conv.</th></tr></thead>
                <tbody className="divide-y tabular-nums">
                  {channels.map((c) => (
                    <tr key={c.channel}><td className="py-2">{channelLabel(c.channel)}</td><td className="text-right">{c.share}%</td><td className="text-right">{c.clicks}</td><td className="text-right">{c.signups}</td><td className="text-right">{c.subscriptions}</td><td className="text-right">{conversionRate(c.subscriptions, c.clicks)}%</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Card className="mt-4 gap-0 p-5 sm:p-6">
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
        {loading ? <Skeleton className="h-72 w-full" /> : !flow.links.length ? <EmptyState title="Aucun parcours attribué" /> : (
          <FlowMap data={flow} />
        )}
      </Card>
    </>
  );
}

import { useMemo, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { Activity, Eye, Globe, Laptop, MapPin, Monitor, Radio, Smartphone, Tablet, Users } from "lucide-react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { StatCard } from "@/components/app/stat-card";
import type { RealtimeSummary } from "@/lib/analytics-intelligence";
import { countryFlag } from "@/lib/geo-codes";

const chartConfig = {
  visits: { label: "Visites", color: "var(--chart-1)" },
  events: { label: "Interactions", color: "var(--chart-3)" },
} satisfies ChartConfig;

const badgeVariant = (type: string): "default" | "secondary" | "outline" | "destructive" => {
  if (type === "subscription_activated") return "default";
  if (type === "subscription_cancelled") return "destructive";
  if (type === "signup" || type === "activation") return "secondary";
  return "outline";
};

const FEED_FILTERS = [
  { id: "all", label: "Tous" },
  { id: "visit", label: "Visites" },
  { id: "click", label: "Clics" },
  { id: "signup", label: "Inscriptions" },
  { id: "conversion", label: "Conversions" },
] as const;

type FeedFilter = (typeof FEED_FILTERS)[number]["id"];

function DeviceIcon({ kind }: { kind: string }) {
  if (kind === "mobile") return <Smartphone className="size-3.5 text-muted-foreground" />;
  if (kind === "tablet") return <Tablet className="size-3.5 text-muted-foreground" />;
  return <Monitor className="size-3.5 text-muted-foreground" />;
}

export function RealtimePanel({ data, loading, live }: { data: RealtimeSummary; loading: boolean; live: boolean }) {
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("all");

  const filteredFeed = useMemo(() => {
    if (feedFilter === "all") return data.feed;
    if (feedFilter === "conversion") {
      return data.feed.filter((i) => i.eventType === "activation" || i.eventType === "subscription_activated");
    }
    return data.feed.filter((i) => i.eventType === feedFilter);
  }, [data.feed, feedFilter]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Actifs (5 min)" value={data.active5m} icon={Radio} loading={loading} />
        <StatCard label="Actifs (30 min)" value={data.active30m} icon={Users} loading={loading} />
        <StatCard label="Visites (30 min)" value={data.visits30m} icon={Eye} loading={loading} />
        <StatCard label="Événements (30 min)" value={data.interactions30m} icon={Activity} loading={loading} />
      </div>

      <Card className="gap-0 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Activité en direct (30 min)</h2>
          <Badge variant={live ? "default" : "secondary"} className="gap-1.5">
            <span className={live ? "size-2 rounded-full bg-current animate-pulse" : "size-2 rounded-full bg-current opacity-50"} />
            {live ? "Direct · auto 5 s" : "En pause"}
          </Badge>
        </div>
        {loading ? (
          <Skeleton className="h-52 w-full" />
        ) : (
          <ChartContainer config={chartConfig} className="h-52 w-full">
            <AreaChart data={data.minuteSeries} margin={{ left: -20, right: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="minute" tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Area dataKey="visits" type="monotone" stroke="var(--color-visits)" fill="var(--color-visits)" fillOpacity={0.14} strokeWidth={2} />
              <Area dataKey="events" type="monotone" stroke="var(--color-events)" fill="var(--color-events)" fillOpacity={0.14} strokeWidth={2} />
            </AreaChart>
          </ChartContainer>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-3 text-sm font-medium">Pages consultées</h2>
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : !data.pages.length ? (
            <EmptyState icon={Eye} title="Aucune page active" />
          ) : (
            <div className="space-y-2">
              {data.pages.map((p) => (
                <div key={p.path} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
                  <span className="truncate font-mono text-xs">{p.path}</span>
                  <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground tabular-nums">
                    <span>{p.visitors} vis.</span>
                    <span className="font-semibold text-foreground">{p.views}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-3 text-sm font-medium">Sources & canaux</h2>
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : !data.sources.length ? (
            <EmptyState icon={Globe} title="Aucune source active" />
          ) : (
            <div className="space-y-3">
              {data.sources.map((s) => (
                <div key={s.source} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="truncate font-medium">{s.source}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {s.count} · {s.share}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.max(4, s.share)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-3 text-sm font-medium">Localisation en direct</h2>
          {loading ? (
            <Skeleton className="h-36 w-full" />
          ) : !data.locations.length ? (
            <EmptyState icon={MapPin} title="Aucune localisation détectée" />
          ) : (
            <div className="space-y-2.5">
              {data.locations.map((loc) => (
                <div key={loc.label} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex min-w-0 items-center gap-2 truncate">
                      {loc.countryCode ? <span>{countryFlag(loc.countryCode)}</span> : null}
                      <span className="truncate">{loc.label}</span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {loc.count} · {loc.share}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-chart-2 transition-all" style={{ width: `${Math.max(4, loc.share)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-3 text-sm font-medium">Appareils actifs</h2>
          {loading ? (
            <Skeleton className="h-36 w-full" />
          ) : !data.devices.length ? (
            <EmptyState icon={Laptop} title="Aucun appareil détecté" />
          ) : (
            <div className="space-y-2.5">
              {data.devices.map((dev) => (
                <div key={dev.key} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2">
                      <DeviceIcon kind={dev.key} />
                      <span>{dev.label}</span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {dev.count} · {dev.share}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-chart-3 transition-all" style={{ width: `${Math.max(4, dev.share)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="gap-0 p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Flux en direct</h2>
          <div className="flex flex-wrap gap-1">
            {FEED_FILTERS.map((f) => (
              <Button
                key={f.id}
                type="button"
                variant={feedFilter === f.id ? "default" : "ghost"}
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setFeedFilter(f.id)}
              >
                {f.label}
              </Button>
            ))}
          </div>
        </div>
        {loading ? (
          <Skeleton className="h-44 w-full" />
        ) : !filteredFeed.length ? (
          <EmptyState icon={Activity} title="Aucune activité récente" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 font-medium">Événement</th>
                  <th className="py-2 font-medium">Page / Lien</th>
                  <th className="py-2 font-medium">Source</th>
                  <th className="py-2 font-medium">Visiteur</th>
                  <th className="py-2 text-right font-medium">Quand</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredFeed.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-3">
                      <Badge variant={badgeVariant(item.eventType)}>{item.label}</Badge>
                    </td>
                    <td className="max-w-[200px] truncate py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                      {item.page ?? "—"}
                    </td>
                    <td className="py-2.5 pr-3">{item.source}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                      {item.visitorId ? item.visitorId.slice(0, 12) : "—"}
                    </td>
                    <td className="py-2.5 text-right text-xs whitespace-nowrap text-muted-foreground">
                      {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true, locale: fr })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

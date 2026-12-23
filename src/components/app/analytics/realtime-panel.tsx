import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { Activity, Eye, Globe, Radio, Users } from "lucide-react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { StatCard } from "@/components/app/stat-card";
import type { RealtimeSummary } from "@/lib/analytics-intelligence";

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

export function RealtimePanel({ data, loading, live }: { data: RealtimeSummary; loading: boolean; live: boolean }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Visiteurs actifs (5 min)" value={data.active5m} icon={Radio} loading={loading} />
        <StatCard label="Visiteurs actifs (30 min)" value={data.active30m} icon={Users} loading={loading} />
        <StatCard label="Visites (30 min)" value={data.visits30m} icon={Eye} loading={loading} />
        <StatCard label="Interactions en direct (30 min)" value={data.interactions30m} icon={Activity} loading={loading} />
      </div>

      <Card className="gap-0 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium">Activité minute par minute (30 dernières minutes)</h2>
            <p className="text-xs text-muted-foreground">
              Comptages réels enregistrés via tracker.js, liens /r/ et webhooks serveur.
            </p>
          </div>
          <Badge variant={live ? "default" : "secondary"} className="gap-1.5">
            <span className={live ? "size-2 rounded-full bg-current animate-pulse" : "size-2 rounded-full bg-current opacity-50"} />
            {live ? "Direct actif" : "En pause"}
          </Badge>
        </div>
        {loading ? (
          <Skeleton className="h-56 w-full" />
        ) : (
          <ChartContainer config={chartConfig} className="h-56 w-full">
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
          <h2 className="mb-4 text-sm font-medium">Pages consultées (30 min)</h2>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !data.pages.length ? (
            <EmptyState icon={Eye} title="Aucune page consultée récemment" description="Les pages s'afficheront dès qu'une visite est reçue par tracker.js." />
          ) : (
            <div className="space-y-2.5">
              {data.pages.map((p) => (
                <div key={p.path} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
                  <span className="truncate font-mono text-xs">{p.path}</span>
                  <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground tabular-nums">
                    <span>{p.visitors} visiteur{p.visitors > 1 ? "s" : ""}</span>
                    <span className="font-semibold text-foreground">{p.views} vue{p.views > 1 ? "s" : ""}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="gap-0 p-5 sm:p-6">
          <h2 className="mb-4 text-sm font-medium">Sources de trafic actives (30 min)</h2>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : !data.sources.length ? (
            <EmptyState icon={Globe} title="Aucune source active" description="Les sources proviennent des canaux d'affiliation et des référents HTTP." />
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

      <Card className="gap-0 p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Interactions en direct</h2>
          <span className="text-xs text-muted-foreground tabular-nums">{data.feed.length} récente{data.feed.length > 1 ? "s" : ""}</span>
        </div>
        {loading ? (
          <Skeleton className="h-48 w-full" />
        ) : !data.feed.length ? (
          <EmptyState icon={Activity} title="En attente d'activité en direct" description="Aucune visite ni interaction enregistrée au cours des 30 dernières minutes." />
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
                {data.feed.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-3">
                      <Badge variant={badgeVariant(item.eventType)}>{item.label}</Badge>
                    </td>
                    <td className="max-w-[220px] truncate py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                      {item.page ?? "—"}
                    </td>
                    <td className="py-2.5 pr-3">{item.source}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                      {item.visitorId ? item.visitorId.slice(0, 12) : "—"}
                    </td>
                    <td className="py-2.5 text-right text-xs text-muted-foreground whitespace-nowrap">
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

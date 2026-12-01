import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { subDays, format, formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Activity, ArrowLeft, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LiveIndicator } from "@/components/app/live-indicator";
import { useLiveAnalytics } from "@/hooks/use-live-analytics";
import { eventUserName } from "@/lib/analytics";
import { channelLabel } from "@/lib/channels";

export const Route = createFileRoute("/_authenticated/evenements")({
  head: () => ({
    meta: [
      { title: "Événements · VisionNet" },
      { name: "description", content: "Historique complet des événements — VisionNet" },
      { property: "og:title", content: "Événements · VisionNet" },
      { property: "og:description", content: "Historique complet des événements — VisionNet" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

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

const EVENT_DETAIL: Record<string, string> = {
  signup: "Compte créé",
  onboarding_step: "Étape complétée",
  activation: "Onboarding terminé",
  subscription_activated: "Abonnement activé",
  subscription_cancelled: "Abonnement annulé",
};

const PAGE_SIZE = 50;

function Page() {
  const [range, setRange] = useState<DateRange>({ from: subDays(new Date(), 29), to: new Date() });
  const [saasId, setSaasId] = useState("all");
  const [eventType, setEventType] = useState("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const from = range.from ?? subDays(new Date(), 29);
  const to = range.to ?? from;

  const q = useLiveAnalytics(from, to);
  const d = q.data;
  const loading = q.isLoading;

  const saasName = useMemo(() => new Map(d?.saas.map((s) => [s.id, s.name])), [d]);
  const linkChannel = useMemo(() => new Map(d?.links.map((l) => [l.id, l.channel])), [d]);
  const userNames = useMemo(() => {
    const map = new Map<string, string>();
    if (!d) return map;
    for (const e of d.events) {
      const name = eventUserName(e.metadata);
      if (name) map.set(`${e.saas_id}:${e.external_user_id}`, name);
    }
    return map;
  }, [d]);

  const filtered = useMemo(() => {
    if (!d) return [];
    const term = search.trim().toLowerCase();
    return [...d.events]
      .reverse()
      .filter((e) => {
        if (saasId !== "all" && e.saas_id !== saasId) return false;
        if (eventType !== "all" && e.event_type !== eventType) return false;
        if (!term) return true;
        const sName = (saasName.get(e.saas_id) ?? "").toLowerCase();
        const uName = (userNames.get(`${e.saas_id}:${e.external_user_id}`) ?? "").toLowerCase();
        return (
          uName.includes(term) ||
          e.external_user_id.toLowerCase().includes(term) ||
          (e.step ?? "").toLowerCase().includes(term) ||
          sName.includes(term)
        );
      });
  }, [d, saasId, eventType, search, saasName, userNames]);

  const visible = filtered.slice(0, limit);
  const signupsCount = filtered.filter((e) => e.event_type === "signup").length;
  const stepsCount = filtered.filter((e) => e.event_type === "onboarding_step" || e.event_type === "activation").length;
  const paidCount = filtered.filter((e) => e.event_type === "subscription_activated").length;

  return (
    <>
      <PageHeader
        title="Événements"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/dashboard">
                <ArrowLeft />
                Tableau de bord
              </Link>
            </Button>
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
      <p className="-mt-2 mb-5 max-w-2xl text-sm text-muted-foreground sm:-mt-3 sm:mb-6">
        Journal complet des événements reçus sur la période sélectionnée.
      </p>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[
          ["Total événements", filtered.length],
          ["Inscriptions", signupsCount],
          ["Onboarding / Activations", stepsCount],
          ["Abonnements", paidCount],
        ].map(([label, val]) => (
          <Card key={String(label)} className="flex min-w-0 flex-col gap-1 p-4 sm:p-5">
            <span className="truncate text-xs text-muted-foreground sm:text-sm">{label}</span>
            {loading ? (
              <Skeleton className="h-8 w-16" />
            ) : (
              <span className="text-xl font-semibold tabular-nums sm:text-2xl">{Number(val).toLocaleString("fr-FR")}</span>
            )}
          </Card>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="relative col-span-2 sm:col-span-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setLimit(PAGE_SIZE); }}
            placeholder="Rechercher utilisateur, étape, SaaS…"
            aria-label="Rechercher un événement"
            className="pl-9"
          />
        </div>
        <Select value={saasId} onValueChange={(v) => { setSaasId(v); setLimit(PAGE_SIZE); }}>
          <SelectTrigger aria-label="SaaS" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les SaaS</SelectItem>
            {d?.saas.map((s) => (
              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={eventType} onValueChange={(v) => { setEventType(v); setLimit(PAGE_SIZE); }}>
          <SelectTrigger aria-label="Type d'événement" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les types</SelectItem>
            <SelectItem value="signup">Inscription</SelectItem>
            <SelectItem value="onboarding_step">Étape d'onboarding</SelectItem>
            <SelectItem value="activation">Activation</SelectItem>
            <SelectItem value="subscription_activated">Abonnement activé</SelectItem>
            <SelectItem value="subscription_cancelled">Abonnement annulé</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card className="overflow-hidden p-0">
        {loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : !filtered.length ? (
          <div className="p-6">
            <EmptyState icon={Activity} title="Aucun événement sur cette période" />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/30 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">SaaS</th>
                    <th className="px-4 py-3 font-medium">Utilisateur</th>
                    <th className="px-4 py-3 font-medium">Détail / Étape</th>
                    <th className="px-4 py-3 font-medium">Source</th>
                    <th className="px-4 py-3 text-right font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visible.map((e, i) => {
                    const ch = e.link_id ? linkChannel.get(e.link_id) : undefined;
                    const uName = userNames.get(`${e.saas_id}:${e.external_user_id}`);
                    const detail = e.step || EVENT_DETAIL[e.event_type] || "—";
                    return (
                      <tr key={`${e.saas_id}-${e.external_user_id}-${e.created_at}-${i}`} className="hover:bg-muted/30">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusBadge tone={EVENT_TONE[e.event_type] ?? "neutral"}>
                            {EVENT_LABEL[e.event_type] ?? e.event_type}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3 font-medium whitespace-nowrap">
                          {saasName.get(e.saas_id) ?? "SaaS"}
                        </td>
                        <td className="max-w-[200px] px-4 py-3">
                          {uName ? (
                            <div className="min-w-0">
                              <div className="truncate font-medium">{uName}</div>
                              <div className="truncate font-mono text-[11px] text-muted-foreground">{e.external_user_id}</div>
                            </div>
                          ) : (
                            <span className="block truncate font-mono text-xs text-muted-foreground">{e.external_user_id}</span>
                          )}
                        </td>
                        <td className="max-w-[220px] truncate px-4 py-3 text-muted-foreground">
                          {detail}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                          {ch ? channelLabel(ch) : "Direct"}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="text-xs font-medium tabular-nums">
                            {format(new Date(e.created_at), "d MMM yyyy, HH:mm", { locale: fr })}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {formatDistanceToNow(new Date(e.created_at), { locale: fr, addSuffix: true })}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {visible.length < filtered.length && (
              <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
                <span>
                  {visible.length} sur {filtered.length} événement{filtered.length > 1 ? "s" : ""}
                </span>
                <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
                  Afficher {Math.min(PAGE_SIZE, filtered.length - visible.length)} de plus
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}

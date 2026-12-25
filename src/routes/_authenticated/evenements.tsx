import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { subDays, format, formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Activity, ArrowRight, Download, ListFilter, PlayCircle, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { StatusBadge } from "@/components/app/status-badge";
import { SessionsPanel } from "@/components/app/analytics/sessions-panel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ListRowsSkeleton } from "@/components/app/loading-skeletons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LiveIndicator } from "@/components/app/live-indicator";
import { useLiveAnalytics } from "@/hooks/use-live-analytics";
import { eventUserName, type EventRow, type LinkMeta } from "@/lib/analytics";
import { channelLabel } from "@/lib/channels";
import { extractPath } from "@/lib/user-agent";
import { maskSensitiveText } from "@/lib/sessions";

type ViewMode = "log" | "replay";

export const Route = createFileRoute("/_authenticated/evenements")({
  validateSearch: (s: Record<string, unknown>): { view?: ViewMode } =>
    s["view"] === "replay" ? { view: "replay" } : {},
  head: () => ({
    meta: [
      { title: "Événements & Sessions · VisionNet" },
      { name: "description", content: "Journal des événements et Session Replay — VisionNet" },
      { property: "og:title", content: "Événements & Sessions · VisionNet" },
      { property: "og:description", content: "Journal des événements et Session Replay — VisionNet" },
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

function readPagePath(meta: unknown): string | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const obj = meta as Record<string, unknown>;
  const pp = typeof obj["page_path"] === "string" && obj["page_path"].trim() ? obj["page_path"].trim() : null;
  if (pp) return pp;
  return extractPath(typeof obj["url"] === "string" ? obj["url"] : null);
}

function csvCell(v: string) {
  return `"${v.replace(/"/g, '""')}"`;
}

function Page() {
  const { view: initView = "log" } = Route.useSearch();
  const [view, setView] = useState<ViewMode>(initView);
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
  const scopedLinks = useMemo(
    () => (d ? (saasId === "all" ? d.links : d.links.filter((l) => l.saas_id === saasId)) : []),
    [d, saasId],
  );
  const scopedLinkIds = useMemo(() => new Set(scopedLinks.map((l) => l.id)), [scopedLinks]);

  const linkResolver = useMemo(() => {
    const allLinks = d?.links ?? [];
    const byId = new Map<string, LinkMeta>(allLinks.map((l) => [l.id, l]));
    const byCode = new Map<string, LinkMeta>();
    for (const l of allLinks) {
      if (l.code && !l.system_kind && l.channel !== "unknown" && l.channel !== "invalid") {
        byCode.set(`${l.saas_id}:${l.code}`, l);
      }
    }
    return (e: EventRow): string => {
      if (e.ref_code) {
        const hit = byCode.get(`${e.saas_id}:${e.ref_code}`);
        if (hit) return channelLabel(hit.channel);
      }
      const l = e.link_id ? byId.get(e.link_id) : undefined;
      if (l && !l.system_kind && l.channel !== "unknown" && l.channel !== "invalid") {
        return channelLabel(l.channel);
      }
      return "Direct";
    };
  }, [d?.links]);

  const userNames = useMemo(() => {
    const map = new Map<string, string>();
    if (!d) return map;
    for (const e of d.events) {
      const name = eventUserName(e.metadata);
      if (name) map.set(`${e.saas_id}:${e.external_user_id}`, name);
    }
    return map;
  }, [d]);

  const scopedEvents = useMemo(
    () => (d ? (saasId === "all" ? d.events : d.events.filter((e) => e.saas_id === saasId)) : []),
    [d, saasId],
  );
  const scopedRawClicks = useMemo(
    () => (d ? (saasId === "all" ? d.rawClicks : d.rawClicks.filter((c) => scopedLinkIds.has(c.link_id))) : []),
    [d, saasId, scopedLinkIds],
  );
  const scopedVisitEvents = useMemo(
    () => (d ? (saasId === "all" ? d.visitEvents : d.visitEvents.filter((v) => v.saas_id === saasId)) : []),
    [d, saasId],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return [...scopedEvents]
      .reverse()
      .filter((e) => {
        if (eventType !== "all" && e.event_type !== eventType) return false;
        if (!term) return true;
        const sName = (saasName.get(e.saas_id) ?? "").toLowerCase();
        const uName = (userNames.get(`${e.saas_id}:${e.external_user_id}`) ?? "").toLowerCase();
        const path = (readPagePath(e.metadata) ?? "").toLowerCase();
        const source = linkResolver(e).toLowerCase();
        return (
          uName.includes(term) ||
          e.external_user_id.toLowerCase().includes(term) ||
          (e.step ?? "").toLowerCase().includes(term) ||
          sName.includes(term) ||
          path.includes(term) ||
          source.includes(term)
        );
      });
  }, [scopedEvents, eventType, search, saasName, userNames, linkResolver]);

  const visible = filtered.slice(0, limit);
  const signupsCount = filtered.filter((e) => e.event_type === "signup").length;
  const stepsCount = filtered.filter((e) => e.event_type === "onboarding_step" || e.event_type === "activation").length;
  const paidCount = filtered.filter((e) => e.event_type === "subscription_activated").length;

  const exportCsv = () => {
    if (!filtered.length) return;
    const header = ["Date", "Type", "SaaS", "Utilisateur", "Détail", "Page", "Source"];
    const rows = filtered.map((e) => [
      e.created_at,
      EVENT_LABEL[e.event_type] ?? e.event_type,
      saasName.get(e.saas_id) ?? "SaaS",
      maskSensitiveText(userNames.get(`${e.saas_id}:${e.external_user_id}`) ?? e.external_user_id),
      maskSensitiveText(e.step || EVENT_DETAIL[e.event_type] || ""),
      readPagePath(e.metadata) ?? "",
      linkResolver(e),
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `visionnet-evenements-${format(from, "yyyy-MM-dd")}_${format(to, "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-w-0">
      <PageHeader
        title="Événements"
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

      {/* Unified controls: view switch + SaaS scope + quick link to Evolution */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
            <Button
              type="button"
              variant={view === "log" ? "default" : "ghost"}
              size="sm"
              className="h-7 gap-1.5 px-3 text-xs"
              onClick={() => setView("log")}
            >
              <ListFilter className="size-3.5" />
              Journal
            </Button>
            <Button
              type="button"
              variant={view === "replay" ? "default" : "ghost"}
              size="sm"
              className="h-7 gap-1.5 px-3 text-xs"
              onClick={() => setView("replay")}
            >
              <PlayCircle className="size-3.5" />
              Sessions & Replay
            </Button>
          </div>

          <Select value={saasId} onValueChange={(v) => { setSaasId(v); setLimit(PAGE_SIZE); }}>
            <SelectTrigger aria-label="SaaS" className="h-8 w-[180px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les SaaS</SelectItem>
              {d?.saas.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {view === "log" && filtered.length > 0 && (
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={exportCsv}>
              <Download className="size-3.5" />
              Export CSV
            </Button>
          )}
          <Button asChild variant="ghost" size="sm" className="h-8 text-xs text-muted-foreground">
            <Link to="/evolution">
              Progression utilisateurs <ArrowRight className="ml-1 size-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      {view === "replay" ? (
        <SessionsPanel
          links={scopedLinks}
          rawClicks={scopedRawClicks}
          visitEvents={scopedVisitEvents}
          events={scopedEvents}
          saasNames={saasName}
          loading={loading}
        />
      ) : (
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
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
                  <span className="text-xl font-semibold tabular-nums sm:text-2xl">
                    {Number(val).toLocaleString("fr-FR")}
                  </span>
                )}
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setLimit(PAGE_SIZE); }}
                placeholder="Utilisateur, étape, page, source…"
                aria-label="Rechercher un événement"
                className="pl-9"
              />
            </div>
            <Select value={eventType} onValueChange={(v) => { setEventType(v); setLimit(PAGE_SIZE); }}>
              <SelectTrigger aria-label="Type d'événement" className="w-full">
                <SelectValue />
              </SelectTrigger>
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

          <Card className="min-w-0 overflow-hidden p-0">
            {loading ? (
              <div className="p-4">
                <ListRowsSkeleton count={6} />
              </div>
            ) : !filtered.length ? (
              <div className="p-6">
                <EmptyState icon={Activity} title="Aucun événement sur cette période" />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead className="border-b bg-muted/30 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-medium">Type</th>
                        <th className="px-4 py-3 font-medium">SaaS</th>
                        <th className="px-4 py-3 font-medium">Utilisateur</th>
                        <th className="px-4 py-3 font-medium">Détail / Page</th>
                        <th className="px-4 py-3 font-medium">Source</th>
                        <th className="px-4 py-3 text-right font-medium">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {visible.map((e, i) => {
                        const source = linkResolver(e);
                        const uName = userNames.get(`${e.saas_id}:${e.external_user_id}`);
                        const detail = e.step || EVENT_DETAIL[e.event_type] || "—";
                        const pagePath = readPagePath(e.metadata);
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
                                  <div className="truncate font-medium">{maskSensitiveText(uName)}</div>
                                  <div className="truncate font-mono text-[11px] text-muted-foreground">
                                    {maskSensitiveText(e.external_user_id)}
                                  </div>
                                </div>
                              ) : (
                                <span className="block truncate font-mono text-xs text-muted-foreground">
                                  {maskSensitiveText(e.external_user_id)}
                                </span>
                              )}
                            </td>
                            <td className="max-w-[240px] px-4 py-3">
                              <div className="truncate text-muted-foreground">{maskSensitiveText(detail)}</div>
                              {pagePath && (
                                <div className="truncate font-mono text-[11px] text-muted-foreground/80">
                                  {pagePath}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                              {source}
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
        </div>
      )}
    </div>
  );
}

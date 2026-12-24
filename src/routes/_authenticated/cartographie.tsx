import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { subDays } from "date-fns";
import type { DateRange } from "react-day-picker";
import {
  GitBranch,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { EmptyState } from "@/components/app/empty-state";
import { ErrorState } from "@/components/app/error-state";
import { JourneyMapCanvas } from "@/components/app/journey-map-canvas";
import { LiveIndicator } from "@/components/app/live-indicator";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useLiveAnalytics } from "@/hooks/use-live-analytics";
import { buildJourneyFlow, type JourneyFlowType } from "@/lib/analytics";
import { channelLabel } from "@/lib/channels";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/cartographie")({
  head: () => ({
    meta: [
      { title: "Cartographie des parcours · VisionNet" },
      {
        name: "description",
        content: "Exploration interactive des parcours utilisateurs, transitions, abandons et conversions.",
      },
      { property: "og:title", content: "Cartographie des parcours · VisionNet" },
      {
        property: "og:description",
        content: "Exploration interactive des parcours utilisateurs, transitions, abandons et conversions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CartographiePage,
});

const JOURNEY_TYPE_OPTIONS: { value: JourneyFlowType; label: string }[] = [
  { value: "all", label: "Tous les parcours" },
  { value: "converted", label: "Convertis" },
  { value: "activated", label: "Activés" },
  { value: "dropoff", label: "Abandons" },
  { value: "cancelled", label: "Annulés" },
];

function pct(val: number, total: number) {
  if (total <= 0) return "0%";
  const p = Math.min(100, (val / total) * 100);
  return `${p >= 10 || p === 0 ? Math.round(p) : p.toFixed(1)}%`;
}

function CartographiePage() {
  const [range, setRange] = useState<DateRange | undefined>(() => ({
    from: subDays(new Date(), 29),
    to: new Date(),
  }));
  const [saasId, setSaasId] = useState<string>("all");
  const [linkId, setLinkId] = useState<string>("all");
  const [source, setSource] = useState<string>("all");
  const [journeyType, setJourneyType] = useState<JourneyFlowType>("all");
  const [groupBy, setGroupBy] = useState<"channel" | "link">("channel");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const from = range?.from ?? subDays(new Date(), 29);
  const to = range?.to ?? from;

  const q = useLiveAnalytics(from, to);
  const d = q.data;
  const loading = q.isPending;

  // Map of SaaS names for breakdown display
  const saasNames = useMemo(
    () => new Map((d?.saas ?? []).map((s) => [s.id, s.name])),
    [d],
  );

  // Real links scoped to selected SaaS
  const scopedLinks = useMemo(() => {
    if (!d) return [];
    const list = saasId === "all" ? d.links : d.links.filter((l) => l.saas_id === saasId);
    return list.filter((l) => !l.system_kind && l.channel !== "unknown" && l.channel !== "invalid");
  }, [d, saasId]);

  // Real sources available in the selected SaaS / link scope
  const availableSources = useMemo(() => {
    if (!d) return [];
    const set = new Set<string>();
    const links = saasId === "all" ? d.links : d.links.filter((l) => l.saas_id === saasId);
    const linkById = new Map(links.map((l) => [l.id, l]));
    for (const c of d.clicks) {
      const l = c.link_id ? linkById.get(c.link_id) : undefined;
      if (saasId !== "all" && (c.saas_id ?? l?.saas_id) !== saasId) continue;
      const ch = l?.channel ?? "unknown";
      set.add(ch === "invalid" ? "unknown" : ch);
    }
    for (const e of d.events) {
      if (saasId !== "all" && e.saas_id !== saasId) continue;
      const l = e.link_id ? linkById.get(e.link_id) : undefined;
      const ch = l?.channel ?? "unknown";
      set.add(ch === "invalid" ? "unknown" : ch);
    }
    return [...set]
      .map((slug) => ({ slug, label: channelLabel(slug) }))
      .sort((a, b) => a.label.localeCompare(b.label, "fr"));
  }, [d, saasId]);

  const flow = useMemo(
    () =>
      d
        ? buildJourneyFlow(d.links, d.clicks, d.events, channelLabel, {
            saasId,
            linkId,
            source,
            journeyType,
            groupBy,
          })
        : null,
    [d, saasId, linkId, source, journeyType, groupBy],
  );

  const activeFilterCount =
    (saasId !== "all" ? 1 : 0) +
    (linkId !== "all" ? 1 : 0) +
    (source !== "all" ? 1 : 0) +
    (journeyType !== "all" ? 1 : 0);

  const resetFilters = () => {
    setSaasId("all");
    setLinkId("all");
    setSource("all");
    setJourneyType("all");
  };

  const handleSaasChange = (val: string) => {
    setSaasId(val);
    setLinkId("all");
  };

  const hasFlowData = !!flow && flow.links.length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Compact Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <GitBranch className="size-4" />
          </div>
          <h1 className="truncate text-lg font-semibold tracking-tight sm:text-xl">
            Cartographie des parcours
          </h1>
          <LiveIndicator
            live={q.live}
            isFetching={q.isFetching}
            dataUpdatedAt={q.dataUpdatedAt}
            realtimeConnected={q.realtimeConnected}
            onToggle={q.toggleLive}
            onRefresh={() => q.refetch()}
          />
        </div>

        <div className="flex items-center gap-2">
          {/* Group-by compact toggle */}
          <div
            className="inline-flex items-center rounded-lg border bg-muted/40 p-0.5 text-xs"
            role="group"
            aria-label="Regroupement des sources"
          >
            <button
              type="button"
              onClick={() => setGroupBy("channel")}
              className={cn(
                "rounded-md px-2.5 py-1 font-medium transition-colors",
                groupBy === "channel"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Source
            </button>
            <button
              type="button"
              onClick={() => setGroupBy("link")}
              className={cn(
                "rounded-md px-2.5 py-1 font-medium transition-colors",
                groupBy === "link"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Lien
            </button>
          </div>

          {/* Mobile filter toggle */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 md:hidden"
            onClick={() => setMobileFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal className="size-3.5" />
            Filtres
            {activeFilterCount > 0 && (
              <span className="inline-flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                {activeFilterCount}
              </span>
            )}
          </Button>
        </div>
      </div>

      {/* Minimalist Filter Bar */}
      <div
        className={cn(
          "flex-wrap items-center gap-2",
          mobileFiltersOpen ? "flex" : "hidden md:flex",
        )}
      >
        <DateRangePicker value={range} onChange={setRange} />

        {/* SaaS Filter */}
        <Select value={saasId} onValueChange={handleSaasChange}>
          <SelectTrigger className="h-9 w-full min-w-[140px] sm:w-44" aria-label="Filtrer par SaaS">
            <SelectValue placeholder="Tous les SaaS" />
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

        {/* Project / Link Filter */}
        <Select value={linkId} onValueChange={setLinkId}>
          <SelectTrigger className="h-9 w-full min-w-[140px] sm:w-44" aria-label="Filtrer par projet ou lien">
            <SelectValue placeholder="Tous les projets" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les projets</SelectItem>
            <SelectItem value="system">Lien système</SelectItem>
            {scopedLinks.map((l) => (
              <SelectItem key={l.id} value={l.id}>
                {l.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Source Filter */}
        <Select value={source} onValueChange={setSource}>
          <SelectTrigger className="h-9 w-full min-w-[130px] sm:w-40" aria-label="Filtrer par source">
            <SelectValue placeholder="Toutes sources" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toutes sources</SelectItem>
            {availableSources.map((s) => (
              <SelectItem key={s.slug} value={s.slug}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Journey Type Filter */}
        <Select
          value={journeyType}
          onValueChange={(v) => setJourneyType(v as JourneyFlowType)}
        >
          <SelectTrigger className="h-9 w-full min-w-[145px] sm:w-44" aria-label="Filtrer par type de parcours">
            <SelectValue placeholder="Type de parcours" />
          </SelectTrigger>
          <SelectContent>
            {JOURNEY_TYPE_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {activeFilterCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={resetFilters}
          >
            <RotateCcw className="size-3.5" />
            Réinitialiser
          </Button>
        )}
      </div>

      {/* Synthetic KPI Ribbon (compact inline metrics — no heavy cards) */}
      {!q.isError && (
        <div className="flex items-center gap-x-5 gap-y-2 overflow-x-auto border-y py-2 text-xs whitespace-nowrap sm:gap-x-7">
          {loading ? (
            <>
              <Skeleton className="h-4 w-24 shrink-0" />
              <Skeleton className="h-4 w-28 shrink-0" />
              <Skeleton className="h-4 w-28 shrink-0" />
              <Skeleton className="h-4 w-28 shrink-0" />
              <Skeleton className="h-4 w-24 shrink-0" />
            </>
          ) : flow ? (
            <>
              <InlineKpi
                dot="var(--chart-1)"
                label="Visites"
                value={flow.totalVisits.toLocaleString("fr-FR")}
              />
              <InlineKpi
                dot="var(--chart-2)"
                label="Inscriptions"
                value={flow.totalSignups.toLocaleString("fr-FR")}
                meta={pct(flow.totalSignups, flow.totalVisits)}
              />
              <InlineKpi
                dot="var(--chart-3)"
                label="Activations"
                value={flow.totalActivated.toLocaleString("fr-FR")}
                meta={pct(flow.totalActivated, flow.totalSignups)}
              />
              <InlineKpi
                dot="var(--success)"
                label="Conversions"
                value={flow.totalPaid.toLocaleString("fr-FR")}
                meta={`${flow.conversionRate}%`}
              />
              <InlineKpi
                dot="var(--muted-foreground)"
                label="Abandons"
                value={flow.totalDropoffs.toLocaleString("fr-FR")}
                meta={pct(flow.totalDropoffs, flow.totalVisits)}
              />
              {flow.totalCancelled > 0 && (
                <InlineKpi
                  dot="var(--warning)"
                  label="Annulés"
                  value={flow.totalCancelled.toLocaleString("fr-FR")}
                />
              )}
            </>
          ) : null}
        </div>
      )}

      {/* Main Immersive Map Area */}
      {q.isError ? (
        <div className="flex flex-1 items-center justify-center rounded-xl border bg-card">
          <ErrorState onRetry={() => q.refetch()} />
        </div>
      ) : loading ? (
        <div className="flex min-h-[460px] flex-1 flex-col items-center justify-center gap-4 rounded-xl border bg-card/50 p-6">
          <Skeleton className="h-full w-full rounded-lg" />
        </div>
      ) : !hasFlowData ? (
        <div className="flex min-h-[420px] flex-1 items-center justify-center rounded-xl border bg-background bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:24px_24px]">
          <EmptyState
            icon={GitBranch}
            title={
              activeFilterCount > 0
                ? "Aucun parcours pour ces filtres"
                : "Aucun parcours collecté"
            }
            description={
              activeFilterCount > 0
                ? "Essayez d'élargir la période ou de réinitialiser les filtres."
                : "Les flux apparaîtront ici dès que VisionNet aura enregistré des visites ou événements."
            }
            action={
              activeFilterCount > 0 ? (
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  <RotateCcw className="size-3.5" />
                  Réinitialiser les filtres
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <JourneyMapCanvas
          data={flow}
          saasNames={saasNames}
          showSaasBreakdown={saasId === "all"}
          className="h-[62svh] min-h-[440px] lg:h-auto lg:min-h-0"
        />
      )}
    </div>
  );
}

function InlineKpi({
  dot,
  label,
  value,
  meta,
}: {
  dot: string;
  label: string;
  value: string;
  meta?: string;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: dot }}
      />
      <span className="text-muted-foreground">{label}</span>
      <strong className="font-semibold tabular-nums text-foreground">{value}</strong>
      {meta ? (
        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
          {meta}
        </span>
      ) : null}
    </div>
  );
}

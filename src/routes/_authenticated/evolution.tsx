import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { subDays, format, formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { Check, Copy, RotateCcw, Search, TrendingUp, UserRound } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { LiveIndicator } from "@/components/app/live-indicator";
import { useLiveAnalytics } from "@/hooks/use-live-analytics";
import { isUserBlocked, userJourneys, type Journey } from "@/lib/analytics";
import { channelLabel } from "@/lib/channels";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/evolution")({
  validateSearch: (s: Record<string, unknown>): { blockingStep?: string } =>
    typeof s["blockingStep"] === "string" ? { blockingStep: s["blockingStep"] } : {},
  head: () => ({
    meta: [
      { title: "Évolution · VisionNet" },
      { name: "description", content: "Suivi de l'évolution individuelle de chaque utilisateur — VisionNet" },
      { property: "og:title", content: "Évolution · VisionNet" },
      { property: "og:description", content: "Suivi de l'évolution individuelle de chaque utilisateur" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

const STAGES = ["Visite", "Inscription", "Onboarding", "Abonné"] as const;
const EVENT_LABEL: Record<string, string> = {
  signup: "Inscription",
  onboarding_step: "Étape d'onboarding",
  activation: "Activation",
  subscription_activated: "Abonnement activé",
  subscription_cancelled: "Abonnement annulé",
};
const EVENT_TONE: Record<string, "primary" | "success" | "warning" | "danger" | "neutral"> = {
  signup: "primary",
  onboarding_step: "neutral",
  activation: "success",
  subscription_activated: "success",
  subscription_cancelled: "danger",
};
const EVENT_DOT: Record<string, string> = {
  signup: "bg-primary",
  onboarding_step: "bg-muted-foreground",
  activation: "bg-emerald-500",
  subscription_activated: "bg-emerald-500",
  subscription_cancelled: "bg-destructive",
};

function stageBadge(j: Journey) {
  if (j.cancelled) return <StatusBadge tone="danger">Annulé</StatusBadge>;
  if (j.stage === 3) return <StatusBadge tone="success">Abonné</StatusBadge>;
  if (j.events.some((e) => e.event_type === "activation")) {
    return <StatusBadge tone="primary">Offre gratuite</StatusBadge>;
  }
  const tone = j.stage === 2 ? "warning" : "primary";
  return <StatusBadge tone={tone}>{STAGES[j.stage]}</StatusBadge>;
}

function avatarTone(j: Journey) {
  if (j.cancelled) return "bg-destructive/15 text-destructive";
  if (j.stage === 3) return "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400";
  if (j.stage === 2) return "bg-amber-500/15 text-amber-600 dark:text-amber-400";
  return "bg-primary/15 text-primary";
}

function formatDurationMs(ms: number) {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  return `${d} j`;
}

function pctLabel(part: number, total: number) {
  if (!total) return "0%";
  return `${Math.round(Math.min(100, (part / total) * 100))}%`;
}

function initials(id: string) {
  const clean = id.replace(/[^a-zA-Z0-9]/g, "");
  return (clean.slice(0, 2) || "U").toUpperCase();
}

function lastStepOf(j: Journey) {
  for (let i = j.events.length - 1; i >= 0; i--) {
    const e = j.events[i]!;
    if (e.step) return e.step;
  }
  return null;
}

function Page() {
  const { blockingStep: initBlockingStep } = Route.useSearch();
  const navigate = useNavigate();
  const [range, setRange] = useState<DateRange>({ from: subDays(new Date(), 89), to: new Date() });
  const [saasId, setSaasId] = useState("all");
  const [stage, setStage] = useState("all");
  const [channel, setChannel] = useState("all");
  const [search, setSearch] = useState("");
  // If a blockingStep param arrived, we pre-fill a "blocking search" filter.
  // We track it separately so we can display a dismissible banner.
  const [activeBlockingFilter, setActiveBlockingFilter] = useState<string | null>(
    initBlockingStep ?? null,
  );
  const [selected, setSelected] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const from = range.from ?? subDays(new Date(), 89);
  const to = range.to ?? from;
  const q = useLiveAnalytics(from, to);
  const d = q.data;
  const saasName = useMemo(() => new Map(d?.saas.map((s) => [s.id, s.name])), [d]);
  const journeys = useMemo(() => (d ? userJourneys(d.links, d.events) : []), [d]);

  const availableChannels = useMemo(() => {
    const set = new Set<string>();
    for (const j of journeys) set.add(j.channel ?? "unknown");
    return [...set];
  }, [journeys]);

  const list = useMemo(() => {
    const term = search.trim().toLowerCase();
    return journeys.filter((j) => {
      if (saasId !== "all" && j.saasId !== saasId) return false;
      if (channel !== "all" && (j.channel ?? "unknown") !== channel) return false;
      if (stage !== "all") {
        if (stage === "cancelled") { if (!j.cancelled) return false; }
        else if (j.cancelled || String(j.stage) !== stage) return false;
      }
      // Blocking step filter: user signed up, never activated/subscribed, last step = that step
      if (activeBlockingFilter) {
        if (j.cancelled || !isUserBlocked(j.events)) return false;
        const lastStep = (() => {
          const steps = j.events
            .filter((e) => e.event_type === "onboarding_step" && e.step)
            .sort((a, b) => a.created_at.localeCompare(b.created_at));
          return steps.length ? steps[steps.length - 1]!.step : "Inscription";
        })();
        if (lastStep !== activeBlockingFilter) return false;
      }
      return (
        j.userId.toLowerCase().includes(term) ||
        (j.userName?.toLowerCase().includes(term) ?? false) ||
        (j.userEmail?.toLowerCase().includes(term) ?? false)
      );
    });
  }, [journeys, saasId, channel, stage, search, activeBlockingFilter]);

  const keyOf = (j: Journey) => `${j.saasId}:${j.userId}`;
  const current = list.find((j) => keyOf(j) === selected) ?? null;
  useEffect(() => {
    if (!isMobile && !current && list[0]) setSelected(keyOf(list[0]));
  }, [isMobile, current, list]);

  const total = list.length;
  const inOnboarding = list.filter((j) => !j.cancelled && j.stage === 2).length;
  const paid = list.filter((j) => !j.cancelled && j.stage === 3).length;
  const cancelled = list.filter((j) => j.cancelled).length;
  const activatedOrPaid = list.filter((j) => j.stage >= 2).length;

  if (!q.isLoading && !d?.saas.length) {
    return (
      <>
        <PageHeader title="Évolution" />
        <EmptyState icon={TrendingUp} title="Ajoutez d'abord un SaaS" />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Évolution"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeBlockingFilter && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => {
                  setActiveBlockingFilter(null);
                  navigate({ to: "/evolution", search: {} });
                }}
              >
                <RotateCcw className="size-3" />
                Supprimer le filtre
              </Button>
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
      <p className="-mt-2 mb-5 max-w-2xl text-sm text-muted-foreground sm:-mt-3 sm:mb-6">
        Suivez le parcours individuel de chaque utilisateur, de l'inscription jusqu'à l'abonnement.
      </p>

      {activeBlockingFilter && (
        <div className="mb-5 flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/8 px-4 py-3 text-sm">
          <span className="mt-0.5 size-2 shrink-0 rounded-full bg-warning" />
          <div className="min-w-0">
            <span className="font-medium">Filtre actif — étape de blocage :</span>{" "}
            <span className="text-muted-foreground">
              Affichage des utilisateurs bloqués à l'étape{" "}
              <strong className="text-foreground">« {activeBlockingFilter} »</strong> (inscrits, non abonnés,
              sans progression supplémentaire).
            </span>
          </div>
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiCard
          label="Utilisateurs suivis"
          value={total}
          sub={`${pctLabel(activatedOrPaid, total)} activés`}
          loading={q.isLoading}
        />
        <KpiCard
          label="En onboarding"
          value={inOnboarding}
          sub={`${pctLabel(inOnboarding, total)} du total`}
          loading={q.isLoading}
        />
        <KpiCard
          label="Abonnés actifs"
          value={paid}
          sub={`${pctLabel(paid, total)} conversion`}
          loading={q.isLoading}
        />
        <KpiCard
          label="Annulés"
          value={cancelled}
          sub={cancelled > 0 ? `${pctLabel(cancelled, total)} du total` : "Aucune annulation"}
          loading={q.isLoading}
        />
      </div>

      <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom ou ID…"
            aria-label="Rechercher un utilisateur"
            className="pl-9"
          />
        </div>
        <Select value={saasId} onValueChange={setSaasId}>
          <SelectTrigger aria-label="SaaS" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les SaaS</SelectItem>
            {d?.saas.map((s) => (
              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={channel} onValueChange={setChannel}>
          <SelectTrigger aria-label="Canal" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous les canaux</SelectItem>
            {availableChannels.map((c) => (
              <SelectItem key={c} value={c}>{channelLabel(c)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={stage} onValueChange={setStage}>
          <SelectTrigger aria-label="Étape" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toutes les étapes</SelectItem>
            <SelectItem value="1">Inscription</SelectItem>
            <SelectItem value="2">Onboarding</SelectItem>
            <SelectItem value="3">Abonné</SelectItem>
            <SelectItem value="cancelled">Annulé</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card className="min-w-0 overflow-hidden p-0">
          <div className="flex items-center justify-between border-b px-4 py-2.5 text-xs text-muted-foreground">
            <span>{list.length} utilisateur{list.length > 1 ? "s" : ""}</span>
            <span>Progression</span>
          </div>
          {q.isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
            </div>
          ) : !list.length ? (
            <div className="p-4 sm:p-6">
              <EmptyState icon={UserRound} title="Aucun utilisateur sur cette période" />
            </div>
          ) : (
            <ul className="max-h-[65vh] divide-y overflow-y-auto lg:max-h-[calc(100vh-20rem)]">
              {list.map((j) => {
                const step = lastStepOf(j);
                const isSelected = selected === keyOf(j);
                const label = j.userName || j.userEmail || j.userId;
                return (
                  <li key={keyOf(j)}>
                    <button
                      type="button"
                      onClick={() => setSelected(keyOf(j))}
                      className={cn(
                        "flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-muted/60 sm:px-4",
                        isSelected && "bg-muted",
                      )}
                    >
                      <div
                        className={cn(
                          "grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold",
                          avatarTone(j),
                        )}
                      >
                        {initials(label)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">{label}</span>
                          {stageBadge(j)}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="truncate">
                            {saasName.get(j.saasId) ?? "SaaS"} · {j.channel ? channelLabel(j.channel) : "Direct"}
                            {step ? ` · ${step}` : ""}
                          </span>
                          <span className="shrink-0">
                            {formatDistanceToNow(new Date(j.lastAt), { locale: fr, addSuffix: true })}
                          </span>
                        </div>
                        <div className="mt-2 grid grid-cols-3 gap-1">
                          {[1, 2, 3].map((s) => (
                            <span
                              key={s}
                              className={cn(
                                "h-1 rounded-full",
                                j.stage >= s
                                  ? j.cancelled
                                    ? "bg-destructive"
                                    : j.stage === 3
                                      ? "bg-emerald-500"
                                      : "bg-primary"
                                  : "bg-muted-foreground/20",
                              )}
                            />
                          ))}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {isMobile ? (
          <Sheet open={!!current} onOpenChange={(o) => !o && setSelected(null)}>
            <SheetContent side="bottom" className="max-h-[88vh] overflow-y-auto rounded-t-2xl">
              <SheetHeader className="border-b pb-3 text-left">
                <div className="flex items-center justify-between gap-2 pr-8">
                  <SheetTitle className="truncate">
                    {current ? current.userName || current.userEmail || current.userId : ""}
                  </SheetTitle>
                  {current ? stageBadge(current) : null}
                </div>
              </SheetHeader>
              {current ? (
                <div className="px-4 pt-3 pb-6">
                  <Detail j={current} saas={saasName.get(current.saasId)} />
                </div>
              ) : null}
            </SheetContent>
          </Sheet>
        ) : (
          <Card className="min-w-0 p-6 lg:sticky lg:top-20 lg:self-start">
            {current ? (
              <Detail j={current} saas={saasName.get(current.saasId)} showHeader />
            ) : (
              <EmptyState icon={UserRound} title="Sélectionnez un utilisateur" />
            )}
          </Card>
        )}
      </div>
    </>
  );
}

function KpiCard({
  label,
  value,
  sub,
  loading,
}: {
  label: string;
  value: number;
  sub: string;
  loading: boolean;
}) {
  return (
    <Card className="flex min-w-0 flex-col gap-1 p-4 sm:p-5">
      <span className="truncate text-xs text-muted-foreground sm:text-sm">{label}</span>
      {loading ? (
        <Skeleton className="h-8 w-16" />
      ) : (
        <>
          <span className="text-xl font-semibold tabular-nums sm:text-2xl">{value}</span>
          <span className="truncate text-xs text-muted-foreground">{sub}</span>
        </>
      )}
    </Card>
  );
}

function Detail({
  j,
  saas,
  showHeader = false,
}: {
  j: Journey;
  saas: string | undefined;
  showHeader?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const durationMs = Math.max(0, new Date(j.lastAt).getTime() - new Date(j.firstAt).getTime());
  const onboardingSteps = useMemo(() => {
    const seen = new Set<string>();
    const steps: string[] = [];
    for (const e of j.events) {
      if (e.event_type === "onboarding_step" && e.step && !seen.has(e.step)) {
        seen.add(e.step);
        steps.push(e.step);
      }
    }
    return steps;
  }, [j.events]);

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(j.userId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard denial
    }
  };

  const displayName = j.userName || j.userEmail || j.userId;

  return (
    <div className="space-y-6">
      {showHeader && (
        <div className="flex items-center justify-between gap-3 border-b pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={cn(
                "grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold",
                avatarTone(j),
              )}
            >
              {initials(displayName)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-base font-semibold">{displayName}</h2>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6 shrink-0 text-muted-foreground"
                  onClick={copyId}
                  aria-label="Copier l'identifiant"
                  title={`Copier l'ID : ${j.userId}`}
                >
                  {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                </Button>
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {j.userName || j.userEmail ? (
                  <>
                    {j.userEmail && j.userName ? `${j.userEmail} · ` : ""}
                    <span className="font-mono">ID: {j.userId}</span> ·{" "}
                  </>
                ) : null}
                Première activité {formatDistanceToNow(new Date(j.firstAt), { locale: fr, addSuffix: true })}
              </p>
            </div>
          </div>
          {stageBadge(j)}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3.5 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">SaaS</dt>
          <dd className="mt-0.5 truncate font-medium">{saas ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Source</dt>
          <dd className="mt-0.5 truncate font-medium">{j.channel ? channelLabel(j.channel) : "Direct"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Événements</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{j.events.length}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Durée</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{formatDurationMs(durationMs)}</dd>
        </div>
      </dl>

      <ol className="grid grid-cols-3 gap-2" aria-label="Progression">
        {STAGES.slice(1).map((label, i) => {
          const done = j.stage >= i + 1;
          return (
            <li key={label} className="min-w-0">
              <div
                className={cn(
                  "h-1.5 rounded-full",
                  done ? (j.cancelled ? "bg-destructive" : "bg-primary") : "bg-muted",
                )}
              />
              <div
                className={cn(
                  "mt-2 flex items-center gap-1 truncate text-xs",
                  done ? "font-medium" : "text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3.5 shrink-0" /> : null}
                <span className="truncate">{label}</span>
              </div>
            </li>
          );
        })}
      </ol>

      {onboardingSteps.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Étapes complétées ({onboardingSteps.length})
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {onboardingSteps.map((s) => (
              <span
                key={s}
                className="inline-flex items-center gap-1 rounded-md border bg-muted/30 px-2 py-0.5 text-xs font-medium"
              >
                <Check className="size-3 text-emerald-500" />
                {s}
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        <h3 className="mb-4 text-sm font-medium">Chronologie</h3>
        <ol className="relative space-y-5 border-l pl-6">
          {j.events.map((e, i) => {
            const prev = i > 0 ? j.events[i - 1] : null;
            const deltaMs = prev
              ? Math.max(0, new Date(e.created_at).getTime() - new Date(prev.created_at).getTime())
              : null;
            return (
              <li key={i} className="relative">
                <span
                  className={cn(
                    "absolute top-1.5 -left-[1.9rem] size-3 rounded-full border-2 border-background",
                    EVENT_DOT[e.event_type] ?? "bg-primary",
                  )}
                />
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {EVENT_LABEL[e.event_type] ?? e.event_type}
                      {e.step ? <span className="font-normal text-muted-foreground"> · {e.step}</span> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{format(new Date(e.created_at), "d MMM yyyy, HH:mm", { locale: fr })}</span>
                      {deltaMs !== null && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] tabular-nums">
                          +{formatDurationMs(deltaMs)}
                        </span>
                      )}
                    </div>
                  </div>
                  <StatusBadge tone={EVENT_TONE[e.event_type] ?? "neutral"}>
                    {EVENT_LABEL[e.event_type]?.split(" ")[0] ?? e.event_type}
                  </StatusBadge>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

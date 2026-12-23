import { useEffect, useMemo, useState } from "react";
import { format, formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Globe,
  Monitor,
  MousePointerClick,
  Pause,
  Play,
  Search,
  ShieldCheck,
  Smartphone,
  Tablet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { EmptyState } from "@/components/app/empty-state";
import { StatCard } from "@/components/app/stat-card";
import type { EventRow, LinkMeta } from "@/lib/analytics";
import type { RawClickRow, VisitEventRow } from "@/lib/analytics-data";
import { buildSessions, type SessionAction, type SessionType } from "@/lib/sessions";
import { deviceTypeLabel } from "@/lib/user-agent";
import { cn } from "@/lib/utils";

const TYPE_META: Record<SessionType, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  conversion: { label: "Conversion", variant: "default" },
  active: { label: "Engagée", variant: "secondary" },
  bounce: { label: "Rebond", variant: "outline" },
  cancelled: { label: "Annulation", variant: "destructive" },
};

const ACTION_DOT: Record<SessionAction["kind"], string> = {
  navigation: "bg-chart-1",
  click: "bg-indigo-500",
  signup: "bg-cyan-500",
  onboarding: "bg-muted-foreground",
  activation: "bg-emerald-500",
  subscription: "bg-emerald-600",
  cancellation: "bg-destructive",
  interaction: "bg-primary",
};

function DeviceIcon({ type, className }: { type: string; className?: string }) {
  if (type === "mobile") return <Smartphone className={className} />;
  if (type === "tablet") return <Tablet className={className} />;
  return <Monitor className={className} />;
}

function formatOffset(ms: number) {
  const sec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function SessionsPanel({
  links,
  rawClicks,
  visitEvents,
  events,
  loading,
}: {
  links: LinkMeta[];
  rawClicks: RawClickRow[];
  visitEvents: VisitEventRow[];
  events: EventRow[];
  loading: boolean;
}) {
  const [deviceFilter, setDeviceFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);

  const allSessions = useMemo(
    () => buildSessions(links, rawClicks, visitEvents, events),
    [links, rawClicks, visitEvents, events],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allSessions.filter((s) => {
      if (deviceFilter !== "all" && s.deviceType !== deviceFilter) return false;
      if (typeFilter !== "all" && s.sessionType !== typeFilter) return false;
      if (!q) return true;
      return (
        s.visitorLabel.toLowerCase().includes(q) ||
        s.source.toLowerCase().includes(q) ||
        s.locationLabel.toLowerCase().includes(q) ||
        s.actions.some((a) => (a.page ?? "").toLowerCase().includes(q) || (a.detail ?? "").toLowerCase().includes(q))
      );
    });
  }, [allSessions, deviceFilter, typeFilter, search]);

  const current = filtered.find((s) => s.id === selectedId) ?? filtered[0] ?? null;

  useEffect(() => {
    setStepIdx(0);
    setPlaying(false);
  }, [current?.id]);

  // Smooth step playback timer
  useEffect(() => {
    if (!playing || !current) return;
    if (stepIdx >= current.actions.length - 1) {
      setPlaying(false);
      return;
    }
    const intervalMs = Math.max(300, Math.round(1200 / speed));
    const timer = window.setTimeout(() => {
      setStepIdx((prev) => Math.min(current.actions.length - 1, prev + 1));
    }, intervalMs);
    return () => window.clearTimeout(timer);
  }, [playing, current, stepIdx, speed]);

  const totalConversions = filtered.filter((s) => s.sessionType === "conversion").length;
  const avgDuration = filtered.length
    ? Math.round(filtered.reduce((a, s) => a + s.durationMs, 0) / filtered.length)
    : 0;
  const activeStep = current?.actions[stepIdx] ?? null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Sessions" value={filtered.length} icon={Activity} loading={loading} />
        <StatCard label="Avec conversion" value={totalConversions} icon={MousePointerClick} loading={loading} />
        <StatCard label="Durée moyenne" value={formatOffset(avgDuration)} icon={Play} loading={loading} />
        <StatCard label="Confidentialité" value="Protégée" icon={ShieldCheck} loading={false} />
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Visiteur, page, source…"
              className="h-8 pl-8 text-xs"
            />
          </div>
          <Select value={deviceFilter} onValueChange={setDeviceFilter}>
            <SelectTrigger className="h-8 text-xs" aria-label="Appareil">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les appareils</SelectItem>
              <SelectItem value="desktop">Ordinateur</SelectItem>
              <SelectItem value="mobile">Smartphone</SelectItem>
              <SelectItem value="tablet">Tablette</SelectItem>
              <SelectItem value="unknown">Inconnu</SelectItem>
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="h-8 text-xs" aria-label="Type de session">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les types</SelectItem>
              <SelectItem value="conversion">Avec conversion</SelectItem>
              <SelectItem value="active">Engagée (2+ actions)</SelectItem>
              <SelectItem value="bounce">Rebond (1 action)</SelectItem>
              <SelectItem value="cancelled">Annulation</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Badge variant="outline" className="w-fit gap-1.5 text-[11px] font-normal text-muted-foreground">
          <ShieldCheck className="size-3.5 text-emerald-500" />
          Données sensibles masquées
        </Badge>
      </div>

      {loading ? (
        <Skeleton className="h-80 w-full rounded-xl" />
      ) : !filtered.length ? (
        <Card className="p-6">
          <EmptyState icon={Activity} title="Aucune session sur cette période" />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card className="min-w-0 overflow-hidden p-0">
            <div className="flex items-center justify-between border-b px-4 py-2.5 text-xs text-muted-foreground">
              <span>{filtered.length} session{filtered.length > 1 ? "s" : ""}</span>
              <span>Récentes</span>
            </div>
            <ul className="max-h-[420px] divide-y overflow-y-auto lg:max-h-[540px]">
              {filtered.slice(0, 100).map((s) => {
                const isSelected = current?.id === s.id;
                const tMeta = TYPE_META[s.sessionType];
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(s.id)}
                      className={cn(
                        "flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60",
                        isSelected && "bg-muted",
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <DeviceIcon type={s.deviceType} className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate font-mono text-xs font-medium">{s.visitorLabel}</span>
                          <Badge variant={tMeta.variant} className="h-4 px-1.5 text-[10px]">
                            {tMeta.label}
                          </Badge>
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {s.source} · {s.eventsCount} action{s.eventsCount > 1 ? "s" : ""} · {formatOffset(s.durationMs)}
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] text-muted-foreground whitespace-nowrap">
                        {formatDistanceToNow(new Date(s.startedAt), { locale: fr, addSuffix: true })}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {current && (
            <Card className="min-w-0 gap-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-mono text-sm font-semibold">{current.visitorLabel}</span>
                    <Badge variant={TYPE_META[current.sessionType].variant}>
                      {TYPE_META[current.sessionType].label}
                    </Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <DeviceIcon type={current.deviceType} className="size-3" />
                      {deviceTypeLabel(current.deviceType)} · {current.os} · {current.browser}
                    </span>
                    <span className="flex items-center gap-1">
                      <Globe className="size-3" />
                      {current.locationLabel}
                    </span>
                    <span>{format(new Date(current.startedAt), "d MMM yyyy, HH:mm", { locale: fr })}</span>
                  </div>
                </div>
              </div>

              {/* Playback Controls */}
              <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-8"
                      disabled={stepIdx === 0}
                      onClick={() => { setPlaying(false); setStepIdx((i) => Math.max(0, i - 1)); }}
                      aria-label="Étape précédente"
                    >
                      <ChevronLeft className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 gap-1.5 px-3 text-xs"
                      disabled={current.actions.length <= 1}
                      onClick={() => {
                        if (!playing && stepIdx >= current.actions.length - 1) setStepIdx(0);
                        setPlaying((p) => !p);
                      }}
                    >
                      {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                      {playing ? "Pause" : "Lire"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-8"
                      disabled={stepIdx >= current.actions.length - 1}
                      onClick={() => { setPlaying(false); setStepIdx((i) => Math.min(current.actions.length - 1, i + 1)); }}
                      aria-label="Étape suivante"
                    >
                      <ChevronRight className="size-4" />
                    </Button>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="tabular-nums text-muted-foreground">
                      {stepIdx + 1} / {current.actions.length}
                    </span>
                    <div className="flex rounded-md border bg-background p-0.5">
                      {[0.5, 1, 2, 4].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setSpeed(s)}
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors",
                            speed === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {s}×
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {current.actions.length > 1 && (
                  <Slider
                    value={[stepIdx]}
                    min={0}
                    max={current.actions.length - 1}
                    step={1}
                    onValueChange={(vals) => {
                      setPlaying(false);
                      setStepIdx(vals[0] ?? 0);
                    }}
                    aria-label="Progression de la session"
                  />
                )}

                {activeStep && (
                  <div className="rounded-md border bg-card p-3 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={cn("size-2 rounded-full", ACTION_DOT[activeStep.kind])} />
                        <span className="font-semibold text-sm">{activeStep.label}</span>
                      </div>
                      <span className="font-mono text-muted-foreground tabular-nums">
                        +{formatOffset(activeStep.offsetMs)} · {format(new Date(activeStep.timestamp), "HH:mm:ss")}
                      </span>
                    </div>
                    {activeStep.page && (
                      <div className="truncate font-mono text-foreground/90">{activeStep.page}</div>
                    )}
                    {activeStep.detail && (
                      <div className="text-muted-foreground">{activeStep.detail}</div>
                    )}
                    <div className="text-muted-foreground">Source : {activeStep.source}</div>
                    {Object.keys(activeStep.metadata).length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {Object.entries(activeStep.metadata).slice(0, 6).map(([k, v]) => (
                          <span key={k} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                            {k}: {v}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Chronological Step List */}
              <div className="max-h-[260px] space-y-1 overflow-y-auto pr-1">
                {current.actions.map((act, idx) => {
                  const isActive = idx === stepIdx;
                  const isDone = idx < stepIdx;
                  return (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => { setPlaying(false); setStepIdx(idx); }}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-xs transition-colors",
                        isActive ? "bg-primary/10 text-foreground" : "hover:bg-muted/50",
                        isDone && "opacity-75",
                      )}
                    >
                      <span className={cn("size-2 shrink-0 rounded-full", ACTION_DOT[act.kind])} />
                      <span className="w-12 shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                        +{formatOffset(act.offsetMs)}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {act.label}
                        {act.page ? <span className="ml-1.5 font-mono font-normal text-muted-foreground">{act.page}</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

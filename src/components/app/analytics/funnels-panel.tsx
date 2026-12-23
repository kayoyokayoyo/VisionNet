import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Filter, GitCompareArrows, Plus, Trash2, TrendingUp, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { FunnelChart } from "@/components/app/funnel-chart";
import { StatCard } from "@/components/app/stat-card";
import type { ClickRow, EventRow, LinkMeta } from "@/lib/analytics";
import { channelLabel } from "@/lib/channels";
import {
  buildDefaultFunnel,
  computeFunnel,
  discoverOnboardingSteps,
  FUNNEL_EVENT_OPTIONS,
  loadCustomFunnels,
  saveCustomFunnels,
  type CustomFunnel,
  type CustomFunnelStep,
  type FunnelStepEventType,
} from "@/lib/funnels";

function newStep(idx: number, eventType: FunnelStepEventType = "signup"): CustomFunnelStep {
  return {
    id: `step-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    label: FUNNEL_EVENT_OPTIONS.find((o) => o.value === eventType)?.label ?? "Étape",
    eventType,
  };
}

export function FunnelsPanel({
  saasId,
  links,
  clicks,
  events,
  loading,
}: {
  saasId: string;
  links: LinkMeta[];
  clicks: ClickRow[];
  events: EventRow[];
  loading: boolean;
}) {
  const [customFunnels, setCustomFunnels] = useState<CustomFunnel[]>([]);
  const [selectedId, setSelectedId] = useState("__default__");
  const [channelFilter, setChannelFilter] = useState("all");
  const [compareChannel, setCompareChannel] = useState<string>("none");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftSteps, setDraftSteps] = useState<CustomFunnelStep[]>([]);

  useEffect(() => {
    setCustomFunnels(loadCustomFunnels(saasId));
    setSelectedId("__default__");
    setChannelFilter("all");
    setCompareChannel("none");
  }, [saasId]);

  const defaultFunnel = useMemo(() => buildDefaultFunnel(events), [events]);
  const allFunnels = useMemo(() => [defaultFunnel, ...customFunnels], [defaultFunnel, customFunnels]);
  const activeFunnel = allFunnels.find((f) => f.id === selectedId) ?? defaultFunnel;

  const discoveredSteps = useMemo(() => discoverOnboardingSteps(events), [events]);
  const availableChannels = useMemo(() => {
    const set = new Set<string>();
    for (const l of links) {
      if (l.channel && l.channel !== "unknown" && l.channel !== "invalid") set.add(l.channel);
    }
    return [...set].sort();
  }, [links]);

  const primary = useMemo(
    () => computeFunnel(activeFunnel, links, clicks, events, channelFilter),
    [activeFunnel, links, clicks, events, channelFilter],
  );

  const comparison = useMemo(
    () =>
      compareChannel !== "none"
        ? computeFunnel(activeFunnel, links, clicks, events, compareChannel)
        : null,
    [activeFunnel, links, clicks, events, compareChannel],
  );

  const chartSteps = useMemo(
    () =>
      primary.steps.map((s, idx) =>
        comparison ? { ...s, compareValue: comparison.steps[idx]?.value ?? 0 } : s,
      ),
    [primary, comparison],
  );

  const openCreate = () => {
    setEditingId(null);
    setDraftName("");
    setDraftSteps([
      { ...newStep(0, "visit"), label: "Visites" },
      { ...newStep(1, "signup"), label: "Inscriptions" },
      { ...newStep(2, "subscription_activated"), label: "Abonnement payant" },
    ]);
    setDialogOpen(true);
  };

  const openEdit = (f: CustomFunnel) => {
    setEditingId(f.id);
    setDraftName(f.name);
    setDraftSteps(f.steps.map((s) => ({ ...s })));
    setDialogOpen(true);
  };

  const saveDraft = () => {
    const name = draftName.trim();
    const validSteps = draftSteps.filter((s) => s.label.trim().length > 0);
    if (!name || validSteps.length < 2) return;
    const nextFunnel: CustomFunnel = {
      id: editingId ?? `fn-${Date.now()}`,
      name,
      steps: validSteps.map((s) => {
        const cleanedStep = s.eventType === "onboarding_step" ? s.stepName?.trim() : undefined;
        return {
          id: s.id,
          label: s.label.trim(),
          eventType: s.eventType,
          ...(cleanedStep ? { stepName: cleanedStep } : {}),
        };
      }),
    };
    const nextList = editingId
      ? customFunnels.map((f) => (f.id === editingId ? nextFunnel : f))
      : [...customFunnels, nextFunnel];
    setCustomFunnels(nextList);
    saveCustomFunnels(saasId, nextList);
    setSelectedId(nextFunnel.id);
    setDialogOpen(false);
  };

  const deleteFunnel = (id: string) => {
    const nextList = customFunnels.filter((f) => f.id !== id);
    setCustomFunnels(nextList);
    saveCustomFunnels(saasId, nextList);
    if (selectedId === id) setSelectedId("__default__");
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draftSteps.length) return;
    const copy = [...draftSteps];
    const tmp = copy[index]!;
    copy[index] = copy[target]!;
    copy[target] = tmp;
    setDraftSteps(copy);
  };

  const primaryLabel = channelFilter === "all" ? "Tous les canaux" : channelLabel(channelFilter);
  const compareLabel =
    compareChannel === "none"
      ? undefined
      : compareChannel === "all"
        ? "Tous les canaux"
        : channelLabel(compareChannel);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={activeFunnel.id} onValueChange={setSelectedId}>
            <SelectTrigger className="h-8 w-[200px] text-xs" aria-label="Tunnel">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {allFunnels.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={channelFilter} onValueChange={setChannelFilter}>
            <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Filtrer par canal">
              <Filter className="mr-1.5 size-3.5 text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les canaux</SelectItem>
              {availableChannels.map((ch) => (
                <SelectItem key={ch} value={ch}>
                  {channelLabel(ch)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={compareChannel} onValueChange={setCompareChannel}>
            <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Comparer">
              <GitCompareArrows className="mr-1.5 size-3.5 text-muted-foreground" />
              <SelectValue placeholder="Comparer à…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sans comparaison</SelectItem>
              {channelFilter !== "all" && <SelectItem value="all">Tous les canaux</SelectItem>}
              {availableChannels
                .filter((ch) => ch !== channelFilter)
                .map((ch) => (
                  <SelectItem key={ch} value={ch}>
                    vs {channelLabel(ch)}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2">
          {!activeFunnel.isDefault && (
            <>
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => openEdit(activeFunnel)}>
                Modifier
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-destructive hover:text-destructive"
                onClick={() => deleteFunnel(activeFunnel.id)}
                aria-label="Supprimer ce tunnel"
              >
                <Trash2 className="size-3.5" />
              </Button>
            </>
          )}
          <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={openCreate}>
            <Plus className="size-3.5" />
            Nouveau tunnel
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Entrés" value={primary.entered.toLocaleString("fr-FR")} icon={Users} loading={loading} />
        <StatCard label="Convertis" value={primary.converted.toLocaleString("fr-FR")} icon={TrendingUp} loading={loading} />
        <StatCard label="Conversion globale" value={`${primary.overallConversion}%`} icon={TrendingUp} loading={loading} />
        <StatCard
          label="Plus fort abandon"
          value={primary.biggestDropOff ? `−${primary.biggestDropOff.dropOffRate ?? 0}%` : "0%"}
          icon={AlertTriangle}
          loading={loading}
        />
      </div>

      <Card className="gap-0 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">{activeFunnel.name}</h2>
          {primary.biggestDropOff && (
            <Badge variant="destructive" className="gap-1 text-xs font-normal">
              <AlertTriangle className="size-3" />
              {primary.biggestDropOff.label} : {primary.biggestDropOff.dropOffCount} perdus ({primary.biggestDropOff.dropOffRate}%)
            </Badge>
          )}
        </div>

        {loading ? (
          <Skeleton className="h-56 w-full" />
        ) : primary.entered === 0 && !comparison?.entered ? (
          <EmptyState icon={Users} title="Aucune donnée sur cette période" />
        ) : (
          <FunnelChart
            steps={chartSteps}
            primaryLabel={primaryLabel}
            {...(compareLabel ? { compareLabel } : {})}
          />
        )}
      </Card>

      {!loading && primary.steps.length > 0 && (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/30 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Étape</th>
                  <th className="px-4 py-2.5 text-right font-medium">{primaryLabel}</th>
                  <th className="px-4 py-2.5 text-right font-medium">Progression</th>
                  <th className="px-4 py-2.5 text-right font-medium">Abandon</th>
                  <th className="px-4 py-2.5 text-right font-medium">% global</th>
                  {comparison && (
                    <th className="px-4 py-2.5 text-right font-medium">{compareLabel}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y tabular-nums">
                {primary.steps.map((s, idx) => {
                  const cmp = comparison?.steps[idx];
                  return (
                    <tr key={s.id} className={s.isBiggestDropOff ? "bg-destructive/5" : undefined}>
                      <td className="px-4 py-2.5 font-medium">
                        <span className="mr-2 text-xs text-muted-foreground">{idx + 1}.</span>
                        {s.label}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold">{s.value.toLocaleString("fr-FR")}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-600 dark:text-emerald-400">
                        {s.progressRate === null ? "—" : `${s.progressRate.toFixed(1)}%`}
                      </td>
                      <td className="px-4 py-2.5 text-right text-destructive">
                        {s.dropOffRate === null || s.dropOffCount === 0
                          ? "—"
                          : `−${s.dropOffCount} (${s.dropOffRate.toFixed(1)}%)`}
                      </td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground">{s.overallRate.toFixed(1)}%</td>
                      {comparison && cmp && (
                        <td className="px-4 py-2.5 text-right text-muted-foreground">
                          <span className="font-medium text-foreground">{cmp.value.toLocaleString("fr-FR")}</span>{" "}
                          <span className="text-xs">({cmp.overallRate.toFixed(1)}%)</span>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingId ? "Modifier le tunnel" : "Créer un tunnel personnalisé"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="funnel-name">Nom du tunnel</Label>
              <Input
                id="funnel-name"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Ex : Acquisition → Abonnement"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Étapes ({draftSteps.length})</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 text-xs"
                  onClick={() => setDraftSteps((prev) => [...prev, newStep(prev.length, "onboarding_step")])}
                >
                  <Plus className="size-3" />
                  Ajouter
                </Button>
              </div>
              <div className="space-y-2">
                {draftSteps.map((step, idx) => (
                  <div key={step.id} className="grid gap-2 rounded-lg border p-2.5">
                    <div className="flex items-center gap-2">
                      <span className="grid size-5 shrink-0 place-items-center rounded bg-muted text-[11px] font-semibold tabular-nums">
                        {idx + 1}
                      </span>
                      <Input
                        value={step.label}
                        onChange={(e) =>
                          setDraftSteps((prev) =>
                            prev.map((s) => (s.id === step.id ? { ...s, label: e.target.value } : s)),
                          )
                        }
                        placeholder="Nom de l'étape"
                        className="h-8 text-xs"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7 shrink-0"
                        disabled={idx === 0}
                        onClick={() => moveStep(idx, -1)}
                        aria-label="Monter"
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7 shrink-0"
                        disabled={idx === draftSteps.length - 1}
                        onClick={() => moveStep(idx, 1)}
                        aria-label="Descendre"
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7 shrink-0 text-destructive"
                        disabled={draftSteps.length <= 2}
                        onClick={() => setDraftSteps((prev) => prev.filter((s) => s.id !== step.id))}
                        aria-label="Retirer"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Select
                        value={step.eventType}
                        onValueChange={(v) =>
                          setDraftSteps((prev) =>
                            prev.map((s) =>
                              s.id === step.id ? { ...s, eventType: v as FunnelStepEventType } : s,
                            ),
                          )
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {FUNNEL_EVENT_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {step.eventType === "onboarding_step" && (
                        <Input
                          value={step.stepName ?? ""}
                          onChange={(e) =>
                            setDraftSteps((prev) =>
                              prev.map((s) => (s.id === step.id ? { ...s, stepName: e.target.value } : s)),
                            )
                          }
                          list={`ob-steps-${step.id}`}
                          placeholder="Nom exact (optionnel)"
                          className="h-8 text-xs"
                        />
                      )}
                      {step.eventType === "onboarding_step" && discoveredSteps.length > 0 && (
                        <datalist id={`ob-steps-${step.id}`}>
                          {discoveredSteps.map((name) => (
                            <option key={name} value={name} />
                          ))}
                        </datalist>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDialogOpen(false)}>
              Annuler
            </Button>
            <Button
              size="sm"
              disabled={!draftName.trim() || draftSteps.filter((s) => s.label.trim()).length < 2}
              onClick={saveDraft}
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

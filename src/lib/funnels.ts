import type { ClickRow, EventRow, LinkMeta } from "./analytics";

export type FunnelStepEventType =
  | "visit"
  | "signup"
  | "onboarding_step"
  | "activation"
  | "subscription_activated";

export type CustomFunnelStep = {
  id: string;
  label: string;
  eventType: FunnelStepEventType;
  /** Optional onboarding step name when eventType === "onboarding_step" */
  stepName?: string;
};

export type CustomFunnel = {
  id: string;
  name: string;
  steps: CustomFunnelStep[];
  isDefault?: boolean;
};

export type ComputedFunnelStep = {
  id: string;
  label: string;
  value: number;
  progressRate: number | null; // % from previous step
  overallRate: number; // % from step 0
  dropOffCount: number;
  dropOffRate: number | null; // % lost from previous step
  isBiggestDropOff: boolean;
};

export type ComputedFunnel = {
  steps: ComputedFunnelStep[];
  entered: number;
  converted: number;
  overallConversion: number;
  biggestDropOff: ComputedFunnelStep | null;
};

const STORAGE_PREFIX = "vn_custom_funnels_";

export const FUNNEL_EVENT_OPTIONS: { value: FunnelStepEventType; label: string }[] = [
  { value: "visit", label: "Visite" },
  { value: "signup", label: "Inscription" },
  { value: "onboarding_step", label: "Étape d'onboarding" },
  { value: "activation", label: "Activation" },
  { value: "subscription_activated", label: "Abonnement payant" },
];

export function discoverOnboardingSteps(events: EventRow[]): string[] {
  const counts = new Map<string, number>();
  for (const e of events) {
    if (e.event_type === "onboarding_step" && e.step) {
      counts.set(e.step, (counts.get(e.step) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

export function buildDefaultFunnel(events: EventRow[]): CustomFunnel {
  const steps: CustomFunnelStep[] = [
    { id: "def-visit", label: "Visites", eventType: "visit" },
    { id: "def-signup", label: "Inscriptions", eventType: "signup" },
  ];
  const onboarding = discoverOnboardingSteps(events).slice(0, 4);
  for (const s of onboarding) {
    steps.push({ id: `def-ob-${s}`, label: s, eventType: "onboarding_step", stepName: s });
  }
  if (events.some((e) => e.event_type === "activation")) {
    steps.push({ id: "def-act", label: "Activation", eventType: "activation" });
  }
  steps.push({ id: "def-sub", label: "Abonnement payant", eventType: "subscription_activated" });
  return {
    id: "__default__",
    name: "Tunnel complet",
    steps,
    isDefault: true,
  };
}

export function loadCustomFunnels(saasId: string): CustomFunnel[] {
  if (typeof window === "undefined" || !saasId) return [];
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${saasId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (f): f is CustomFunnel =>
        !!f && typeof f.id === "string" && typeof f.name === "string" && Array.isArray(f.steps) && f.steps.length >= 2,
    );
  } catch {
    return [];
  }
}

export function saveCustomFunnels(saasId: string, funnels: CustomFunnel[]): void {
  if (typeof window === "undefined" || !saasId) return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${saasId}`, JSON.stringify(funnels));
  } catch {
    // ignore storage quota errors
  }
}

function buildLinkLookup(links: LinkMeta[]) {
  const byId = new Map(links.map((l) => [l.id, l]));
  const byCode = new Map<string, LinkMeta>();
  for (const l of links) {
    if (l.code && !l.system_kind && l.channel !== "unknown" && l.channel !== "invalid") {
      byCode.set(`${l.saas_id}:${l.code}`, l);
    }
  }
  return {
    resolveClickChannel: (c: ClickRow): string =>
      (c.link_id ? byId.get(c.link_id)?.channel : undefined) ?? "unknown",
    resolveEventChannel: (e: EventRow): string => {
      if (e.ref_code) {
        const hit = byCode.get(`${e.saas_id}:${e.ref_code}`);
        if (hit) return hit.channel;
      }
      return (e.link_id ? byId.get(e.link_id)?.channel : undefined) ?? "unknown";
    },
  };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

export function computeFunnel(
  definition: CustomFunnel,
  links: LinkMeta[],
  clicks: ClickRow[],
  events: EventRow[],
  channelFilter = "all",
): ComputedFunnel {
  const lookup = buildLinkLookup(links);
  const scopedClicks =
    channelFilter === "all" ? clicks : clicks.filter((c) => lookup.resolveClickChannel(c) === channelFilter);
  const scopedEvents =
    channelFilter === "all" ? events : events.filter((e) => lookup.resolveEventChannel(e) === channelFilter);

  const rawValues = definition.steps.map((step) => {
    if (step.eventType === "visit") return scopedClicks.length;
    const users = new Set<string>();
    for (const e of scopedEvents) {
      if (e.event_type !== step.eventType) continue;
      if (step.eventType === "onboarding_step" && step.stepName && e.step !== step.stepName) continue;
      users.add(e.external_user_id);
    }
    return users.size;
  });

  const entered = rawValues[0] ?? 0;
  let maxDropCount = 0;
  let maxDropIdx = -1;

  const intermediate = definition.steps.map((step, i) => {
    const value = rawValues[i] ?? 0;
    const prev = i > 0 ? rawValues[i - 1] ?? 0 : 0;
    const progressRate = i > 0 && prev > 0 ? Math.min(100, round1((value / prev) * 100)) : null;
    const overallRate = entered > 0 ? Math.min(100, round1((value / entered) * 100)) : 0;
    const dropOffCount = i > 0 ? Math.max(0, prev - value) : 0;
    const dropOffRate = i > 0 && prev > 0 ? Math.max(0, Math.min(100, round1(((prev - value) / prev) * 100))) : null;
    if (i > 0 && dropOffCount > maxDropCount) {
      maxDropCount = dropOffCount;
      maxDropIdx = i;
    }
    return {
      id: step.id,
      label: step.label,
      value,
      progressRate,
      overallRate,
      dropOffCount,
      dropOffRate,
      isBiggestDropOff: false,
    };
  });

  if (maxDropIdx > 0 && maxDropCount > 0) {
    intermediate[maxDropIdx]!.isBiggestDropOff = true;
  }

  const converted = rawValues.length ? rawValues[rawValues.length - 1]! : 0;
  const overallConversion = entered > 0 ? Math.min(100, round1((converted / entered) * 100)) : 0;
  const biggestDropOff = maxDropIdx > 0 && maxDropCount > 0 ? intermediate[maxDropIdx]! : null;

  return {
    steps: intermediate,
    entered,
    converted,
    overallConversion,
    biggestDropOff,
  };
}

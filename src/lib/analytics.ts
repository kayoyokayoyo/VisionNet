// Pure analytics helpers shared by /dashboard and /analytique.
/** A visit: legacy /r/ click or tracker "visit" event (from the visits_unified view). */
export type ClickRow = { link_id: string | null; saas_id?: string | null; created_at: string | null };
export type EventRow = {
  saas_id: string; link_id: string | null; ref_code?: string | null; event_type: string;
  external_user_id: string; visitor_id?: string | null; step: string; created_at: string;
  metadata?: unknown;
};
export type LinkMeta = {
  id: string; saas_id: string; code?: string | null;
  channel: string; name: string; system_kind?: string | null;
};

function isSystemLink(l: LinkMeta | undefined) {
  return !l || !!l.system_kind || l.channel === "unknown" || l.channel === "invalid";
}

function buildLinkLookup(links: LinkMeta[]) {
  const byId = new Map(links.map((l) => [l.id, l]));
  const byCode = new Map<string, LinkMeta>();
  for (const l of links) {
    if (l.code && !isSystemLink(l)) byCode.set(`${l.saas_id}:${l.code}`, l);
  }
  return {
    byId,
    resolveEvent: (e: EventRow): LinkMeta | undefined => {
      if (e.ref_code) {
        const byRef = byCode.get(`${e.saas_id}:${e.ref_code}`);
        if (byRef) return byRef;
      }
      return e.link_id ? byId.get(e.link_id) : undefined;
    },
  };
}

const uniq = (rows: EventRow[], type: string) =>
  new Set(rows.filter((e) => e.event_type === type).map((e) => `${e.saas_id}:${e.external_user_id}`)).size;

/** Activation = user who completed at least one onboarding step. Subscription = subscription_activated. */
export function kpis(clicks: ClickRow[], events: EventRow[]) {
  const c = clicks.length;
  const signups = uniq(events, "signup");
  const activations = new Set(events.filter((e) => e.event_type === "onboarding_step" || e.event_type === "activation").map((e) => `${e.saas_id}:${e.external_user_id}`)).size;
  const subscriptions = uniq(events, "subscription_activated");
  return { clicks: c, signups, activations, subscriptions, conversion: c > 0 ? Math.min(100, Math.round((subscriptions / c) * 1000) / 10) : 0 };
}

export function dailySeries(from: Date, to: Date, clicks: ClickRow[], events: EventRow[]) {
  const days: { date: string; clics: number; inscriptions: number; abonnements: number }[] = [];
  const idx = new Map<string, number>();
  const d = new Date(from); d.setHours(0, 0, 0, 0);
  const end = new Date(to); end.setHours(0, 0, 0, 0);
  while (d <= end) { const k = dayKey(d); idx.set(k, days.length); days.push({ date: k, clics: 0, inscriptions: 0, abonnements: 0 }); d.setDate(d.getDate() + 1); }
  for (const c of clicks) { if (!c.created_at) continue; const i = idx.get(dayKey(new Date(c.created_at))); if (i !== undefined) days[i]!.clics++; }
  for (const e of events) {
    const i = idx.get(dayKey(new Date(e.created_at))); if (i === undefined) continue;
    if (e.event_type === "signup") days[i]!.inscriptions++;
    if (e.event_type === "subscription_activated") days[i]!.abonnements++;
  }
  return days;
}
function dayKey(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }

export function channelStats(links: LinkMeta[], clicks: ClickRow[], events: EventRow[]) {
  const lookup = buildLinkLookup(links);
  const out = new Map<string, { channel: string; clicks: number; signups: number; subscriptions: number; share: number }>();
  const get = (c: string) => { let r = out.get(c); if (!r) { r = { channel: c, clicks: 0, signups: 0, subscriptions: 0, share: 0 }; out.set(c, r); } return r; };
  for (const c of clicks) get(c.link_id ? lookup.byId.get(c.link_id)?.channel ?? "unknown" : "unknown").clicks++;
  for (const e of events) {
    const c = lookup.resolveEvent(e)?.channel ?? "unknown";
    if (e.event_type === "signup") get(c).signups++;
    if (e.event_type === "subscription_activated") get(c).subscriptions++;
  }
  const rows = [...out.values()];
  const totV = rows.reduce((n, r) => n + r.clicks, 0);
  const totS = rows.reduce((n, r) => n + r.signups, 0);
  for (const r of rows) r.share = totV > 0 ? Math.round((r.clicks / totV) * 1000) / 10 : totS > 0 ? Math.round((r.signups / totS) * 1000) / 10 : 0;
  return rows.sort((a, b) => b.clicks - a.clicks || b.signups - a.signups);
}

export function funnel(saasId: string, links: LinkMeta[], clicks: ClickRow[], events: EventRow[]) {
  const linkIds = new Set(links.filter((l) => l.saas_id === saasId).map((l) => l.id));
  const ofSaas = (c: ClickRow) => (c.saas_id ? c.saas_id === saasId : !!c.link_id && linkIds.has(c.link_id));
  const ev = events.filter((e) => e.saas_id === saasId);
  const users = (pred: (e: EventRow) => boolean) => new Set(ev.filter(pred).map((e) => e.external_user_id)).size;
  const stepCounts = new Map<string, number>();
  for (const e of ev) if (e.event_type === "onboarding_step" && e.step) stepCounts.set(e.step, (stepCounts.get(e.step) ?? 0) + 1);
  const steps = [...stepCounts.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  return [
    { label: "Visites", value: clicks.filter(ofSaas).length },
    { label: "Inscriptions", value: users((e) => e.event_type === "signup") },
    ...steps.map((s) => ({ label: s, value: users((e) => e.event_type === "onboarding_step" && e.step === s) })),
    ...(ev.some((e) => e.event_type === "activation") ? [{ label: "Activation", value: users((e) => e.event_type === "activation") }] : []),
    { label: "Abonnement payant", value: users((e) => e.event_type === "subscription_activated") },
  ];
}

/** A user is considered blocked only if they signed up, never activated (free plan) and never subscribed. */
export function isUserBlocked(events: EventRow[]) {
  return (
    events.some((e) => e.event_type === "signup") &&
    !events.some((e) => e.event_type === "activation") &&
    !events.some((e) => e.event_type === "subscription_activated")
  );
}

/** Breakdown of last-reached steps among signed-up users who stopped before activation or subscription. */
export function blockingBreakdown(saasId: string, events: EventRow[]) {
  const byUser = new Map<string, EventRow[]>();
  for (const e of events) {
    if (e.saas_id !== saasId) continue;
    const a = byUser.get(e.external_user_id) ?? [];
    a.push(e);
    byUser.set(e.external_user_id, a);
  }
  const counts = new Map<string, number>();
  let totalBlocked = 0;
  for (const evs of byUser.values()) {
    if (!isUserBlocked(evs)) continue;
    totalBlocked++;
    const steps = evs
      .filter((e) => e.event_type === "onboarding_step" && e.step)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const last = steps.length ? steps[steps.length - 1]!.step : "Inscription";
    counts.set(last, (counts.get(last) ?? 0) + 1);
  }
  const steps = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([step, users]) => ({
      step,
      users,
      pct: totalBlocked > 0 ? Math.min(100, Math.round((users / totalBlocked) * 100)) : 0,
    }));
  return { totalBlocked, steps };
}

/** Most frequent last-reached step among signed-up users who never subscribed. */
export function blockingStep(saasId: string, events: EventRow[]) {
  const first = blockingBreakdown(saasId, events).steps[0];
  return first ? { step: first.step, users: first.users } : null;
}

export type FlowNode = { name: string; col: number; kind?: "source" | "visit" | "signup" | "active" | "paid" | "cancelled" | "dropoff" };
export type FlowLink = { source: number; target: number; value: number };
export type FlowSourceSummary = {
  nodeIdx: number;
  name: string;
  visits: number;
  signups: number;
  activated: number;
  paid: number;
  cancelled: number;
};
export type FlowData = {
  nodes: FlowNode[];
  links: FlowLink[];
  totalVisits: number;
  totalUsers: number;
  sources?: FlowSourceSummary[];
};

/** Multi-stage journey cartography: Source (channel or link) → Acquisition → Activation → Conversion. */
export function sankey(
  links: LinkMeta[],
  clicks: ClickRow[],
  events: EventRow[],
  channelLabel: (c: string) => string,
  saasId: string,
  groupBy: "channel" | "link" = "channel",
): FlowData {
  const saasLinks = links.filter((l) => l.saas_id === saasId);
  const lookup = buildLinkLookup(saasLinks);
  const saasClicks = clicks.filter((c) => (c.saas_id ? c.saas_id === saasId : !!c.link_id && lookup.byId.has(c.link_id)));
  const saasEvents = events.filter((e) => e.saas_id === saasId);

  const sourceFromLink = (l: LinkMeta | undefined) => {
    if (groupBy === "link") {
      if (isSystemLink(l)) return { key: "sys", name: "Lien système" };
      return { key: `l:${l!.id}`, name: l!.name };
    }
    const ch = l?.channel ?? "unknown";
    return { key: `c:${ch}`, name: channelLabel(ch) };
  };

  // Count visits per source
  const visitsBySrc = new Map<string, { name: string; count: number }>();
  for (const c of saasClicks) {
    const s = sourceFromLink(c.link_id ? lookup.byId.get(c.link_id) : undefined);
    const cur = visitsBySrc.get(s.key) ?? { name: s.name, count: 0 };
    cur.count++;
    visitsBySrc.set(s.key, cur);
  }

  // Group events per user for this SaaS, keeping earliest non-system source
  type UserFlow = { srcKey: string; srcName: string; stage: JourneyStage; cancelled: boolean };
  const users = new Map<string, UserFlow>();
  for (const e of [...saasEvents].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const s = sourceFromLink(lookup.resolveEvent(e));
    let u = users.get(e.external_user_id);
    if (!u) {
      u = { srcKey: s.key, srcName: s.name, stage: 0, cancelled: false };
      users.set(e.external_user_id, u);
    }
    if (u.srcKey === "c:unknown" || u.srcKey === "c:invalid" || u.srcKey === "sys" || u.srcName === "Lien système") {
      if (s.name !== "Lien système") {
        u.srcKey = s.key;
        u.srcName = s.name;
      }
    }
    const st: JourneyStage =
      e.event_type === "subscription_activated" ? 3 : e.event_type === "onboarding_step" || e.event_type === "activation" ? 2 : e.event_type === "signup" ? 1 : 0;
    if (st > u.stage) u.stage = st;
  }
  for (const [uid, u] of users) {
    const evs = saasEvents.filter((e) => e.external_user_id === uid);
    const lastSub = evs.filter((e) => e.event_type === "subscription_activated").at(-1)?.created_at ?? "";
    const lastCancel = evs.filter((e) => e.event_type === "subscription_cancelled").at(-1)?.created_at ?? "";
    u.cancelled = !!lastCancel && lastCancel >= lastSub;
  }

  const nodes: FlowNode[] = [];
  const ni = new Map<string, number>();
  const node = (key: string, name: string, col: number, kind: FlowNode["kind"]) => {
    let i = ni.get(key);
    if (i === undefined) {
      i = nodes.length;
      ni.set(key, i);
      nodes.push(kind ? { name, col, kind } : { name, col });
    }
    return i;
  };
  const lk = new Map<string, number>();
  const add = (s: number, t: number, v = 1) => {
    if (v <= 0) return;
    lk.set(`${s}>${t}`, (lk.get(`${s}>${t}`) ?? 0) + v);
  };

  // Aggregate users per source
  const usersBySrc = new Map<string, UserFlow[]>();
  for (const u of users.values()) {
    if (u.stage === 0) continue;
    const arr = usersBySrc.get(u.srcKey) ?? [];
    arr.push(u);
    usersBySrc.set(u.srcKey, arr);
  }

  const allSrcKeys = new Set([...visitsBySrc.keys(), ...usersBySrc.keys()]);
  let trackedUsers = 0;
  const sources: FlowSourceSummary[] = [];

  for (const srcKey of allSrcKeys) {
    const vInfo = visitsBySrc.get(srcKey);
    const uList = usersBySrc.get(srcKey) ?? [];
    const srcName = uList[0]?.srcName ?? vInfo?.name ?? "Lien système";
    const sIdx = node(`src:${srcKey}`, srcName, 0, "source");

    const visits = vInfo?.count ?? 0;
    const engaged = uList.length;
    trackedUsers += engaged;
    const activated = uList.filter((u) => u.stage >= 2);
    const paidActive = activated.filter((u) => u.stage === 3 && !u.cancelled).length;
    const paidCancelled = activated.filter((u) => u.stage === 3 && u.cancelled).length;
    sources.push({
      nodeIdx: sIdx,
      name: srcName,
      visits: Math.max(visits, engaged),
      signups: engaged,
      activated: activated.length,
      paid: paidActive,
      cancelled: paidCancelled,
    });
    const visitOnly = Math.max(0, visits - engaged);
    if (visitOnly > 0) {
      const voIdx = node("acq:visit_only", "Visite sans inscription", 1, "dropoff");
      add(sIdx, voIdx, visitOnly);
    }

    if (engaged > 0) {
      const acqIdx = node("acq:signup", "Compte créé", 1, "signup");
      add(sIdx, acqIdx, engaged);

      const stoppedAtSignup = uList.filter((u) => u.stage === 1).length;
      if (stoppedAtSignup > 0) {
        const stopIdx = node("act:stopped", "Arrêt après inscription", 2, "dropoff");
        add(acqIdx, stopIdx, stoppedAtSignup);
      }
      if (activated.length > 0) {
        const actIdx = node("act:active", "Onboarding / Activé", 2, "active");
        add(acqIdx, actIdx, activated.length);

        const notPaid = activated.filter((u) => u.stage === 2).length;
        if (notPaid > 0) {
          const npIdx = node("conv:free", "Non abonné", 3, "dropoff");
          add(actIdx, npIdx, notPaid);
        }
        if (paidActive > 0) {
          const pIdx = node("conv:paid", "Abonné actif", 3, "paid");
          add(actIdx, pIdx, paidActive);
        }
        if (paidCancelled > 0) {
          const cIdx = node("conv:cancelled", "Abonnement annulé", 3, "cancelled");
          add(actIdx, cIdx, paidCancelled);
        }
      }
    }
  }

  const linksOut: FlowLink[] = [...lk.entries()].map(([k, value]) => {
    const [s = 0, t = 0] = k.split(">").map(Number);
    return { source: s, target: t, value };
  });

  return { nodes, links: linksOut, totalVisits: saasClicks.length, totalUsers: trackedUsers, sources };
}

export type JourneyStage = 0 | 1 | 2 | 3;
export type Journey = {
  userId: string; userName?: string | null; userEmail?: string | null;
  saasId: string; channel: string | null; stage: JourneyStage; cancelled: boolean;
  firstAt: string; lastAt: string; events: EventRow[];
};

function readMetaStr(meta: unknown, keys: string[]): string | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const obj = meta as Record<string, unknown>;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

export function eventUserName(meta: unknown): string | null {
  return readMetaStr(meta, ["name", "full_name", "user_name", "username", "display_name"]);
}

/** One journey per (SaaS, external user): events sorted, furthest stage reached (1 signup, 2 onboarding, 3 subscribed). */
export function userJourneys(links: LinkMeta[], events: EventRow[]): Journey[] {
  const lookup = buildLinkLookup(links);
  const map = new Map<string, Journey>();
  for (const e of [...events].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const k = `${e.saas_id}:${e.external_user_id}`;
    let j = map.get(k);
    if (!j) { j = { userId: e.external_user_id, userName: null, userEmail: null, saasId: e.saas_id, channel: null, stage: 0, cancelled: false, firstAt: e.created_at, lastAt: e.created_at, events: [] }; map.set(k, j); }
    j.events.push(e);
    const metaName = eventUserName(e.metadata);
    if (metaName) j.userName = metaName;
    const metaEmail = readMetaStr(e.metadata, ["email", "user_email"]);
    if (metaEmail) j.userEmail = metaEmail;
    const channel = lookup.resolveEvent(e)?.channel ?? "unknown";
    if (!j.channel || j.channel === "unknown" || j.channel === "invalid") j.channel = channel;
    const st: JourneyStage = e.event_type === "subscription_activated" ? 3 : e.event_type === "onboarding_step" || e.event_type === "activation" ? 2 : e.event_type === "signup" ? 1 : 0;
    if (st > j.stage) j.stage = st;
    if (e.created_at < j.firstAt) j.firstAt = e.created_at;
    if (e.created_at > j.lastAt) j.lastAt = e.created_at;
  }
  for (const j of map.values()) {
    j.events.sort((a, b) => a.created_at.localeCompare(b.created_at));
    const lastSub = j.events.filter((e) => e.event_type === "subscription_activated").at(-1)?.created_at ?? "";
    const lastCancel = j.events.filter((e) => e.event_type === "subscription_cancelled").at(-1)?.created_at ?? "";
    j.cancelled = !!lastCancel && lastCancel >= lastSub;
  }
  return [...map.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

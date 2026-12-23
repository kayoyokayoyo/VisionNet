import {
  blockingBreakdown,
  channelStats,
  dailySeries,
  type ClickRow,
  type EventRow,
  type LinkMeta,
} from "./analytics";
import type { RawClickRow, VisitEventRow } from "./analytics-data";
import { channelLabel } from "./channels";
import { countryNameFr } from "./geo-codes";
import { deviceTypeLabel, extractPath, extractSourceHost, parseUserAgent, type DeviceType } from "./user-agent";

function metaRecord(meta: unknown): Record<string, unknown> {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return {};
  return meta as Record<string, unknown>;
}

function readMetaStr(meta: unknown, key: string): string | null {
  const v = metaRecord(meta)[key];
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function buildLinkMap(links: LinkMeta[]) {
  const byId = new Map(links.map((l) => [l.id, l]));
  const byCode = new Map<string, LinkMeta>();
  for (const l of links) {
    if (l.code && !l.system_kind && l.channel !== "unknown" && l.channel !== "invalid") {
      byCode.set(`${l.saas_id}:${l.code}`, l);
    }
  }
  return {
    byId,
    resolveEvent: (e: EventRow): LinkMeta | undefined => {
      if (e.ref_code) {
        const hit = byCode.get(`${e.saas_id}:${e.ref_code}`);
        if (hit) return hit;
      }
      return e.link_id ? byId.get(e.link_id) : undefined;
    },
  };
}

// ============================================================================
// 1. REALTIME ANALYTICS
// ============================================================================
export type LiveInteraction = {
  id: string;
  eventType: string;
  label: string;
  page: string | null;
  source: string;
  visitorId: string | null;
  createdAt: string;
};

export type RealtimeSummary = {
  active5m: number;
  active30m: number;
  interactions30m: number;
  visits30m: number;
  pages: { path: string; views: number; visitors: number }[];
  sources: { source: string; count: number; share: number }[];
  locations: { label: string; countryCode: string | null; count: number; share: number }[];
  devices: { key: string; label: string; count: number; share: number }[];
  minuteSeries: { minute: string; visits: number; events: number }[];
  feed: LiveInteraction[];
};

const EVENT_LABELS: Record<string, string> = {
  visit: "Visite",
  click: "Clic lien",
  signup: "Inscription",
  onboarding_step: "Onboarding",
  activation: "Activation",
  subscription_activated: "Abonnement",
  subscription_cancelled: "Annulation",
};

export function computeRealtime(
  links: LinkMeta[],
  rawClicks: RawClickRow[],
  visitEvents: VisitEventRow[],
  events: EventRow[],
  nowMs = Date.now(),
): RealtimeSummary {
  const lookup = buildLinkMap(links);
  const cutoff30 = nowMs - 30 * 60_000;
  const cutoff5 = nowMs - 5 * 60_000;

  const active5Set = new Set<string>();
  const active30Set = new Set<string>();
  const pageMap = new Map<string, { views: number; visitors: Set<string> }>();
  const sourceMap = new Map<string, number>();
  const locationMap = new Map<string, { label: string; countryCode: string | null; count: number }>();
  const deviceMap = new Map<string, number>();
  const feed: LiveInteraction[] = [];

  // 30-minute bucketed timeline (real counts per minute)
  const minuteBuckets = new Map<string, { minute: string; visits: number; events: number }>();
  for (let i = 29; i >= 0; i--) {
    const dt = new Date(nowMs - i * 60_000);
    dt.setSeconds(0, 0);
    const label = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
    minuteBuckets.set(label, { minute: label, visits: 0, events: 0 });
  }
  const minuteKey = (ms: number) => {
    const dt = new Date(ms);
    return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
  };

  let visits30m = 0;
  let interactions30m = 0;

  const registerSource = (src: string) => sourceMap.set(src, (sourceMap.get(src) ?? 0) + 1);
  const registerLocation = (rawCountry: string | null, city: string | null) => {
    const code = rawCountry?.trim().toUpperCase().slice(0, 2) ?? null;
    if (!code || !/^[A-Z]{2}$/.test(code) || code === "XX" || code === "T1") return;
    const label = city ? `${city}, ${countryNameFr(code)}` : countryNameFr(code);
    const key = `${code}:${city ?? ""}`;
    const cur = locationMap.get(key) ?? { label, countryCode: code, count: 0 };
    cur.count++;
    locationMap.set(key, cur);
  };
  const registerDevice = (dt: DeviceType | null | undefined) => {
    if (!dt || dt === "unknown" || dt === "bot") return;
    deviceMap.set(dt, (deviceMap.get(dt) ?? 0) + 1);
  };
  const registerPage = (path: string | null, vid: string) => {
    if (!path) return;
    let row = pageMap.get(path);
    if (!row) {
      row = { views: 0, visitors: new Set() };
      pageMap.set(path, row);
    }
    row.views++;
    row.visitors.add(vid);
  };

  for (const v of visitEvents) {
    const ts = new Date(v.created_at).getTime();
    if (!Number.isFinite(ts) || ts < cutoff30 || ts > nowMs + 60_000) continue;
    const vid = v.visitor_id || v.external_user_id;
    active30Set.add(vid);
    if (ts >= cutoff5) active5Set.add(vid);
    visits30m++;
    const b = minuteBuckets.get(minuteKey(ts));
    if (b) b.visits++;
    const path = readMetaStr(v.metadata, "page_path") ?? extractPath(readMetaStr(v.metadata, "url"));
    registerPage(path, vid);
    registerLocation(readMetaStr(v.metadata, "country"), readMetaStr(v.metadata, "city"));
    registerDevice(readMetaStr(v.metadata, "device_type") as DeviceType | null);
    const link = lookup.resolveEvent(v);
    const source =
      link && link.channel !== "unknown" && link.channel !== "invalid"
        ? channelLabel(link.channel)
        : extractSourceHost(readMetaStr(v.metadata, "referrer"));
    registerSource(source);
    feed.push({
      id: `v:${v.saas_id}:${vid}:${v.created_at}`,
      eventType: "visit",
      label: EVENT_LABELS["visit"]!,
      page: path,
      source,
      visitorId: vid,
      createdAt: v.created_at,
    });
  }

  for (const c of rawClicks) {
    const ts = new Date(c.created_at).getTime();
    if (!Number.isFinite(ts) || ts < cutoff30 || ts > nowMs + 60_000) continue;
    const vid = c.ip_hash || `click:${c.id}`;
    active30Set.add(vid);
    if (ts >= cutoff5) active5Set.add(vid);
    visits30m++;
    const b = minuteBuckets.get(minuteKey(ts));
    if (b) b.visits++;
    registerLocation(c.country, null);
    registerDevice(parseUserAgent(c.user_agent).deviceType);
    const link = lookup.byId.get(c.link_id);
    const source =
      link && link.channel !== "unknown" && link.channel !== "invalid"
        ? channelLabel(link.channel)
        : extractSourceHost(c.referrer);
    registerSource(source);
    feed.push({
      id: `c:${c.id}`,
      eventType: "click",
      label: EVENT_LABELS["click"]!,
      page: link?.name ?? null,
      source,
      visitorId: c.ip_hash ? c.ip_hash.slice(0, 10) : null,
      createdAt: c.created_at,
    });
  }

  for (const e of events) {
    const ts = new Date(e.created_at).getTime();
    if (!Number.isFinite(ts) || ts < cutoff30 || ts > nowMs + 60_000) continue;
    const vid = e.visitor_id || e.external_user_id;
    active30Set.add(vid);
    if (ts >= cutoff5) active5Set.add(vid);
    interactions30m++;
    const b = minuteBuckets.get(minuteKey(ts));
    if (b) b.events++;
    const path = readMetaStr(e.metadata, "page_path") ?? extractPath(readMetaStr(e.metadata, "url"));
    registerLocation(readMetaStr(e.metadata, "country"), readMetaStr(e.metadata, "city"));
    registerDevice(readMetaStr(e.metadata, "device_type") as DeviceType | null);
    const link = lookup.resolveEvent(e);
    const source =
      link && link.channel !== "unknown" && link.channel !== "invalid"
        ? channelLabel(link.channel)
        : extractSourceHost(readMetaStr(e.metadata, "referrer"));
    feed.push({
      id: `e:${e.saas_id}:${e.event_type}:${e.external_user_id}:${e.created_at}`,
      eventType: e.event_type,
      label: e.step ? `${EVENT_LABELS[e.event_type] ?? e.event_type} · ${e.step}` : (EVENT_LABELS[e.event_type] ?? e.event_type),
      page: path,
      source,
      visitorId: readMetaStr(e.metadata, "name") ?? e.external_user_id.slice(0, 14),
      createdAt: e.created_at,
    });
  }

  const totalSources = [...sourceMap.values()].reduce((a, b) => a + b, 0);
  const sources = [...sourceMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([source, count]) => ({ source, count, share: pct(count, totalSources) }));

  const totalLoc = [...locationMap.values()].reduce((a, b) => a + b.count, 0);
  const locations = [...locationMap.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)
    .map((l) => ({ ...l, share: pct(l.count, totalLoc) }));

  const totalDev = [...deviceMap.values()].reduce((a, b) => a + b, 0);
  const devices = [...deviceMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({ key, label: deviceTypeLabel(key), count, share: pct(count, totalDev) }));

  const pages = [...pageMap.entries()]
    .sort((a, b) => b[1].views - a[1].views)
    .slice(0, 8)
    .map(([path, v]) => ({ path, views: v.views, visitors: v.visitors.size }));

  feed.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    active5m: active5Set.size,
    active30m: active30Set.size,
    interactions30m,
    visits30m,
    pages,
    sources,
    locations,
    devices,
    minuteSeries: [...minuteBuckets.values()],
    feed: feed.slice(0, 40),
  };
}

// ============================================================================
// 2. AI & PREDICTIONS (Deterministic statistical intelligence on real data)
// ============================================================================
export type TrendComparison = {
  metric: "visites" | "inscriptions" | "abonnements";
  label: string;
  firstHalf: number;
  secondHalf: number;
  deltaPct: number | null;
  direction: "up" | "down" | "flat";
};

export type AnomalyPoint = {
  date: string;
  metric: string;
  value: number;
  average: number;
  zScore: number;
  kind: "spike" | "drop";
};

export type ForecastPoint = {
  date: string;
  visitesActual: number | null;
  inscriptionsActual: number | null;
  abonnementsActual: number | null;
  visitesForecast: number | null;
  inscriptionsForecast: number | null;
  abonnementsForecast: number | null;
};

export type SmartRecommendation = {
  id: string;
  priority: "high" | "medium" | "low";
  category: "acquisition" | "conversion" | "retention" | "tendance" | "appareils";
  title: string;
  description: string;
  evidence: string;
};

export type IntelligenceSummary = {
  daysWithData: number;
  hasEnoughForForecast: boolean;
  trends: TrendComparison[];
  anomalies: AnomalyPoint[];
  forecast: ForecastPoint[];
  forecastQuality: { visitsR2: number; signupsR2: number; projected7dVisits: number; projected7dSignups: number };
  recommendations: SmartRecommendation[];
  summaryText: string;
};

function linearRegression(values: number[]) {
  const n = values.length;
  if (n < 2) return { slope: 0, intercept: values[0] ?? 0, r2: 0 };
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += values[i]!;
    sumXY += i * values[i]!;
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  const slope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slope * sumX) / n;
  const meanY = sumY / n;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const pred = slope * i + intercept;
    ssTot += (values[i]! - meanY) ** 2;
    ssRes += (values[i]! - pred) ** 2;
  }
  const r2 = ssTot > 0 ? Math.max(0, Math.min(1, Math.round((1 - ssRes / ssTot) * 100) / 100)) : 0;
  return { slope, intercept, r2 };
}

function deltaPercent(prev: number, curr: number): number | null {
  if (prev === 0 && curr === 0) return 0;
  if (prev === 0) return null;
  return Math.round(((curr - prev) / prev) * 1000) / 10;
}

export function computeIntelligence(
  from: Date,
  to: Date,
  links: LinkMeta[],
  clicks: ClickRow[],
  events: EventRow[],
  rawClicks: RawClickRow[],
  visitEvents: VisitEventRow[],
  saasId?: string,
): IntelligenceSummary {
  const series = dailySeries(from, to, clicks, events);
  const daysWithData = series.filter((d) => d.clics > 0 || d.inscriptions > 0 || d.abonnements > 0).length;

  const mid = Math.max(1, Math.floor(series.length / 2));
  const first = series.slice(0, mid);
  const second = series.slice(mid);
  const sum = (arr: typeof series, k: "clics" | "inscriptions" | "abonnements") => arr.reduce((a, b) => a + b[k], 0);

  const makeTrend = (metric: TrendComparison["metric"], label: string, key: "clics" | "inscriptions" | "abonnements"): TrendComparison => {
    const firstHalf = sum(first, key);
    const secondHalf = sum(second, key);
    const deltaPct = deltaPercent(firstHalf, secondHalf);
    const direction =
      secondHalf > firstHalf ? "up" : secondHalf < firstHalf ? "down" : "flat";
    return { metric, label, firstHalf, secondHalf, deltaPct, direction };
  };

  const trends: TrendComparison[] = [
    makeTrend("visites", "Visites", "clics"),
    makeTrend("inscriptions", "Inscriptions", "inscriptions"),
    makeTrend("abonnements", "Abonnements", "abonnements"),
  ];

  // Anomaly detection (z-score > 1.8 on days with real volume)
  const anomalies: AnomalyPoint[] = [];
  const checkAnomalies = (metricLabel: string, key: "clics" | "inscriptions" | "abonnements") => {
    const vals = series.map((d) => d[key]);
    const total = vals.reduce((a, b) => a + b, 0);
    if (vals.length < 5 || total < 3) return;
    const mean = total / vals.length;
    const variance = vals.reduce((a, v) => a + (v - mean) ** 2, 0) / vals.length;
    const std = Math.sqrt(variance);
    if (std < 0.5) return;
    for (const d of series) {
      const z = (d[key] - mean) / std;
      if (Math.abs(z) >= 1.8) {
        anomalies.push({
          date: d.date,
          metric: metricLabel,
          value: d[key],
          average: Math.round(mean * 10) / 10,
          zScore: Math.round(z * 10) / 10,
          kind: z > 0 ? "spike" : "drop",
        });
      }
    }
  };
  checkAnomalies("Visites", "clics");
  checkAnomalies("Inscriptions", "inscriptions");
  checkAnomalies("Abonnements", "abonnements");
  anomalies.sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));

  // Forecast (linear regression on last 30 days, only when >= 4 active days)
  const hasEnoughForForecast = daysWithData >= 4 && series.length >= 4;
  const regVisits = linearRegression(series.map((d) => d.clics));
  const regSignups = linearRegression(series.map((d) => d.inscriptions));
  const regSubs = linearRegression(series.map((d) => d.abonnements));

  const forecast: ForecastPoint[] = series.map((d) => ({
    date: d.date,
    visitesActual: d.clics,
    inscriptionsActual: d.inscriptions,
    abonnementsActual: d.abonnements,
    visitesForecast: null,
    inscriptionsForecast: null,
    abonnementsForecast: null,
  }));

  let projected7dVisits = 0;
  let projected7dSignups = 0;
  if (hasEnoughForForecast && series.length > 0) {
    // Anchor line smoothly at last actual point
    const lastIdx = series.length - 1;
    const last = forecast[lastIdx]!;
    last.visitesForecast = last.visitesActual;
    last.inscriptionsForecast = last.inscriptionsActual;
    last.abonnementsForecast = last.abonnementsActual;

    const lastDate = new Date(series[lastIdx]!.date);
    for (let i = 1; i <= 7; i++) {
      const nextDate = new Date(lastDate);
      nextDate.setDate(nextDate.getDate() + i);
      const x = lastIdx + i;
      const vf = Math.max(0, Math.round(regVisits.slope * x + regVisits.intercept));
      const sf = Math.max(0, Math.round(regSignups.slope * x + regSignups.intercept));
      const subf = Math.max(0, Math.round(regSubs.slope * x + regSubs.intercept));
      projected7dVisits += vf;
      projected7dSignups += sf;
      forecast.push({
        date: dayKey(nextDate),
        visitesActual: null,
        inscriptionsActual: null,
        abonnementsActual: null,
        visitesForecast: vf,
        inscriptionsForecast: sf,
        abonnementsForecast: subf,
      });
    }
  }

  // Smart recommendations strictly grounded in observed data
  const recommendations: SmartRecommendation[] = [];
  const totalVisits = clicks.length;
  const totalSignups = new Set(events.filter((e) => e.event_type === "signup").map((e) => `${e.saas_id}:${e.external_user_id}`)).size;
  const totalSubs = new Set(events.filter((e) => e.event_type === "subscription_activated").map((e) => `${e.saas_id}:${e.external_user_id}`)).size;

  const chStats = channelStats(links, clicks, events).filter((c) => c.channel !== "unknown" && c.channel !== "invalid");
  if (chStats.length >= 2) {
    const withTraffic = chStats.filter((c) => c.clicks >= 3);
    if (withTraffic.length >= 2) {
      const best = [...withTraffic].sort((a, b) => (b.signups / b.clicks) - (a.signups / a.clicks))[0]!;
      const worst = [...withTraffic].sort((a, b) => (a.signups / a.clicks) - (b.signups / b.clicks))[0]!;
      const bestRate = pct(best.signups, best.clicks);
      const worstRate = pct(worst.signups, worst.clicks);
      if (best.channel !== worst.channel && bestRate > worstRate) {
        recommendations.push({
          id: "channel-focus",
          priority: "high",
          category: "acquisition",
          title: `Concentrer l'effort sur ${channelLabel(best.channel)}`,
          description: `Le canal ${channelLabel(best.channel)} convertit nettement mieux les visites en inscriptions que ${channelLabel(worst.channel)}. Réallouer une partie de vos efforts vers ce canal devrait augmenter les inscriptions à trafic constant.`,
          evidence: `${channelLabel(best.channel)} : ${bestRate}% (${best.signups}/${best.clicks}) vs ${channelLabel(worst.channel)} : ${worstRate}% (${worst.signups}/${worst.clicks})`,
        });
      }
    }
  }

  if (saasId) {
    const blocking = blockingBreakdown(saasId, events);
    const topBlock = blocking.steps[0];
    if (topBlock && blocking.totalBlocked >= 2) {
      recommendations.push({
        id: "blocking-step",
        priority: "high",
        category: "conversion",
        title: `Fluidifier l'étape « ${topBlock.step} »`,
        description: `Une part importante des utilisateurs inscrits s'arrête à cette étape avant l'activation ou l'abonnement. Simplifier l'UX ou ajouter un guide contextuel à cet endroit est le levier de conversion le plus direct.`,
        evidence: `${topBlock.users} utilisateur${topBlock.users > 1 ? "s" : ""} bloqué${topBlock.users > 1 ? "s" : ""} (${topBlock.pct}% des arrêts)`,
      });
    }
  }

  const visitTrend = trends[0]!;
  if (visitTrend.deltaPct !== null && visitTrend.deltaPct <= -20 && visitTrend.firstHalf >= 5) {
    recommendations.push({
      id: "traffic-drop",
      priority: "high",
      category: "tendance",
      title: "Baisse de trafic détectée sur la seconde moitié de période",
      description: "Le volume de visites a reculé significativement. Vérifiez vos campagnes actives, vos liens de partage et l'état du tracker sur vos pages d'atterrissage.",
      evidence: `${visitTrend.firstHalf} visites → ${visitTrend.secondHalf} visites (${visitTrend.deltaPct}%)`,
    });
  } else if (visitTrend.deltaPct !== null && visitTrend.deltaPct >= 25 && visitTrend.secondHalf >= 5) {
    recommendations.push({
      id: "traffic-growth",
      priority: "medium",
      category: "tendance",
      title: "Dynamique de croissance confirmée",
      description: "Les visites progressent fortement sur la seconde moitié de la période. Assurez-vous que votre parcours d'inscription reste fluide pour capter cet élan.",
      evidence: `${visitTrend.firstHalf} visites → ${visitTrend.secondHalf} visites (+${visitTrend.deltaPct}%)`,
    });
  }

  const dev = computeDevices(rawClicks, visitEvents);
  if (dev.knownTotal >= 5) {
    const mobile = dev.devices.find((d) => d.key === "mobile");
    if (mobile && mobile.share >= 60) {
      recommendations.push({
        id: "mobile-first",
        priority: "medium",
        category: "appareils",
        title: "Prioriser l'expérience mobile",
        description: "La majorité de votre audience visite vos liens depuis un smartphone. Optimiser le chargement mobile et simplifier le formulaire d'inscription sur petit écran peut augmenter la conversion.",
        evidence: `${mobile.share}% du trafic identifié provient d'un smartphone (${mobile.count}/${dev.knownTotal})`,
      });
    }
  }

  if (totalVisits >= 10 && totalSignups === 0) {
    recommendations.push({
      id: "no-signups",
      priority: "high",
      category: "conversion",
      title: "Des visites sont enregistrées mais aucune inscription",
      description: "Vérifiez la proposition de valeur de la page d'atterrissage ainsi que la remontée de l'événement « signup » côté serveur ou via tracker.js.",
      evidence: `${totalVisits} visites collectées, 0 inscription sur la période`,
    });
  }

  const summaryText =
    totalVisits === 0 && totalSignups === 0
      ? "Aucune donnée collectée sur cette période. Les analyses et prédictions s'afficheront automatiquement dès les premières visites ou événements."
      : `Sur la période analysée, VisionNet a enregistré ${totalVisits} visite${totalVisits > 1 ? "s" : ""}, ${totalSignups} inscription${totalSignups > 1 ? "s" : ""} et ${totalSubs} abonnement${totalSubs > 1 ? "s" : ""} sur ${daysWithData} jour${daysWithData > 1 ? "s" : ""} actif${daysWithData > 1 ? "s" : ""}.`;

  return {
    daysWithData,
    hasEnoughForForecast,
    trends,
    anomalies: anomalies.slice(0, 8),
    forecast,
    forecastQuality: {
      visitsR2: regVisits.r2,
      signupsR2: regSignups.r2,
      projected7dVisits,
      projected7dSignups,
    },
    recommendations,
    summaryText,
  };
}

// ============================================================================
// 3. RETENTION & COHORTS
// ============================================================================
export type CohortRow = {
  cohort: string;
  size: number;
  rates: (number | null)[]; // [D0, D1, D3, D7, D14, D30]
};

export type RetentionSummary = {
  uniqueVisitors: number;
  newVisitors: number;
  returningVisitors: number;
  retentionRate: number;
  avgEventsPerUser: number;
  medianHoursToSubscribe: number | null;
  daily: { date: string; nouveaux: number; recurrents: number }[];
  engagementBuckets: { label: string; users: number; share: number }[];
  frequencyBuckets: { label: string; users: number; share: number }[];
  cohortCurve: { horizon: string; rate: number }[];
  cohorts: CohortRow[];
};

const COHORT_OFFSETS = [0, 1, 3, 7, 14, 30];
const COHORT_LABELS = ["J0", "J1", "J3", "J7", "J14", "J30"];

export function computeRetention(
  from: Date,
  to: Date,
  rawClicks: RawClickRow[],
  visitEvents: VisitEventRow[],
  events: EventRow[],
): RetentionSummary {
  // Track every distinct actor (prefer visitor_id -> external_user_id -> ip_hash)
  const actorDays = new Map<string, Set<string>>();
  const actorEventsCount = new Map<string, number>();
  const actorFirstDay = new Map<string, string>();
  const actorSignupAt = new Map<string, number>();
  const actorSubAt = new Map<string, number>();

  const register = (id: string | null | undefined, iso: string) => {
    if (!id || !iso) return;
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return;
    const dk = dayKey(d);
    let days = actorDays.get(id);
    if (!days) {
      days = new Set();
      actorDays.set(id, days);
    }
    days.add(dk);
    actorEventsCount.set(id, (actorEventsCount.get(id) ?? 0) + 1);
    const prevFirst = actorFirstDay.get(id);
    if (!prevFirst || dk < prevFirst) actorFirstDay.set(id, dk);
  };

  for (const v of visitEvents) register(v.visitor_id || v.external_user_id, v.created_at);
  for (const c of rawClicks) if (c.ip_hash) register(`ip:${c.ip_hash}`, c.created_at);
  for (const e of events) {
    const uid = e.visitor_id || `${e.saas_id}:${e.external_user_id}`;
    register(uid, e.created_at);
    const ts = new Date(e.created_at).getTime();
    if (e.event_type === "signup") {
      const prev = actorSignupAt.get(uid);
      if (prev === undefined || ts < prev) actorSignupAt.set(uid, ts);
    }
    if (e.event_type === "subscription_activated") {
      const prev = actorSubAt.get(uid);
      if (prev === undefined || ts < prev) actorSubAt.set(uid, ts);
    }
  }

  const uniqueVisitors = actorDays.size;
  let returningVisitors = 0;
  let totalInteractions = 0;
  let b1 = 0, b2 = 0, b3 = 0, b4 = 0;
  let f1 = 0, f2 = 0, f3 = 0, f4 = 0;

  for (const [id, days] of actorDays) {
    const dCount = days.size;
    if (dCount >= 2) returningVisitors++;
    if (dCount === 1) f1++;
    else if (dCount === 2) f2++;
    else if (dCount <= 5) f3++;
    else f4++;

    const cnt = actorEventsCount.get(id) ?? 0;
    totalInteractions += cnt;
    if (cnt === 1) b1++;
    else if (cnt <= 3) b2++;
    else if (cnt <= 9) b3++;
    else b4++;
  }
  const newVisitors = uniqueVisitors - returningVisitors;
  const retentionRate = pct(returningVisitors, uniqueVisitors);
  const avgEventsPerUser = uniqueVisitors > 0 ? Math.round((totalInteractions / uniqueVisitors) * 10) / 10 : 0;

  // Median hours from signup to subscription
  const deltas: number[] = [];
  for (const [uid, subTs] of actorSubAt) {
    const sTs = actorSignupAt.get(uid);
    if (sTs !== undefined && subTs >= sTs) deltas.push((subTs - sTs) / 3_600_000);
  }
  deltas.sort((a, b) => a - b);
  const medianHoursToSubscribe =
    deltas.length > 0 ? Math.round(deltas[Math.floor(deltas.length / 2)]! * 10) / 10 : null;

  // Daily breakdown: new (first seen today) vs returning (first seen on an earlier day)
  const dailyMap = new Map<string, { date: string; nouveaux: number; recurrents: number }>();
  const cursor = new Date(from);
  cursor.setHours(0, 0, 0, 0);
  const end = new Date(to);
  end.setHours(0, 0, 0, 0);
  while (cursor <= end) {
    const dk = dayKey(cursor);
    dailyMap.set(dk, { date: dk, nouveaux: 0, recurrents: 0 });
    cursor.setDate(cursor.getDate() + 1);
  }
  for (const [id, days] of actorDays) {
    const first = actorFirstDay.get(id);
    for (const dk of days) {
      const row = dailyMap.get(dk);
      if (!row) continue;
      if (dk === first) row.nouveaux++;
      else row.recurrents++;
    }
  }

  // Cohort matrix grouped by first-seen week (only measurable horizons relative to `to`)
  const weekBuckets = new Map<string, { startMs: number; actors: string[] }>();
  for (const [id, first] of actorFirstDay) {
    const d = new Date(`${first}T00:00:00`);
    const day = (d.getDay() + 6) % 7; // Monday = 0
    const monday = new Date(d);
    monday.setDate(d.getDate() - day);
    const wk = dayKey(monday);
    let b = weekBuckets.get(wk);
    if (!b) {
      b = { startMs: monday.getTime(), actors: [] };
      weekBuckets.set(wk, b);
    }
    b.actors.push(id);
  }

  const endMs = end.getTime();
  const cohorts: CohortRow[] = [...weekBuckets.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 8)
    .map(([cohort, { actors }]) => {
      const rates = COHORT_OFFSETS.map((offset) => {
        if (offset === 0) return 100;
        let eligible = 0;
        let retained = 0;
        for (const id of actors) {
          const first = actorFirstDay.get(id)!;
          const firstMs = new Date(`${first}T00:00:00`).getTime();
          if (firstMs + offset * 86_400_000 > endMs) continue;
          eligible++;
          const targetDay = dayKey(new Date(firstMs + offset * 86_400_000));
          if (actorDays.get(id)?.has(targetDay)) retained++;
        }
        return eligible > 0 ? pct(retained, eligible) : null;
      });
      return { cohort, size: actors.length, rates };
    });

  // Average retention curve across eligible cohorts only
  const cohortCurve: { horizon: string; rate: number }[] = [];
  if (uniqueVisitors > 0) {
    COHORT_OFFSETS.forEach((offset, idx) => {
      if (offset === 0) {
        cohortCurve.push({ horizon: COHORT_LABELS[idx]!, rate: 100 });
        return;
      }
      let eligible = 0;
      let retained = 0;
      for (const [id, first] of actorFirstDay) {
        const firstMs = new Date(`${first}T00:00:00`).getTime();
        if (firstMs + offset * 86_400_000 > endMs) continue;
        eligible++;
        const targetDay = dayKey(new Date(firstMs + offset * 86_400_000));
        if (actorDays.get(id)?.has(targetDay)) retained++;
      }
      if (eligible > 0) {
        cohortCurve.push({ horizon: COHORT_LABELS[idx]!, rate: pct(retained, eligible) });
      }
    });
  }

  return {
    uniqueVisitors,
    newVisitors,
    returningVisitors,
    retentionRate,
    avgEventsPerUser,
    medianHoursToSubscribe,
    daily: [...dailyMap.values()],
    engagementBuckets: [
      { label: "1 action", users: b1, share: pct(b1, uniqueVisitors) },
      { label: "2–3 actions", users: b2, share: pct(b2, uniqueVisitors) },
      { label: "4–9 actions", users: b3, share: pct(b3, uniqueVisitors) },
      { label: "10+ actions", users: b4, share: pct(b4, uniqueVisitors) },
    ],
    frequencyBuckets: [
      { label: "1 jour actif", users: f1, share: pct(f1, uniqueVisitors) },
      { label: "2 jours actifs", users: f2, share: pct(f2, uniqueVisitors) },
      { label: "3–5 jours actifs", users: f3, share: pct(f3, uniqueVisitors) },
      { label: "6+ jours actifs", users: f4, share: pct(f4, uniqueVisitors) },
    ],
    cohortCurve,
    cohorts,
  };
}

// ============================================================================
// 4. DEVICES, OS & BROWSERS
// ============================================================================
export type BreakdownItem = {
  key: string;
  label: string;
  count: number;
  share: number;
};

export type DevicesSummary = {
  totalRecords: number;
  knownTotal: number;
  unknownTotal: number;
  devices: BreakdownItem[];
  os: BreakdownItem[];
  browsers: BreakdownItem[];
};

export function computeDevices(
  rawClicks: RawClickRow[],
  visitEvents: VisitEventRow[],
): DevicesSummary {
  const deviceCounts = new Map<string, number>();
  const osCounts = new Map<string, number>();
  const browserCounts = new Map<string, number>();
  let knownTotal = 0;
  let unknownTotal = 0;

  const add = (deviceType: DeviceType, os: string, browser: string) => {
    if (deviceType === "unknown" && os === "Inconnu" && browser === "Inconnu") {
      unknownTotal++;
      return;
    }
    knownTotal++;
    deviceCounts.set(deviceType, (deviceCounts.get(deviceType) ?? 0) + 1);
    if (os && os !== "Inconnu") osCounts.set(os, (osCounts.get(os) ?? 0) + 1);
    if (browser && browser !== "Inconnu") browserCounts.set(browser, (browserCounts.get(browser) ?? 0) + 1);
  };

  for (const c of rawClicks) {
    const parsed = parseUserAgent(c.user_agent);
    add(parsed.deviceType, parsed.os, parsed.browser);
  }

  for (const v of visitEvents) {
    const dt = (readMetaStr(v.metadata, "device_type") as DeviceType | null) ?? "unknown";
    const os = readMetaStr(v.metadata, "os") ?? "Inconnu";
    const browser = readMetaStr(v.metadata, "browser") ?? "Inconnu";
    add(dt, os, browser);
  }

  const osTotal = [...osCounts.values()].reduce((a, b) => a + b, 0);
  const browserTotal = [...browserCounts.values()].reduce((a, b) => a + b, 0);

  return {
    totalRecords: knownTotal + unknownTotal,
    knownTotal,
    unknownTotal,
    devices: [...deviceCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => ({ key, label: deviceTypeLabel(key), count, share: pct(count, knownTotal) })),
    os: [...osCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => ({ key, label: key, count, share: pct(count, osTotal) })),
    browsers: [...browserCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => ({ key, label: key, count, share: pct(count, browserTotal) })),
  };
}

// ============================================================================
// 5. GEOLOCATION
// ============================================================================
export type GeoCountry = {
  code: string;
  name: string;
  count: number;
  share: number;
};

export type GeoPlace = {
  name: string;
  countryCode: string;
  countryName: string;
  count: number;
  share: number;
};

export type GeoPoint = {
  city: string;
  countryCode: string;
  countryName: string;
  latitude: number;
  longitude: number;
  count: number;
};

export type GeoSummary = {
  totalRecords: number;
  knownCountriesTotal: number;
  unknownTotal: number;
  countries: GeoCountry[];
  regions: GeoPlace[];
  cities: GeoPlace[];
  cityPoints: GeoPoint[];
};

export function computeGeo(
  rawClicks: RawClickRow[],
  visitEvents: VisitEventRow[],
): GeoSummary {
  const countryMap = new Map<string, number>();
  const regionMap = new Map<string, { name: string; countryCode: string; count: number }>();
  const cityMap = new Map<string, { name: string; countryCode: string; count: number }>();
  const pointMap = new Map<string, GeoPoint>();

  let knownCountriesTotal = 0;
  let unknownTotal = 0;

  const register = (
    rawCountry: string | null,
    region: string | null,
    city: string | null,
    lat: number | null,
    lon: number | null,
  ) => {
    const code = rawCountry?.trim().toUpperCase().slice(0, 2);
    if (!code || !/^[A-Z]{2}$/.test(code) || code === "XX" || code === "T1") {
      unknownTotal++;
      return;
    }
    knownCountriesTotal++;
    countryMap.set(code, (countryMap.get(code) ?? 0) + 1);
    if (region) {
      const rk = `${code}:${region}`;
      const r = regionMap.get(rk) ?? { name: region, countryCode: code, count: 0 };
      r.count++;
      regionMap.set(rk, r);
    }
    if (city) {
      const ck = `${code}:${city}`;
      const c = cityMap.get(ck) ?? { name: city, countryCode: code, count: 0 };
      c.count++;
      cityMap.set(ck, c);
    }
    if (city && lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon)) {
      const pk = `${code}:${city}`;
      const p = pointMap.get(pk) ?? {
        city,
        countryCode: code,
        countryName: countryNameFr(code),
        latitude: lat,
        longitude: lon,
        count: 0,
      };
      p.count++;
      pointMap.set(pk, p);
    }
  };

  for (const c of rawClicks) register(c.country, null, null, null, null);
  for (const v of visitEvents) {
    const meta = metaRecord(v.metadata);
    const lat = typeof meta["latitude"] === "number" ? meta["latitude"] : null;
    const lon = typeof meta["longitude"] === "number" ? meta["longitude"] : null;
    register(
      readMetaStr(v.metadata, "country"),
      readMetaStr(v.metadata, "region"),
      readMetaStr(v.metadata, "city"),
      lat,
      lon,
    );
  }

  const regionsTotal = [...regionMap.values()].reduce((a, b) => a + b.count, 0);
  const citiesTotal = [...cityMap.values()].reduce((a, b) => a + b.count, 0);

  return {
    totalRecords: knownCountriesTotal + unknownTotal,
    knownCountriesTotal,
    unknownTotal,
    countries: [...countryMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([code, count]) => ({ code, name: countryNameFr(code), count, share: pct(count, knownCountriesTotal) })),
    regions: [...regionMap.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 20)
      .map((r) => ({ ...r, countryName: countryNameFr(r.countryCode), share: pct(r.count, regionsTotal) })),
    cities: [...cityMap.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 20)
      .map((c) => ({ ...c, countryName: countryNameFr(c.countryCode), share: pct(c.count, citiesTotal) })),
    cityPoints: [...pointMap.values()].sort((a, b) => b.count - a.count).slice(0, 100),
  };
}

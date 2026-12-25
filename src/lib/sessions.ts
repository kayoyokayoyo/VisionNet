import type { EventRow, LinkMeta } from "./analytics";
import type { RawClickRow, VisitEventRow } from "./analytics-data";
import { channelLabel } from "./channels";
import { countryNameFr } from "./geo-codes";
import { extractPath, extractSourceHost, parseUserAgent, type DeviceType } from "./user-agent";

const SESSION_TIMEOUT_MS = 30 * 60_000;

const SENSITIVE_KEY_RE = /pass|pwd|secret|token|auth|cookie|card|cvv|cc_|ssn|api_?key|email|phone|tel|iban/i;
const EMAIL_RE = /([a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+)\.([a-zA-Z]{2,})/g;
const LONG_NUM_RE = /\b\d{6,}\b/g;

export type SessionType = "conversion" | "active" | "bounce" | "cancelled";

export type SessionAction = {
  id: string;
  kind: "navigation" | "click" | "signup" | "onboarding" | "activation" | "subscription" | "cancellation" | "interaction";
  label: string;
  page: string | null;
  detail: string | null;
  source: string;
  timestamp: string;
  offsetMs: number;
  metadata: Record<string, string>;
};

export type VisitorSession = {
  id: string;
  visitorId: string;
  visitorLabel: string;
  displayName: string | null;
  saasId: string | null;
  isBot: boolean;
  deviceType: DeviceType;
  os: string;
  browser: string;
  countryCode: string | null;
  region: string | null;
  locationLabel: string;
  source: string;
  sessionType: SessionType;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  pagesCount: number;
  eventsCount: number;
  actions: SessionAction[];
};

function metaRecord(meta: unknown): Record<string, unknown> {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return {};
  return meta as Record<string, unknown>;
}

function readStr(meta: unknown, key: string): string | null {
  const v = metaRecord(meta)[key];
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Masks emails, long numeric identifiers, and sensitive strings for safe replay display. */
export function maskSensitiveText(raw: string): string {
  return raw
    .replace(EMAIL_RE, (_, first: string, domain: string, tld: string) => `${first}***@${domain[0] ?? "*"}***.${tld}`)
    .replace(LONG_NUM_RE, (m) => `${m.slice(0, 2)}***${m.slice(-2)}`);
}

/** Masks a visitor identifier so raw personal data or full hashes are never exposed. */
export function maskVisitorId(raw: string): string {
  if (!raw) return "Visiteur";
  if (raw.includes("@")) return maskSensitiveText(raw);
  const clean = raw.replace(/^ip:/, "");
  if (clean.length <= 8) return clean;
  return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

/** Keeps only non-sensitive scalar metadata fields, sanitized for display. */
export function sanitizeMetadata(meta: unknown): Record<string, string> {
  const src = metaRecord(meta);
  const out: Record<string, string> = {};
  const skipKeys = new Set(["url", "page_path", "referrer", "name", "full_name", "user_name", "display_name", "email", "user_email", "latitude", "longitude", "vn_test", "sandbox_test"]);
  for (const [k, v] of Object.entries(src)) {
    if (skipKeys.has(k) || SENSITIVE_KEY_RE.test(k)) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === "string" && v.trim()) {
      out[k] = maskSensitiveText(v.trim().slice(0, 120));
    } else if (typeof v === "number" || typeof v === "boolean") {
      out[k] = String(v);
    }
  }
  return out;
}

type RawTimelineEntry = {
  actorKey: string;
  saasId: string | null;
  displayName: string | null;
  ts: number;
  iso: string;
  kind: SessionAction["kind"];
  label: string;
  page: string | null;
  detail: string | null;
  source: string;
  deviceType: DeviceType;
  os: string;
  browser: string;
  countryCode: string | null;
  region: string | null;
  city: string | null;
  metadata: Record<string, string>;
};

const STRUCTURED_META_KEYS = new Set([
  "url",
  "page_path",
  "referrer",
  "name",
  "full_name",
  "user_name",
  "display_name",
  "email",
  "user_email",
  "latitude",
  "longitude",
  "vn_test",
  "sandbox_test",
  "city",
  "region",
  "country",
  "device_type",
  "os",
  "browser",
]);

function readExtraMetadata(meta: unknown): Record<string, string> {
  const src = metaRecord(meta);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(src)) {
    if (STRUCTURED_META_KEYS.has(k) || SENSITIVE_KEY_RE.test(k)) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === "string" && v.trim()) {
      out[k] = v.trim().slice(0, 160);
    } else if (typeof v === "number" || typeof v === "boolean") {
      out[k] = String(v);
    }
  }
  return out;
}

function readDisplayName(meta: unknown): string | null {
  return (
    readStr(meta, "name") ??
    readStr(meta, "full_name") ??
    readStr(meta, "display_name") ??
    readStr(meta, "user_name") ??
    readStr(meta, "email") ??
    readStr(meta, "user_email") ??
    null
  );
}

export function buildSessions(
  links: LinkMeta[],
  rawClicks: RawClickRow[],
  visitEvents: VisitEventRow[],
  events: EventRow[],
): VisitorSession[] {
  const byId = new Map(links.map((l) => [l.id, l]));
  const byCode = new Map<string, LinkMeta>();
  for (const l of links) {
    if (l.code && !l.system_kind && l.channel !== "unknown" && l.channel !== "invalid") {
      byCode.set(`${l.saas_id}:${l.code}`, l);
    }
  }
  const resolveLink = (e: EventRow): LinkMeta | undefined => {
    if (e.ref_code) {
      const hit = byCode.get(`${e.saas_id}:${e.ref_code}`);
      if (hit) return hit;
    }
    return e.link_id ? byId.get(e.link_id) : undefined;
  };
  const sourceFrom = (link: LinkMeta | undefined, referrer: string | null) => {
    if (link && !link.system_kind && link.channel !== "unknown" && link.channel !== "invalid") {
      return channelLabel(link.channel);
    }
    return extractSourceHost(referrer);
  };

  const entries: RawTimelineEntry[] = [];

  for (const v of visitEvents) {
    const ts = new Date(v.created_at).getTime();
    if (!Number.isFinite(ts)) continue;
    const actor = v.visitor_id || v.external_user_id;
    const dt = (readStr(v.metadata, "device_type") as DeviceType | null) ?? "unknown";
    const os = readStr(v.metadata, "os") ?? "Inconnu";
    const browser = readStr(v.metadata, "browser") ?? "Inconnu";
    const path = readStr(v.metadata, "page_path") ?? extractPath(readStr(v.metadata, "url"));
    entries.push({
      actorKey: actor,
      saasId: v.saas_id || null,
      displayName: readDisplayName(v.metadata),
      ts,
      iso: v.created_at,
      kind: "navigation",
      label: "Page visitée",
      page: path,
      detail: path === "/" ? "Page d'accueil" : path ? `Page ${path}` : "Visite enregistrée",
      source: sourceFrom(resolveLink(v), readStr(v.metadata, "referrer")),
      deviceType: dt,
      os,
      browser,
      countryCode: readStr(v.metadata, "country")?.toUpperCase().slice(0, 2) ?? null,
      region: readStr(v.metadata, "region"),
      city: readStr(v.metadata, "city"),
      metadata: readExtraMetadata(v.metadata),
    });
  }

  for (const c of rawClicks) {
    const ts = new Date(c.created_at).getTime();
    if (!Number.isFinite(ts)) continue;
    const link = byId.get(c.link_id);
    const ua = parseUserAgent(c.user_agent);
    entries.push({
      actorKey: c.ip_hash ? `ip:${c.ip_hash}` : `click:${c.id}`,
      saasId: link?.saas_id ?? null,
      displayName: null,
      ts,
      iso: c.created_at,
      kind: "click",
      label: "Clic sur lien",
      page: link?.name ?? null,
      detail: link ? `Lien ${link.name}` : "Clic redirigé",
      source: sourceFrom(link, c.referrer),
      deviceType: ua.deviceType,
      os: ua.os,
      browser: ua.browser,
      countryCode: c.country?.toUpperCase().slice(0, 2) ?? null,
      region: null,
      city: null,
      metadata: c.referrer ? { referrer: extractSourceHost(c.referrer) } : {},
    });
  }

  for (const e of events) {
    const ts = new Date(e.created_at).getTime();
    if (!Number.isFinite(ts)) continue;
    const actor = e.visitor_id || `${e.saas_id}:${e.external_user_id}`;
    const path = readStr(e.metadata, "page_path") ?? extractPath(readStr(e.metadata, "url"));
    let kind: SessionAction["kind"] = "interaction";
    let label = e.event_type;
    if (e.event_type === "signup") { kind = "signup"; label = "Inscription"; }
    else if (e.event_type === "onboarding_step") { kind = "onboarding"; label = "Étape d'onboarding"; }
    else if (e.event_type === "activation") { kind = "activation"; label = "Activation"; }
    else if (e.event_type === "subscription_activated") { kind = "subscription"; label = "Abonnement activé"; }
    else if (e.event_type === "subscription_cancelled") { kind = "cancellation"; label = "Abonnement annulé"; }

    entries.push({
      actorKey: actor,
      saasId: e.saas_id || null,
      displayName: readDisplayName(e.metadata),
      ts,
      iso: e.created_at,
      kind,
      label,
      page: path,
      detail: e.step ? e.step : null,
      source: sourceFrom(resolveLink(e), readStr(e.metadata, "referrer")),
      deviceType: (readStr(e.metadata, "device_type") as DeviceType | null) ?? "unknown",
      os: readStr(e.metadata, "os") ?? "Inconnu",
      browser: readStr(e.metadata, "browser") ?? "Inconnu",
      countryCode: readStr(e.metadata, "country")?.toUpperCase().slice(0, 2) ?? null,
      region: readStr(e.metadata, "region"),
      city: readStr(e.metadata, "city"),
      metadata: readExtraMetadata(e.metadata),
    });
  }

  // Group by actor, sort chronologically, split on 30-min inactivity gaps
  const byActor = new Map<string, RawTimelineEntry[]>();
  for (const entry of entries) {
    const arr = byActor.get(entry.actorKey) ?? [];
    arr.push(entry);
    byActor.set(entry.actorKey, arr);
  }

  const sessions: VisitorSession[] = [];
  for (const [actorKey, list] of byActor) {
    list.sort((a, b) => a.ts - b.ts);
    let chunk: RawTimelineEntry[] = [];
    const flush = (idx: number) => {
      if (!chunk.length) return;
      const first = chunk[0]!;
      const last = chunk[chunk.length - 1]!;
      const pages = new Set(chunk.map((x) => x.page).filter(Boolean));
      const hasSub = chunk.some((x) => x.kind === "subscription" || x.kind === "signup" || x.kind === "activation");
      const hasCancel = chunk.some((x) => x.kind === "cancellation");
      const sessionType: SessionType = hasCancel
        ? "cancelled"
        : hasSub
          ? "conversion"
          : chunk.length >= 2
            ? "active"
            : "bounce";

      const deviceEntry = chunk.find((x) => x.deviceType !== "unknown") ?? first;
      const geoEntry = chunk.find((x) => x.countryCode) ?? first;
      const countryCode = geoEntry.countryCode;
      const region = geoEntry.region ?? null;
      const locationParts = [geoEntry.city, region, countryCode ? countryNameFr(countryCode) : null].filter(Boolean);
      const locationLabel = locationParts.length ? locationParts.join(", ") : "Inconnue";

      const realSource = chunk.find((x) => x.source && x.source !== "Direct")?.source ?? first.source;
      const saasId = chunk.find((x) => x.saasId)?.saasId ?? null;
      const displayName = chunk.find((x) => x.displayName)?.displayName ?? null;
      const isBot = deviceEntry.deviceType === "bot";

      sessions.push({
        id: `${actorKey}:${idx}:${first.ts}`,
        visitorId: actorKey,
        visitorLabel: displayName ?? actorKey,
        displayName,
        saasId,
        isBot,
        deviceType: deviceEntry.deviceType,
        os: deviceEntry.os,
        browser: deviceEntry.browser,
        countryCode,
        region,
        locationLabel,
        source: realSource,
        sessionType,
        startedAt: first.iso,
        endedAt: last.iso,
        durationMs: Math.max(0, last.ts - first.ts),
        pagesCount: pages.size,
        eventsCount: chunk.length,
        actions: chunk.map((item, aIdx) => ({
          id: `${item.ts}-${aIdx}`,
          kind: item.kind,
          label: item.label,
          page: item.page,
          detail: item.detail,
          source: item.source,
          timestamp: item.iso,
          offsetMs: Math.max(0, item.ts - first.ts),
          metadata: item.metadata,
        })),
      });
      chunk = [];
    };

    let sIdx = 0;
    for (const item of list) {
      if (chunk.length && item.ts - chunk[chunk.length - 1]!.ts > SESSION_TIMEOUT_MS) {
        flush(sIdx++);
      }
      chunk.push(item);
    }
    flush(sIdx);
  }

  return sessions.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

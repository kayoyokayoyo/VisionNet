// Pure rules shared by the public ingestion routes (no I/O, unit-tested).

export const MAX_SKEW_MS = 5 * 60 * 1000;

/** Events a browser may send through the public collect endpoint. Revenue events are server-only. */
export const BROWSER_EVENTS = ["visit", "signup", "activation"] as const;
export const REVENUE_EVENTS = ["subscription_activated", "subscription_cancelled"] as const;

export type BrowserCheck = { ok: true; event: (typeof BROWSER_EVENTS)[number] } | { ok: false; status: number; error: string };
export function checkBrowserEvent(event: unknown): BrowserCheck {
  if ((REVENUE_EVENTS as readonly unknown[]).includes(event)) return { ok: false, status: 403, error: "revenue_event_server_only" };
  if (!(BROWSER_EVENTS as readonly unknown[]).includes(event)) return { ok: false, status: 400, error: "invalid_event" };
  return { ok: true, event: event as (typeof BROWSER_EVENTS)[number] };
}

/** Accepts ms, seconds or ISO; returns ms or NaN. */
export function parseTimestamp(v: unknown): number {
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
    return Date.parse(v);
  }
  return NaN;
}
export function freshTimestamp(ms: number, now = Date.now()) {
  return Number.isFinite(ms) && Math.abs(now - ms) <= MAX_SKEW_MS;
}

/** String signed with the webhook secret: new format signs "<x-timestamp>.<body>", legacy x-api-key signs the body only. */
export function signedPayload(mode: "site" | "legacy", body: string, timestamp?: string | null) {
  return mode === "site" ? `${timestamp}.${body}` : body;
}

/** Hostname match ignoring www., subdomains of the SaaS host allowed. */
export function sameSite(origin: string, saasUrl: string) {
  try {
    const a = new URL(origin).hostname.replace(/^www\./, "");
    const b = new URL(saasUrl).hostname.replace(/^www\./, "");
    return a === b || a.endsWith(`.${b}`);
  } catch {
    return false;
  }
}

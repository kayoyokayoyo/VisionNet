export type DeviceType = "desktop" | "mobile" | "tablet" | "bot" | "unknown";

export type ParsedUserAgent = {
  deviceType: DeviceType;
  os: string;
  browser: string;
};

const BOT_RE = /bot|crawl|spider|slurp|mediapartners|facebookexternalhit|whatsapp|telegrambot|preview|curl|wget|python-requests|go-http-client|headlesschrome|lighthouse/i;
const TABLET_RE = /ipad|tablet|playbook|silk|(android(?!.*mobile))/i;
const MOBILE_RE = /mobile|iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|iemobile|bb10|webos/i;

/** Parses a User-Agent string strictly without inventing data. */
export function parseUserAgent(raw: string | null | undefined): ParsedUserAgent {
  const ua = (raw ?? "").trim();
  if (!ua) return { deviceType: "unknown", os: "Inconnu", browser: "Inconnu" };

  let deviceType: DeviceType = "desktop";
  if (BOT_RE.test(ua)) deviceType = "bot";
  else if (TABLET_RE.test(ua)) deviceType = "tablet";
  else if (MOBILE_RE.test(ua)) deviceType = "mobile";

  let os = "Inconnu";
  if (/windows nt/i.test(ua)) os = "Windows";
  else if (/iphone|ipad|ipod/i.test(ua)) os = "iOS";
  else if (/mac os x|macintosh/i.test(ua)) os = "macOS";
  else if (/android/i.test(ua)) os = "Android";
  else if (/cros/i.test(ua)) os = "Chrome OS";
  else if (/linux|ubuntu|debian|fedora/i.test(ua)) os = "Linux";

  let browser = "Inconnu";
  if (/edg\/|edga\/|edgios\//i.test(ua)) browser = "Edge";
  else if (/opr\/|opera/i.test(ua)) browser = "Opera";
  else if (/samsungbrowser/i.test(ua)) browser = "Samsung Internet";
  else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
  else if (/chrome|crios/i.test(ua) && !/chromium/i.test(ua)) browser = "Chrome";
  else if (/chromium/i.test(ua)) browser = "Chromium";
  else if (/safari/i.test(ua) && !/chrome|crios|android/i.test(ua)) browser = "Safari";

  return { deviceType, os, browser };
}

export function deviceTypeLabel(type: DeviceType | string): string {
  switch (type) {
    case "desktop":
      return "Ordinateur";
    case "mobile":
      return "Smartphone";
    case "tablet":
      return "Tablette";
    case "bot":
      return "Bot";
    default:
      return "Inconnu";
  }
}

/** Extracts a clean pathname (e.g. "/pricing") from a full URL string. */
export function extractPath(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.pathname || "/";
  } catch {
    return trimmed.startsWith("/") ? trimmed.split("?")[0] || "/" : null;
  }
}

/** Extracts a clean referrer hostname or returns "Direct" when absent. */
export function extractSourceHost(rawReferrer: string | null | undefined): string {
  if (!rawReferrer || typeof rawReferrer !== "string") return "Direct";
  const trimmed = rawReferrer.trim();
  if (!trimmed) return "Direct";
  try {
    return new URL(trimmed).hostname.replace(/^www\./, "") || "Direct";
  } catch {
    return "Direct";
  }
}

/** Extracts real geolocation fields from standard CDN/proxy request headers. */
export function extractGeoHeaders(headers: Headers): {
  country: string | null;
  region: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
} {
  const cleanStr = (v: string | null) => {
    if (!v) return null;
    const t = v.trim();
    if (!t || t === "XX" || t === "T1" || t.toLowerCase() === "unknown") return null;
    try {
      return decodeURIComponent(t).slice(0, 120);
    } catch {
      return t.slice(0, 120);
    }
  };
  const cleanNum = (v: string | null) => {
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const rawCountry =
    headers.get("cf-ipcountry") ??
    headers.get("x-vercel-ip-country") ??
    headers.get("x-country-code") ??
    null;
  const country = cleanStr(rawCountry)?.toUpperCase().slice(0, 2) ?? null;

  const region = cleanStr(
    headers.get("cf-region") ??
      headers.get("cf-region-code") ??
      headers.get("x-vercel-ip-country-region") ??
      null,
  );
  const city = cleanStr(
    headers.get("cf-ipcity") ?? headers.get("x-vercel-ip-city") ?? null,
  );
  const latitude = cleanNum(
    headers.get("cf-iplatitude") ?? headers.get("x-vercel-ip-latitude") ?? null,
  );
  const longitude = cleanNum(
    headers.get("cf-iplongitude") ?? headers.get("x-vercel-ip-longitude") ?? null,
  );

  return {
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    region,
    city,
    latitude,
    longitude,
  };
}

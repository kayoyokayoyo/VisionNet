export const CHANNELS = [
  { value: "facebook", label: "Facebook" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "telegram", label: "Telegram" },
  { value: "tiktok", label: "TikTok" },
  { value: "instagram", label: "Instagram" },
  { value: "youtube", label: "YouTube" },
  { value: "other", label: "Autre" },
] as const;

export const AFFILIATION_SOURCES = [
  { slug: "facebook", label: "Facebook", dbChannel: "facebook" },
  { slug: "whatsapp", label: "WhatsApp", dbChannel: "whatsapp" },
  { slug: "instagram", label: "Instagram", dbChannel: "instagram" },
  { slug: "tiktok", label: "TikTok", dbChannel: "tiktok" },
  { slug: "telegram", label: "Telegram", dbChannel: "telegram" },
  { slug: "youtube", label: "YouTube", dbChannel: "youtube" },
  { slug: "x", label: "X (Twitter)", dbChannel: "other" },
  { slug: "linkedin", label: "LinkedIn", dbChannel: "other" },
  { slug: "snapchat", label: "Snapchat", dbChannel: "other" },
  { slug: "pinterest", label: "Pinterest", dbChannel: "other" },
  { slug: "threads", label: "Threads", dbChannel: "other" },
  { slug: "discord", label: "Discord", dbChannel: "other" },
  { slug: "reddit", label: "Reddit", dbChannel: "other" },
  { slug: "email", label: "Email / Newsletter", dbChannel: "other" },
  { slug: "google_seo", label: "Google / SEO", dbChannel: "other" },
  { slug: "google_ads", label: "Google Ads", dbChannel: "other" },
  { slug: "sms", label: "SMS", dbChannel: "other" },
  { slug: "website", label: "Site web / Blog", dbChannel: "other" },
  { slug: "partner", label: "Partenaire", dbChannel: "other" },
  { slug: "qr", label: "Événement / QR", dbChannel: "other" },
  { slug: "other", label: "Autre", dbChannel: "other" },
] as const;

export type SourceSlug = (typeof AFFILIATION_SOURCES)[number]["slug"];
export type Channel = (typeof CHANNELS)[number]["value"];

const SYSTEM_LABELS: Record<string, string> = { unknown: "Lien système", invalid: "Lien système" };
export const channelLabel = (c: string) =>
  AFFILIATION_SOURCES.find((x) => x.slug === c)?.label ??
  CHANNELS.find((x) => x.value === c)?.label ??
  SYSTEM_LABELS[c] ??
  c;

/** Resolves the UI source slug from a link's stored db channel + optional campaign hint. */
export function resolveSourceSlug(channel: string, campaign?: string | null): SourceSlug {
  if (channel !== "other" && CHANNELS.some((c) => c.value === channel)) {
    return channel as SourceSlug;
  }
  const c = (campaign ?? "").toLowerCase();
  if (c.startsWith("[")) {
    const end = c.indexOf("]");
    if (end > 1) {
      const tag = c.slice(1, end).trim();
      const byLabel = AFFILIATION_SOURCES.find((s) => s.label.toLowerCase() === tag || s.slug === tag);
      if (byLabel) return byLabel.slug;
    }
  }
  return "other";
}

export function formatCampaignForSource(sourceSlug: SourceSlug, rawCampaign: string): string | null {
  const cleaned = rawCampaign.replace(/^\[[^\]]+\]\s*/, "").trim();
  const src = AFFILIATION_SOURCES.find((s) => s.slug === sourceSlug);
  if (src && src.dbChannel === "other" && src.slug !== "other") {
    return cleaned ? `[${src.label}] ${cleaned}` : `[${src.label}]`;
  }
  return cleaned || null;
}

/** Direct affiliate link: the SaaS URL itself with ?vn_ref=<code> (no redirect). */
export function directLinkUrl(saasUrl: string, code: string, destinationPath?: string | null) {
  const u = destinationPath ? new URL(destinationPath, saasUrl) : new URL(saasUrl);
  if (code) u.searchParams.set("vn_ref", code);
  else u.searchParams.delete("vn_ref");
  return u.toString();
}

const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMQRSTUVWXYZ23456789";
export function generateCode(len = 7) {
  const a = crypto.getRandomValues(new Uint8Array(len));
  return [...a].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function conversionRate(signups: number, clicks: number) {
  if (clicks <= 0) return 0;
  return Math.min(100, Math.round((signups / clicks) * 1000) / 10);
}

export const CHANNELS = [
  { value: "facebook", label: "Facebook" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "telegram", label: "Telegram" },
  { value: "tiktok", label: "TikTok" },
  { value: "instagram", label: "Instagram" },
  { value: "youtube", label: "YouTube" },
  { value: "other", label: "Autre" },
] as const;
const SYSTEM_LABELS: Record<string, string> = { unknown: "Lien système", invalid: "Lien système" };
export type Channel = (typeof CHANNELS)[number]["value"];
export const channelLabel = (c: string) => CHANNELS.find((x) => x.value === c)?.label ?? SYSTEM_LABELS[c] ?? c;

/** Direct affiliate link: the SaaS URL itself with ?vn_ref=<code> (no redirect). */
export function directLinkUrl(saasUrl: string, code: string, destinationPath?: string | null) {
  const u = destinationPath ? new URL(destinationPath, saasUrl) : new URL(saasUrl);
  if (code) u.searchParams.set("vn_ref", code);
  else u.searchParams.delete("vn_ref");
  return u.toString();
}

const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generateCode(len = 7) {
  const a = crypto.getRandomValues(new Uint8Array(len));
  return [...a].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function conversionRate(signups: number, clicks: number) {
  if (clicks <= 0) return 0;
  return Math.min(100, Math.round((signups / clicks) * 1000) / 10);
}

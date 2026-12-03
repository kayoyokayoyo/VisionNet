// Server-only Telegram helpers. Bot token and chat id live encrypted in integrations.config_encrypted.
import { decrypt, encrypt } from "./crypto";
import { alertTypeFor, formatAlert, isAlertEnabled } from "@/lib/alerts";

export type TelegramConfig = {
  token: string;
  webhook_secret: string;
  bot_username?: string | undefined;
  chat_id?: number | undefined;
  chat_title?: string | undefined;
  link_code?: string | undefined;
  link_expires?: number | undefined;
  chat_mode?: boolean | undefined;
  chat_history?: { role: "user" | "model"; text: string }[] | undefined;
};

export const TELEGRAM_COMMANDS = [
  { command: "menu", description: "Afficher le menu principal VisionNet" },
  { command: "chat", description: "Activer le mode Assistant IA" },
  { command: "rapport", description: "Rapport par période (ex: /rapport 7j ou /rapport 2026-11-01 2026-11-30)" },
  { command: "stats", description: "Résumé rapide des statistiques" },
  { command: "blocages", description: "Voir les étapes de blocage" },
  { command: "stop", description: "Quitter le mode chat" },
];

export async function registerTelegramCommands(token: string) {
  await tgApi(token, "setMyCommands", { commands: TELEGRAM_COMMANDS }).catch(() => undefined);
}

export async function tgSendDocument(
  token: string,
  chatId: number,
  filename: string,
  content: Buffer | string,
  caption?: string,
  mimeType = "application/pdf",
) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  const payload = typeof content === "string" ? content : new Uint8Array(content);
  form.append("document", new Blob([payload], { type: mimeType }), filename);
  if (caption) {
    form.append("caption", caption);
    form.append("parse_mode", "HTML");
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
    method: "POST",
    body: form,
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!json.ok) throw new Error(json.description ?? "Telegram sendDocument failed");
}

type Db = any; // supabase client (admin or user)

export async function tgApi(token: string, method: string, body: unknown) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: any; description?: string };
  if (!json.ok) throw new Error(json.description ?? `Telegram ${method} failed`);
  return json.result;
}

export async function loadTelegram(db: Db): Promise<{ id: string; status: string; config: TelegramConfig } | null> {
  const { data } = await db.from("integrations").select("id, status, config_encrypted").eq("type", "telegram").maybeSingle();
  if (!data?.config_encrypted) return null;
  try {
    return { id: data.id, status: data.status, config: JSON.parse(await decrypt(data.config_encrypted)) };
  } catch {
    return null;
  }
}

export async function saveTelegram(db: Db, config: TelegramConfig, status: string) {
  const { data, error } = await db
    .from("integrations")
    .upsert({ type: "telegram", status, config_encrypted: await encrypt(JSON.stringify(config)) }, { onConflict: "type" })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/** Called after a new event is stored. Never throws: alerts must not break ingestion. */
export async function notifyEvent(
  db: Db,
  ev: { saas_id: string; event_type: string; external_user_id: string; step: string; link_id: string | null; metadata: Record<string, unknown> },
) {
  try {
    const tg = await loadTelegram(db);
    if (!tg || tg.status !== "active" || !tg.config.chat_id) return;
    let first = false;
    if (ev.event_type === "onboarding_step") {
      const { count } = await db.from("events").select("id", { count: "exact", head: true })
        .eq("saas_id", ev.saas_id).eq("external_user_id", ev.external_user_id).eq("event_type", "onboarding_step");
      first = count === 1;
    }
    const type = alertTypeFor(ev.event_type, { firstOnboardingStep: first, metadata: ev.metadata });
    if (!type) return;
    const { data: rules } = await db.from("alert_rules").select("saas_id, event_type, enabled").eq("integration_id", tg.id);
    if (!isAlertEnabled(rules ?? [], ev.saas_id, type)) return;
    const { data: saas } = await db.from("saas").select("name").eq("id", ev.saas_id).maybeSingle();
    let channel: string | null = null;
    if (ev.link_id) {
      const { data: link } = await db.from("tracking_links").select("channel").eq("id", ev.link_id).maybeSingle();
      const { channelLabel } = await import("@/lib/channels");
      channel = link ? channelLabel(link.channel) : null;
    }
    const meta = ev.metadata ?? {};
    const displayName =
      (typeof meta["name"] === "string" && meta["name"].trim()) ||
      (typeof meta["full_name"] === "string" && meta["full_name"].trim()) ||
      (typeof meta["user_name"] === "string" && meta["user_name"].trim()) ||
      (typeof meta["email"] === "string" && meta["email"].trim()) ||
      null;
    await tgApi(tg.config.token, "sendMessage", {
      chat_id: tg.config.chat_id,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      text: formatAlert({
        saas: saas?.name ?? "SaaS",
        type,
        channel,
        step: ev.step || null,
        userId: displayName ?? ev.external_user_id,
        at: new Date(),
      }),
    });
  } catch (e) {
    console.error("telegram notify failed", e instanceof Error ? e.message : e);
  }
}

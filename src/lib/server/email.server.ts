import nodemailer from "nodemailer";
import { decrypt, encrypt, randomToken } from "./crypto";
import { generateAnalyticalReport, type AiProvider } from "./report-generator";
import { loadTelegram, tgApi } from "./telegram.server";

export type ReportSchedule = "manual" | "daily" | "weekly" | "monthly";
export type ScheduleStatus = "active" | "paused" | "disabled";

export type EmailIntegrationConfig = {
  smtp_host: string;
  smtp_port: number;
  smtp_secure: boolean;
  smtp_user: string;
  smtp_pass: string;
  from_email: string;
  to_email: string; // comma-separated recipients supported
  ai_provider: AiProvider;
  ai_api_key?: string | undefined;
  ai_model?: string | undefined;
  schedule: ReportSchedule;
  schedule_status?: ScheduleStatus | undefined;
  timezone?: string | undefined;
  send_hour: number;
  weekday: number; // 1 = Monday .. 7 = Sunday
  period_days: number;
  saas_id: string; // "all" or uuid
  cron_secret: string;
  last_sent_at?: string | undefined;
  last_attempt_at?: string | undefined;
  last_error?: string | undefined;
  retry_count?: number | undefined;
  max_retries?: number | undefined;
};

type Db = any;

export async function loadEmailIntegration(
  db: Db,
): Promise<{ id: string; status: string; config: EmailIntegrationConfig } | null> {
  const { data } = await db
    .from("integrations")
    .select("id, status, config_encrypted")
    .eq("type", "email")
    .maybeSingle();
  if (!data?.config_encrypted) return null;
  try {
    return {
      id: data.id,
      status: data.status,
      config: JSON.parse(await decrypt(data.config_encrypted)),
    };
  } catch {
    return null;
  }
}

export async function saveEmailIntegration(
  db: Db,
  config: EmailIntegrationConfig,
  status = "active",
) {
  const payload: EmailIntegrationConfig = {
    ...config,
    timezone: config.timezone || "UTC",
    schedule_status: config.schedule_status || (config.schedule === "manual" ? "disabled" : "active"),
    max_retries: config.max_retries ?? 3,
    retry_count: config.retry_count ?? 0,
    cron_secret: config.cron_secret || randomToken(24).replace(/[^A-Za-z0-9_-]/g, ""),
  };
  const { data, error } = await db
    .from("integrations")
    .upsert(
      { type: "email", status, config_encrypted: await encrypt(JSON.stringify(payload)) },
      { onConflict: "type" },
    )
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { id: data.id as string, config: payload };
}

function createSmtpTransporter(opts: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}) {
  const useSecure = opts.port === 465 ? true : opts.port === 587 ? false : opts.secure;
  return nodemailer.createTransport({
    host: opts.host,
    port: opts.port,
    secure: useSecure,
    requireTLS: opts.port === 587,
    family: 4,
    auth: {
      user: opts.user,
      pass: opts.pass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  } as any);
}

function normalizeSmtpError(err: any): Error {
  const msg = String(err?.message || err);
  if (/535|BadCredentials|Username and Password not accepted/i.test(msg)) {
    return new Error(
      "Identifiants SMTP refusés : pour Gmail, utilisez un Mot de passe d'application Google (16 caractères), pas votre mot de passe habituel.",
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

export function parseRecipients(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.includes("@"));
}

/** Real SMTP handshake verification (no simulation). */
export async function testSmtpConnection(opts: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}) {
  const transporter = createSmtpTransporter(opts);
  try {
    await transporter.verify();
    return { ok: true as const };
  } catch (err: any) {
    throw normalizeSmtpError(err);
  }
}

export async function sendSmtpEmail(opts: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  attachmentFilename: string;
  attachmentBuffer: Buffer;
}) {
  const transporter = createSmtpTransporter(opts);
  const recipients = parseRecipients(opts.to);
  if (!recipients.length) {
    throw new Error("Aucun destinataire email valide");
  }

  try {
    await transporter.sendMail({
      from: opts.from,
      to: recipients.join(", "),
      subject: opts.subject,
      html: opts.html,
      attachments: [
        {
          filename: opts.attachmentFilename,
          content: opts.attachmentBuffer,
          contentType: "application/pdf",
        },
      ],
    });
  } catch (err: any) {
    throw normalizeSmtpError(err);
  }
}

/** Returns local calendar parts for a Date in the given IANA timezone (fallback UTC). */
function getZonedParts(date: Date, timeZone = "UTC") {
  let tz = timeZone || "UTC";
  try {
    Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    tz = "UTC";
  }
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wkMap: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  const hour = Number(get("hour"));
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    isoDay: wkMap[get("weekday")] ?? 1,
    hour: hour === 24 ? 0 : hour,
    tz,
  };
}

export function isReportDue(cfg: EmailIntegrationConfig, now = new Date()): boolean {
  if (cfg.schedule === "manual") return false;
  if (cfg.schedule_status && cfg.schedule_status !== "active") return false;

  const p = getZonedParts(now, cfg.timezone);
  if (p.hour < cfg.send_hour) return false;

  const lastMs = cfg.last_sent_at ? Date.parse(cfg.last_sent_at) : 0;
  const elapsedHours = lastMs ? (now.getTime() - lastMs) / 3600_000 : Infinity;

  if (cfg.schedule === "daily") return elapsedHours >= 20;
  if (cfg.schedule === "weekly") {
    return p.isoDay === cfg.weekday && elapsedHours >= 144;
  }
  if (cfg.schedule === "monthly") return p.day === 1 && elapsedHours >= 600;
  return false;
}

/** Computes the next scheduled UTC ISO timestamp respecting the configured timezone. */
export function computeNextRunAt(cfg: EmailIntegrationConfig, now = new Date()): string | null {
  if (cfg.schedule === "manual") return null;
  if (cfg.schedule_status && cfg.schedule_status !== "active") return null;

  // Step forward hour-by-hour up to 35 days to find the exact next due slot in the target timezone
  const cursor = new Date(now.getTime());
  cursor.setUTCMinutes(0, 0, 0);
  for (let i = 1; i <= 24 * 35; i++) {
    const candidate = new Date(cursor.getTime() + i * 3600_000);
    const p = getZonedParts(candidate, cfg.timezone);
    if (p.hour !== cfg.send_hour) continue;
    if (cfg.schedule === "daily") return candidate.toISOString();
    if (cfg.schedule === "weekly" && p.isoDay === cfg.weekday) return candidate.toISOString();
    if (cfg.schedule === "monthly" && p.day === 1) return candidate.toISOString();
  }
  return null;
}

async function notifyTelegramReportSent(
  db: Db,
  info: { saasName: string; periodDays: number; toEmail: string; source: "ai" | "system"; providerLabel?: string | undefined },
) {
  try {
    const tg = await loadTelegram(db);
    if (!tg || tg.status !== "active" || !tg.config.chat_id) return;
    const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const analysisMode = info.source === "ai" ? info.providerLabel ?? "Agent IA" : "Analyse système";
    const text = [
      "<b>Rapport analytique envoyé par email</b>",
      "",
      `<b>SaaS :</b> ${escHtml(info.saasName)}`,
      `<b>Période :</b> ${info.periodDays} jours`,
      `<b>Rédaction :</b> ${escHtml(analysisMode)}`,
      `<b>Destinataire :</b> ${escHtml(info.toEmail)}`,
    ].join("\n");
    await tgApi(tg.config.token, "sendMessage", {
      chat_id: tg.config.chat_id,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      text,
    });
  } catch (e) {
    console.error("telegram report notify failed", e instanceof Error ? e.message : e);
  }
}

export async function sendConfiguredReport(db: Db, cfg: EmailIntegrationConfig, actorUserId?: string) {
  const attemptAt = new Date().toISOString();
  const prevRetries = cfg.retry_count ?? 0;

  try {
    const report = await generateAnalyticalReport({
      db,
      saasId: cfg.saas_id || "all",
      periodDays: cfg.period_days || 7,
      ai: {
        provider: cfg.ai_provider ?? "none",
        apiKey: cfg.ai_api_key,
        model: cfg.ai_model,
      },
    });

    await sendSmtpEmail({
      host: cfg.smtp_host,
      port: cfg.smtp_port,
      secure: cfg.smtp_secure,
      user: cfg.smtp_user,
      pass: cfg.smtp_pass,
      from: cfg.from_email,
      to: cfg.to_email,
      subject: report.subject,
      html: report.emailHtml,
      attachmentFilename: report.pdfFilename,
      attachmentBuffer: report.pdfBuffer,
    });

    const sentAt = new Date().toISOString();
    await saveEmailIntegration(
      db,
      {
        ...cfg,
        last_sent_at: sentAt,
        last_attempt_at: attemptAt,
        last_error: undefined,
        retry_count: 0,
      },
      "active",
    );

    await notifyTelegramReportSent(db, {
      saasName: report.saasName,
      periodDays: report.periodDays,
      toEmail: cfg.to_email,
      source: report.insights.source,
      providerLabel: report.insights.providerLabel,
    });

    try {
      const { sendWebPushToAll } = await import("./webpush.server");
      await sendWebPushToAll(db, {
        title: "Rapport analytique envoyé",
        body: `${report.saasName} · Envoyé à ${cfg.to_email}`,
        url: "/integrations",
        tag: `vn-report-${Date.now()}`,
        incrementBadge: true,
      });
    } catch (e) {
      console.error("webpush report notify failed", e instanceof Error ? e.message : e);
    }

    await db.from("audit_logs").insert({
      user_id: actorUserId ?? null,
      action: "email.report_sent",
      details: {
        to: cfg.to_email,
        saas: report.saasName,
        saas_id: cfg.saas_id || "all",
        period_days: report.periodDays,
        subject: report.subject,
        ai_source: report.insights.source,
        sent_at: sentAt,
      },
    });

    return report;
  } catch (err: any) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await saveEmailIntegration(
      db,
      {
        ...cfg,
        last_attempt_at: attemptAt,
        last_error: errMsg,
        retry_count: prevRetries + 1,
      },
      "active",
    ).catch(() => undefined);

    await db.from("audit_logs").insert({
      user_id: actorUserId ?? null,
      action: "email.report_failed",
      details: {
        to: cfg.to_email,
        saas_id: cfg.saas_id || "all",
        period_days: cfg.period_days || 7,
        error: errMsg,
        retry_count: prevRetries + 1,
        attempted_at: attemptAt,
      },
    });

    throw err;
  }
}

import { decrypt, encrypt, randomToken } from "./crypto";
import { generateAnalyticalReport, type AiProvider } from "./report-generator";

export type ReportSchedule = "manual" | "daily" | "weekly" | "monthly";

export type EmailIntegrationConfig = {
  resend_api_key: string;
  from_email: string;
  to_email: string;
  ai_provider: AiProvider;
  ai_api_key?: string | undefined;
  ai_model?: string | undefined;
  schedule: ReportSchedule;
  send_hour: number;
  weekday: number; // 1 = Monday .. 7 = Sunday
  period_days: number;
  saas_id: string; // "all" or uuid
  cron_secret: string;
  last_sent_at?: string | undefined;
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
  const payload = {
    ...config,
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

export async function sendResendEmail(opts: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  attachmentFilename: string;
  attachmentHtml: string;
}) {
  const contentBase64 = Buffer.from(opts.attachmentHtml, "utf8").toString("base64");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `Bearer ${opts.apiKey}`,
    },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      from: opts.from,
      to: [opts.to],
      subject: opts.subject,
      html: opts.html,
      attachments: [
        {
          filename: opts.attachmentFilename,
          content: contentBase64,
        },
      ],
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok) {
    throw new Error(json.message ?? `Erreur Resend (${res.status})`);
  }
  return json;
}

export function isReportDue(cfg: EmailIntegrationConfig, now = new Date()): boolean {
  if (cfg.schedule === "manual") return false;
  const hour = now.getUTCHours();
  // Allow trigger at or after configured hour
  if (hour < cfg.send_hour) return false;

  const lastMs = cfg.last_sent_at ? Date.parse(cfg.last_sent_at) : 0;
  const elapsedHours = lastMs ? (now.getTime() - lastMs) / 3600_000 : Infinity;

  if (cfg.schedule === "daily") {
    return elapsedHours >= 20;
  }
  if (cfg.schedule === "weekly") {
    const isoDay = now.getUTCDay() === 0 ? 7 : now.getUTCDay();
    return isoDay === cfg.weekday && elapsedHours >= 144;
  }
  if (cfg.schedule === "monthly") {
    return now.getUTCDate() === 1 && elapsedHours >= 600;
  }
  return false;
}

export async function sendConfiguredReport(db: Db, cfg: EmailIntegrationConfig) {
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

  await sendResendEmail({
    apiKey: cfg.resend_api_key,
    from: cfg.from_email,
    to: cfg.to_email,
    subject: report.subject,
    html: report.emailHtml,
    attachmentFilename: report.attachmentFilename,
    attachmentHtml: report.attachmentHtml,
  });

  const updated: EmailIntegrationConfig = {
    ...cfg,
    last_sent_at: new Date().toISOString(),
  };
  await saveEmailIntegration(db, updated, "active");

  return report;
}

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const configSchema = z.object({
  smtpHost: z.string().trim().min(2).max(200),
  smtpPort: z.number().int().min(1).max(65535),
  smtpSecure: z.boolean(),
  smtpUser: z.string().trim().min(1).max(200),
  smtpPass: z.string().optional(),
  fromEmail: z.string().trim().min(3).max(200),
  toEmail: z.string().trim().min(3).max(600),
  aiProvider: z.enum(["none", "gemini", "openai", "lovable"]),
  aiApiKey: z.string().trim().optional(),
  aiModel: z.string().trim().max(120).optional(),
  schedule: z.enum(["manual", "daily", "weekly", "monthly"]),
  scheduleStatus: z.enum(["active", "paused", "disabled"]).optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  sendHour: z.number().int().min(0).max(23),
  weekday: z.number().int().min(1).max(7),
  periodDays: z.number().int().min(1).max(90),
  saasId: z.string().trim().min(1).max(64),
});

export const getEmailConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { computeNextRunAt, loadEmailIntegration } = await import("@/lib/server/email.server");
    const row = await loadEmailIntegration(context.supabase);
    if (!row) return { configured: false as const };
    const c = row.config;
    const scheduleStatus = c.schedule_status ?? (c.schedule === "manual" ? "disabled" : "active");
    return {
      configured: true as const,
      status: row.status,
      smtpHost: c.smtp_host ?? "",
      smtpPort: c.smtp_port ?? 587,
      smtpSecure: !!c.smtp_secure,
      smtpUser: c.smtp_user ?? "",
      hasSmtpPass: !!c.smtp_pass,
      fromEmail: c.from_email ?? "",
      toEmail: c.to_email ?? "",
      aiProvider: c.ai_provider ?? "none",
      hasAiKey: !!c.ai_api_key,
      aiModel: c.ai_model ?? "",
      schedule: c.schedule ?? "manual",
      scheduleStatus,
      timezone: c.timezone ?? "UTC",
      sendHour: c.send_hour ?? 8,
      weekday: c.weekday ?? 1,
      periodDays: c.period_days ?? 7,
      saasId: c.saas_id ?? "all",
      cronSecret: c.cron_secret,
      lastSentAt: c.last_sent_at ?? null,
      lastAttemptAt: c.last_attempt_at ?? null,
      lastError: c.last_error ?? null,
      retryCount: c.retry_count ?? 0,
      maxRetries: c.max_retries ?? 3,
      nextRunAt: computeNextRunAt({ ...c, schedule_status: scheduleStatus }),
    };
  });

export const saveEmailConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => configSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { computeNextRunAt, loadEmailIntegration, parseRecipients, saveEmailIntegration } =
      await import("@/lib/server/email.server");
    const existing = await loadEmailIntegration(context.supabase);
    const smtpPass = data.smtpPass?.trim() || existing?.config.smtp_pass || "";
    if (!smtpPass) {
      throw new Error("Mot de passe SMTP requis");
    }
    const recipients = parseRecipients(data.toEmail);
    if (!recipients.length) {
      throw new Error("Veuillez renseigner au moins une adresse email destinataire valide");
    }
    const aiKey = data.aiApiKey?.trim() || existing?.config.ai_api_key || undefined;
    const smtpSecure = data.smtpPort === 465 ? true : data.smtpPort === 587 ? false : data.smtpSecure;
    const scheduleStatus =
      data.schedule === "manual" ? "disabled" : (data.scheduleStatus ?? "active");

    const saved = await saveEmailIntegration(
      context.supabase,
      {
        smtp_host: data.smtpHost,
        smtp_port: data.smtpPort,
        smtp_secure: smtpSecure,
        smtp_user: data.smtpUser,
        smtp_pass: smtpPass,
        from_email: data.fromEmail,
        to_email: recipients.join(", "),
        ai_provider: data.aiProvider,
        ai_api_key: aiKey,
        ai_model: data.aiModel?.trim() || undefined,
        schedule: data.schedule,
        schedule_status: scheduleStatus,
        timezone: data.timezone || "UTC",
        send_hour: data.sendHour,
        weekday: data.weekday,
        period_days: data.periodDays,
        saas_id: data.saasId,
        cron_secret: existing?.config.cron_secret ?? "",
        last_sent_at: existing?.config.last_sent_at,
        last_attempt_at: existing?.config.last_attempt_at,
        last_error: undefined,
        retry_count: 0,
        max_retries: existing?.config.max_retries ?? 3,
      },
      "active",
    );

    await context.supabase.from("audit_logs").insert({
      user_id: context.userId,
      action: "email.config_saved",
      details: {
        smtp_host: data.smtpHost,
        schedule: data.schedule,
        schedule_status: scheduleStatus,
        timezone: data.timezone || "UTC",
        ai_provider: data.aiProvider,
      },
    });

    return {
      ok: true,
      cronSecret: saved.config.cron_secret,
      nextRunAt: computeNextRunAt(saved.config),
    };
  });

export const verifySmtpConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        smtpHost: z.string().trim().min(2).max(200).optional(),
        smtpPort: z.number().int().min(1).max(65535).optional(),
        smtpSecure: z.boolean().optional(),
        smtpUser: z.string().trim().min(1).max(200).optional(),
        smtpPass: z.string().optional(),
      })
      .optional()
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { loadEmailIntegration, testSmtpConnection } = await import("@/lib/server/email.server");
    const existing = await loadEmailIntegration(context.supabase);
    const host = data?.smtpHost || existing?.config.smtp_host || "";
    const port = data?.smtpPort || existing?.config.smtp_port || 587;
    const secure = data?.smtpSecure ?? existing?.config.smtp_secure ?? false;
    const user = data?.smtpUser || existing?.config.smtp_user || "";
    const pass = data?.smtpPass?.trim() || existing?.config.smtp_pass || "";

    if (!host || !user || !pass) {
      throw new Error("Renseignez l'hôte, l'utilisateur et le mot de passe SMTP avant le test.");
    }
    await testSmtpConnection({ host, port, secure, user, pass });
    await context.supabase.from("audit_logs").insert({
      user_id: context.userId,
      action: "email.smtp_verified",
      details: { smtp_host: host, smtp_port: port },
    });
    return { ok: true as const };
  });

export const setEmailScheduleStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ status: z.enum(["active", "paused", "disabled"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { computeNextRunAt, loadEmailIntegration, saveEmailIntegration } =
      await import("@/lib/server/email.server");
    const existing = await loadEmailIntegration(context.supabase);
    if (!existing) throw new Error("Configuration Email introuvable");
    if (data.status === "active" && existing.config.schedule === "manual") {
      throw new Error("Choisissez une fréquence quotidienne, hebdomadaire ou mensuelle.");
    }
    const saved = await saveEmailIntegration(
      context.supabase,
      {
        ...existing.config,
        schedule_status: data.status,
        retry_count: data.status === "active" ? 0 : existing.config.retry_count,
      },
      "active",
    );
    await context.supabase.from("audit_logs").insert({
      user_id: context.userId,
      action: "email.schedule_status_changed",
      details: { status: data.status },
    });
    return { ok: true, status: data.status, nextRunAt: computeNextRunAt(saved.config) };
  });

export type ReportHistoryItem = {
  id: string;
  action: "email.report_sent" | "email.report_failed";
  createdAt: string;
  to: string;
  saas: string;
  saasId: string;
  periodDays: number;
  subject: string | null;
  aiSource: string | null;
  error: string | null;
  retryCount: number | null;
};

export const getEmailReportHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ReportHistoryItem[]> => {
    const { data, error } = await context.supabase
      .from("audit_logs")
      .select("id, action, details, created_at")
      .in("action", ["email.report_sent", "email.report_failed"])
      .order("created_at", { ascending: false })
      .limit(20);
    if (error || !data) return [];
    return data.map((row: any) => {
      const det = (row.details ?? {}) as Record<string, unknown>;
      return {
        id: row.id as string,
        action: row.action as "email.report_sent" | "email.report_failed",
        createdAt: row.created_at as string,
        to: typeof det["to"] === "string" ? det["to"] : "",
        saas: typeof det["saas"] === "string" ? det["saas"] : "Tous les SaaS",
        saasId: typeof det["saas_id"] === "string" ? det["saas_id"] : "all",
        periodDays: typeof det["period_days"] === "number" ? det["period_days"] : 7,
        subject: typeof det["subject"] === "string" ? det["subject"] : null,
        aiSource: typeof det["ai_source"] === "string" ? det["ai_source"] : null,
        error: typeof det["error"] === "string" ? det["error"] : null,
        retryCount: typeof det["retry_count"] === "number" ? det["retry_count"] : null,
      };
    });
  });

export const sendReportNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { loadEmailIntegration, sendConfiguredReport } = await import("@/lib/server/email.server");
    const existing = await loadEmailIntegration(context.supabase);
    if (!existing?.config.smtp_host || !existing.config.smtp_pass || !existing.config.to_email) {
      throw new Error("Configurez et enregistrez d'abord le serveur SMTP");
    }
    const report = await sendConfiguredReport(context.supabase, existing.config, context.userId);
    return {
      ok: true,
      subject: report.subject,
      saasName: report.saasName,
      toEmail: existing.config.to_email,
      aiSource: report.insights.source,
    };
  });

export const generateReportPreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ saasId: z.string().min(1), periodDays: z.number().int().min(1).max(90) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { loadEmailIntegration } = await import("@/lib/server/email.server");
    const { generateAnalyticalReport } = await import("@/lib/server/report-generator");
    const existing = await loadEmailIntegration(context.supabase);
    const report = await generateAnalyticalReport({
      db: context.supabase,
      saasId: data.saasId,
      periodDays: data.periodDays,
      ai: {
        provider: existing?.config.ai_provider ?? "none",
        apiKey: existing?.config.ai_api_key,
        model: existing?.config.ai_model,
      },
    });
    return {
      subject: report.subject,
      filename: report.pdfFilename,
      pdfBase64: report.pdfBuffer.toString("base64"),
      insights: report.insights,
    };
  });

export const disconnectEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await context.supabase.from("integrations").delete().eq("type", "email");
    await context.supabase.from("audit_logs").insert({
      user_id: context.userId,
      action: "email.disconnect",
      details: {},
    });
    return { ok: true };
  });


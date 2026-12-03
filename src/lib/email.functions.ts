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
  toEmail: z.string().trim().email().max(200),
  aiProvider: z.enum(["none", "gemini", "openai", "lovable"]),
  aiApiKey: z.string().trim().optional(),
  aiModel: z.string().trim().max(120).optional(),
  schedule: z.enum(["manual", "daily", "weekly", "monthly"]),
  sendHour: z.number().int().min(0).max(23),
  weekday: z.number().int().min(1).max(7),
  periodDays: z.number().int().min(1).max(90),
  saasId: z.string().trim().min(1).max(64),
});

export const getEmailConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { loadEmailIntegration } = await import("@/lib/server/email.server");
    const row = await loadEmailIntegration(context.supabase);
    if (!row) return { configured: false as const };
    const c = row.config;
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
      sendHour: c.send_hour ?? 8,
      weekday: c.weekday ?? 1,
      periodDays: c.period_days ?? 7,
      saasId: c.saas_id ?? "all",
      cronSecret: c.cron_secret,
      lastSentAt: c.last_sent_at ?? null,
    };
  });

export const saveEmailConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => configSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { loadEmailIntegration, saveEmailIntegration } = await import("@/lib/server/email.server");
    const existing = await loadEmailIntegration(context.supabase);
    const smtpPass = data.smtpPass?.trim() || existing?.config.smtp_pass || "";
    if (!smtpPass) {
      throw new Error("Mot de passe SMTP requis");
    }
    const aiKey = data.aiApiKey?.trim() || existing?.config.ai_api_key || undefined;

    const smtpSecure = data.smtpPort === 465 ? true : data.smtpPort === 587 ? false : data.smtpSecure;

    const saved = await saveEmailIntegration(
      context.supabase,
      {
        smtp_host: data.smtpHost,
        smtp_port: data.smtpPort,
        smtp_secure: smtpSecure,
        smtp_user: data.smtpUser,
        smtp_pass: smtpPass,
        from_email: data.fromEmail,
        to_email: data.toEmail,
        ai_provider: data.aiProvider,
        ai_api_key: aiKey,
        ai_model: data.aiModel?.trim() || undefined,
        schedule: data.schedule,
        send_hour: data.sendHour,
        weekday: data.weekday,
        period_days: data.periodDays,
        saas_id: data.saasId,
        cron_secret: existing?.config.cron_secret ?? "",
        last_sent_at: existing?.config.last_sent_at,
      },
      "active",
    );

    await context.supabase.from("audit_logs").insert({
      user_id: context.userId,
      action: "email.config_saved",
      details: { smtp_host: data.smtpHost, schedule: data.schedule, ai_provider: data.aiProvider },
    });

    return { ok: true, cronSecret: saved.config.cron_secret };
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

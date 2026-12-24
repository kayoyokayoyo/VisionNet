import { createFileRoute } from "@tanstack/react-router";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function handleCron(request: Request) {
  const url = new URL(request.url);
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  const token = bearer || url.searchParams.get("token")?.trim() || "";
  const force = url.searchParams.get("force") === "1";

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { safeEqual } = await import("@/lib/server/crypto");
  const { isReportDue, loadEmailIntegration, sendConfiguredReport } = await import("@/lib/server/email.server");

  const existing = await loadEmailIntegration(supabaseAdmin);
  if (!existing || existing.status !== "active") {
    return json(404, { ok: false, error: "email_not_configured" });
  }

  const expected = existing.config.cron_secret || process.env["CRON_SECRET"] || "";
  if (!token || !expected || !safeEqual(token, expected)) {
    return json(401, { ok: false, error: "unauthorized" });
  }

  const cfg = existing.config;
  if (!force && cfg.schedule_status && cfg.schedule_status !== "active") {
    return json(200, { ok: true, skipped: true, reason: `schedule_${cfg.schedule_status}` });
  }

  const maxRetries = cfg.max_retries ?? 3;
  const retryCount = cfg.retry_count ?? 0;
  if (!force && retryCount >= maxRetries) {
    return json(200, { ok: true, skipped: true, reason: "max_retries_reached", retryCount, maxRetries });
  }

  const { computeNextRunAt } = await import("@/lib/server/email.server");
  if (!force && !isReportDue(cfg)) {
    return json(200, {
      ok: true,
      skipped: true,
      reason: "not_due_yet",
      schedule: cfg.schedule,
      timezone: cfg.timezone ?? "UTC",
      nextRunAt: computeNextRunAt(cfg),
    });
  }

  try {
    const report = await sendConfiguredReport(supabaseAdmin, cfg);
    return json(200, {
      ok: true,
      sent: true,
      subject: report.subject,
      aiSource: report.insights.source,
      nextRunAt: computeNextRunAt({ ...cfg, last_sent_at: new Date().toISOString(), retry_count: 0 }),
    });
  } catch (err: any) {
    return json(500, {
      ok: false,
      error: err instanceof Error ? err.message : "send_failed",
      retryCount: retryCount + 1,
      maxRetries,
    });
  }
}

export const Route = createFileRoute("/api/public/cron-reports")({
  server: {
    handlers: {
      GET: async ({ request }) => handleCron(request),
      POST: async ({ request }) => handleCron(request),
    },
  },
});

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

  if (!force && !isReportDue(existing.config)) {
    return json(200, { ok: true, skipped: true, reason: "not_due_yet", schedule: existing.config.schedule });
  }

  const report = await sendConfiguredReport(supabaseAdmin, existing.config);
  return json(200, {
    ok: true,
    sent: true,
    subject: report.subject,
    aiSource: report.insights.source,
  });
}

export const Route = createFileRoute("/api/public/cron-reports")({
  server: {
    handlers: {
      GET: async ({ request }) => handleCron(request),
      POST: async ({ request }) => handleCron(request),
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

// Server-to-server events from a SaaS.
// Auth headers: x-site-id + x-timestamp + x-signature = HMAC-SHA256(VN_WEBHOOK_SECRET, "<x-timestamp>.<body>")
const RATE_LIMIT_PER_MIN = 120;

const eventSchema = z.object({
  event_type: z.enum(["signup", "onboarding_step", "activation", "subscription_activated", "subscription_cancelled"]),
  external_user_id: z.string().trim().min(1).max(200),
  ref_code: z.string().trim().max(32).optional().nullable(),
  vn_ref: z.string().trim().max(32).optional().nullable(),
  visitor_id: z.string().trim().max(100).optional().nullable(),
  step: z.string().trim().max(100).optional().nullable(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-site-id, x-timestamp, x-signature",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });

export const Route = createFileRoute("/api/public/ingest-event")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: cors }),
      POST: async ({ request }) => {
        const siteId = request.headers.get("x-site-id")?.trim();
        const headerTs = request.headers.get("x-timestamp")?.trim();
        const signature = request.headers.get("x-signature")?.replace(/^sha256=/, "").toLowerCase();
        if (!siteId) return json(401, { error: "missing_credentials" });
        if (!headerTs) return json(401, { error: "missing_timestamp" });
        if (!signature) return json(401, { error: "missing_signature" });

        const raw = await request.text();
        if (raw.length > 32_000) return json(413, { error: "payload_too_large" });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { decrypt, hmacHex, safeEqual } = await import("@/lib/server/crypto");
        const { resolveLink, recordError } = await import("@/lib/server/attribution.server");
        const { signedPayload, parseTimestamp, freshTimestamp } = await import("@/lib/server/ingest-rules");

        const { data: saas } = await supabaseAdmin
          .from("saas")
          .select("id, webhook_secret_encrypted")
          .eq("site_id", siteId)
          .maybeSingle();
        if (!saas?.webhook_secret_encrypted) return json(401, { error: "unknown_site" });

        const { data: allowed } = await supabaseAdmin.rpc("bump_rate_limit", { _saas_id: saas.id, _limit: RATE_LIMIT_PER_MIN });
        if (allowed === false) return json(429, { error: "rate_limited" });

        const secret = await decrypt(saas.webhook_secret_encrypted);
        if (!safeEqual(await hmacHex(secret, signedPayload(raw, headerTs)), signature)) {
          await recordError(supabaseAdmin, saas.id, "Signature HMAC invalide (x-signature)");
          return json(401, { error: "invalid_signature" });
        }

        let p: z.infer<typeof eventSchema>;
        try {
          p = eventSchema.parse(JSON.parse(raw));
        } catch (e) {
          await recordError(supabaseAdmin, saas.id, "Contenu de l'événement invalide");
          return json(400, { error: "invalid_payload", details: e instanceof z.ZodError ? e.issues : undefined });
        }

        const ts = parseTimestamp(headerTs);
        if (!freshTimestamp(ts)) {
          await recordError(supabaseAdmin, saas.id, "Horodatage trop ancien ou absent (plus de 5 minutes d'écart)");
          return json(401, { error: "stale_timestamp" });
        }

        const ref = p.vn_ref || p.ref_code || null;
        const linkId = await resolveLink(supabaseAdmin, saas.id, { ref, visitorId: p.visitor_id ?? null, externalUserId: p.external_user_id });

        const { data: inserted, error } = await supabaseAdmin
          .from("events")
          .upsert(
            {
              saas_id: saas.id,
              link_id: linkId,
              ref_code: ref,
              event_type: p.event_type,
              external_user_id: p.external_user_id,
              visitor_id: p.visitor_id ?? null,
              step: p.step ?? "",
              metadata: { ...(p.metadata ?? {}), source: "server" } as never,
            },
            { onConflict: "saas_id,event_type,external_user_id,step", ignoreDuplicates: true },
          )
          .select("id");
        if (error) return json(500, { error: "storage_error" });

        const isTest = !!(p.metadata?.["vn_test"] || p.metadata?.["sandbox_test"]);
        const nowIso = new Date().toISOString();
        if (!isTest) {
          await supabaseAdmin
            .from("saas")
            .update({ last_event_at: nowIso, last_server_event_at: nowIso, last_error: null, last_error_at: null })
            .eq("id", saas.id);
        }
        const duplicate = !inserted || inserted.length === 0;
        if (!duplicate && !isTest) {
          const [{ notifyEvent }, { notifyWebPushEvent }] = await Promise.all([
            import("@/lib/server/telegram.server"),
            import("@/lib/server/webpush.server"),
          ]);
          const evPayload = {
            saas_id: saas.id,
            event_type: p.event_type,
            external_user_id: p.external_user_id,
            step: p.step ?? "",
            link_id: linkId,
            metadata: p.metadata ?? {},
          };
          await Promise.all([
            notifyEvent(supabaseAdmin, evPayload),
            notifyWebPushEvent(supabaseAdmin, evPayload),
          ]);
        }
        return json(duplicate ? 200 : 201, { ok: true, duplicate, linked: !!linkId, test: isTest });
      },
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

// Server-to-server events from a SaaS. Two accepted auth formats:
// - new: x-site-id + x-timestamp + x-signature = HMAC(secret, "<x-timestamp>.<body>")
// - legacy: x-api-key + x-signature = HMAC(secret, body), timestamp in the body (kept for already-connected SaaS)
const RATE_LIMIT_PER_MIN = 120;

const eventSchema = z.object({
  event_type: z.enum(["signup", "onboarding_step", "activation", "subscription_activated", "subscription_cancelled"]),
  external_user_id: z.string().trim().min(1).max(200),
  ref_code: z.string().trim().max(32).optional().nullable(),
  vn_ref: z.string().trim().max(32).optional().nullable(),
  visitor_id: z.string().trim().max(100).optional().nullable(),
  step: z.string().trim().max(100).optional().nullable(),
  timestamp: z.union([z.number(), z.string()]).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-api-key, x-site-id, x-timestamp, x-signature",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });

export const Route = createFileRoute("/api/public/ingest-event")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: cors }),
      POST: async ({ request }) => {
        const siteId = request.headers.get("x-site-id");
        const apiKey = request.headers.get("x-api-key");
        const headerTs = request.headers.get("x-timestamp");
        const signature = request.headers.get("x-signature")?.replace(/^sha256=/, "").toLowerCase();
        const mode: "site" | "legacy" | null = siteId ? "site" : apiKey ? "legacy" : null;
        if (!mode) return json(401, { error: "missing_credentials" });
        if (!signature) return json(401, { error: "missing_signature" });
        if (mode === "site" && !headerTs) return json(401, { error: "missing_timestamp" });

        const raw = await request.text();
        if (raw.length > 32_000) return json(413, { error: "payload_too_large" });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { pepperedHash, decrypt, hmacHex, safeEqual } = await import("@/lib/server/crypto");
        const { resolveLink, recordError } = await import("@/lib/server/attribution.server");
        const { signedPayload, parseTimestamp, freshTimestamp } = await import("@/lib/server/ingest-rules");

        const q = supabaseAdmin.from("saas").select("id, webhook_secret_encrypted");
        const { data: saas } = mode === "site"
          ? await q.eq("site_id", siteId!).maybeSingle()
          : await q.eq("api_key_hash", await pepperedHash(apiKey!)).maybeSingle();
        if (!saas?.webhook_secret_encrypted) return json(401, { error: mode === "site" ? "unknown_site" : "invalid_api_key" });

        const { data: allowed } = await supabaseAdmin.rpc("bump_rate_limit", { _saas_id: saas.id, _limit: RATE_LIMIT_PER_MIN });
        if (allowed === false) return json(429, { error: "rate_limited" });

        const secret = await decrypt(saas.webhook_secret_encrypted);
        if (!safeEqual(await hmacHex(secret, signedPayload(mode, raw, headerTs)), signature)) {
          await recordError(supabaseAdmin, saas.id, `Signature invalide (${mode === "site" ? "x-site-id" : "x-api-key"})`);
          return json(401, { error: "invalid_signature" });
        }

        let p: z.infer<typeof eventSchema>;
        try {
          p = eventSchema.parse(JSON.parse(raw));
        } catch (e) {
          await recordError(supabaseAdmin, saas.id, "Contenu de l'événement invalide");
          return json(400, { error: "invalid_payload", details: e instanceof z.ZodError ? e.issues : undefined });
        }

        const ts = parseTimestamp(mode === "site" ? headerTs : p.timestamp);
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

        const nowIso = new Date().toISOString();
        await supabaseAdmin
          .from("saas")
          .update({ last_event_at: nowIso, last_server_event_at: nowIso, last_error: null, last_error_at: null })
          .eq("id", saas.id);
        const duplicate = !inserted || inserted.length === 0;
        if (!duplicate && !p.metadata?.["vn_test"]) {
          const { notifyEvent } = await import("@/lib/server/telegram.server");
          await notifyEvent(supabaseAdmin, {
            saas_id: saas.id, event_type: p.event_type, external_user_id: p.external_user_id,
            step: p.step ?? "", link_id: linkId, metadata: p.metadata ?? {},
          });
        }
        return json(duplicate ? 200 : 201, { ok: true, duplicate, linked: !!linkId, format: mode });
      },
    },
  },
});

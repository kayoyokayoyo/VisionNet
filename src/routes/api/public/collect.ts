import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

// Public browser collection used by /tracker.js. Authenticated by site_id + public key and the request Origin.
// Revenue events are refused here: they must come signed from the SaaS server (/api/public/ingest-event).
const IP_LIMIT_PER_MIN = 300;

const bodySchema = z.object({
  site_id: z.string().trim().min(1).max(64),
  key: z.string().trim().min(1).max(128),
  event: z.string().max(64),
  visitor_id: z.string().trim().min(1).max(100),
  vn_ref: z.string().trim().max(32).regex(/^[A-Za-z0-9_-]*$/).optional().nullable(),
  url: z.string().max(2000).optional().nullable(),
  referrer: z.string().max(2000).optional().nullable(),
  data: z.record(z.string(), z.unknown()).optional(),
});

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });

export const Route = createFileRoute("/api/public/collect")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: cors }),
      POST: async ({ request }) => {
        const raw = await request.text();
        if (raw.length > 16_000) return json(413, { error: "payload_too_large" });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { pepperedHash } = await import("@/lib/server/crypto");
        const { resolveLink, recordError } = await import("@/lib/server/attribution.server");
        const { checkBrowserEvent, sameSite } = await import("@/lib/server/ingest-rules");

        const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
        const ipHash = ip ? await pepperedHash(ip) : "noip";
        const { data: allowed } = await supabaseAdmin.rpc("bump_key_rate_limit", { _key: `collect:${ipHash}`, _limit: IP_LIMIT_PER_MIN });
        if (allowed === false) return json(429, { error: "rate_limited" });

        let p: z.infer<typeof bodySchema>;
        try { p = bodySchema.parse(JSON.parse(raw)); } catch { return json(400, { error: "invalid_payload" }); }

        const { data: saas } = await supabaseAdmin.from("saas").select("id, url, public_key, first_visit_at").eq("site_id", p.site_id).maybeSingle();
        if (!saas) return json(401, { error: "unknown_site" });
        if (saas.public_key !== p.key) { await recordError(supabaseAdmin, saas.id, "Clé publique invalide (collecte)"); return json(401, { error: "invalid_public_key" }); }

        const origin = request.headers.get("origin") ?? (request.headers.get("referer") ? new URL(request.headers.get("referer")!).origin : null);
        if (!origin || !sameSite(origin, saas.url)) {
          await recordError(supabaseAdmin, saas.id, `Origine refusée : ${origin ?? "aucune"}`);
          return json(403, { error: "origin_not_allowed" });
        }

        const check = checkBrowserEvent(p.event);
        if (!check.ok) {
          if (check.error === "revenue_event_server_only") await recordError(supabaseAdmin, saas.id, `Événement de revenu refusé depuis le navigateur (${p.event})`);
          return json(check.status, { error: check.error });
        }

        const userId = typeof p.data?.["user_id"] === "string" ? String(p.data["user_id"]).slice(0, 200) : null;
        const userName = typeof p.data?.["name"] === "string" && p.data["name"].trim() ? String(p.data["name"]).trim().slice(0, 120) : null;
        const linkId = await resolveLink(supabaseAdmin, saas.id, { ref: p.vn_ref || null, visitorId: p.visitor_id, externalUserId: userId });
        const now = new Date();
        // One visit per visitor per link per hour; signup/activation once per user (+ step).
        const step = check.event === "visit"
          ? `${now.toISOString().slice(0, 13)}:${linkId ?? "sys"}`
          : typeof p.data?.["step"] === "string" ? String(p.data["step"]).slice(0, 100) : "";
        const { extractGeoHeaders, extractPath, parseUserAgent } = await import("@/lib/user-agent");
        const ua = parseUserAgent(request.headers.get("user-agent"));
        const geo = extractGeoHeaders(request.headers);
        const pagePath = extractPath(p.url);
        const metadata: Record<string, unknown> = {
          url: p.url ?? null,
          page_path: pagePath,
          referrer: p.referrer ?? null,
          ...(userName ? { name: userName } : {}),
          source: "tracker",
          ...(ua.deviceType !== "unknown" ? { device_type: ua.deviceType } : {}),
          ...(ua.os !== "Inconnu" ? { os: ua.os } : {}),
          ...(ua.browser !== "Inconnu" ? { browser: ua.browser } : {}),
          ...(geo.country ? { country: geo.country } : {}),
          ...(geo.region ? { region: geo.region } : {}),
          ...(geo.city ? { city: geo.city } : {}),
          ...(geo.latitude !== null ? { latitude: geo.latitude } : {}),
          ...(geo.longitude !== null ? { longitude: geo.longitude } : {}),
        };
        const { error } = await supabaseAdmin.from("events").upsert(
          {
            saas_id: saas.id, link_id: linkId, ref_code: p.vn_ref || null, event_type: check.event,
            external_user_id: check.event === "visit" ? p.visitor_id : userId ?? p.visitor_id,
            visitor_id: p.visitor_id, step,
            metadata: metadata as never,
          },
          { onConflict: "saas_id,event_type,external_user_id,step", ignoreDuplicates: true },
        );
        if (error) return json(500, { error: "storage_error" });
        await supabaseAdmin.from("saas").update({ last_visit_at: now.toISOString(), ...(saas.first_visit_at ? {} : { first_visit_at: now.toISOString() }) }).eq("id", saas.id);
        return json(202, { ok: true });
      },
    },
  },
});

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const idInput = z.object({ id: z.string().uuid() });

/** "Re-vérifier": loads the SaaS home page and checks the VisionNet tracker is installed with this site id. */
export const verifySaasInstall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const { data: saas, error } = await context.supabase.from("saas").select("id, url, site_id").eq("id", data.id).single();
    if (error) throw new Error(error.message);
    try {
      const res = await fetch(saas.url, { headers: { "user-agent": "VisionNet-Verifier/1.0" }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return { reachable: false, trackerFound: false, siteIdMatches: false, message: `Le site répond ${res.status}` };
      const html = (await res.text()).slice(0, 500_000);
      const trackerFound = /tracker\.js/.test(html);
      const siteIdMatches = !!saas.site_id && html.includes(saas.site_id);
      return {
        reachable: true, trackerFound, siteIdMatches,
        message: !trackerFound ? "Script de suivi introuvable sur la page d'accueil (il peut être ajouté par JavaScript : vérifiez avec une vraie visite)"
          : !siteIdMatches ? "Script trouvé, mais avec un autre site_id" : "Script de suivi installé",
      };
    } catch {
      return { reachable: false, trackerFound: false, siteIdMatches: false, message: "Site injoignable" };
    }
  });

/** "Envoyer un événement test": sends a real signed event (x-site-id format) to the public endpoint, then removes it. */
export const sendTestEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const { data: saas, error } = await context.supabase.from("saas").select("id, site_id").eq("id", data.id).single();
    if (error) throw new Error(error.message);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { decrypt, hmacHex } = await import("@/lib/server/crypto");
    const { getRequest } = await import("@tanstack/react-start/server");
    const { data: row } = await supabaseAdmin.from("saas").select("webhook_secret_encrypted").eq("id", saas.id).single();
    if (!row?.webhook_secret_encrypted || !saas.site_id) return { ok: false, status: 0, message: "Clés manquantes : régénérez-les" };

    const externalId = `vn_test_${Date.now()}`;
    const body = JSON.stringify({ event_type: "signup", external_user_id: externalId, metadata: { vn_test: true } });
    const ts = String(Date.now());
    const sig = await hmacHex(await decrypt(row.webhook_secret_encrypted), `${ts}.${body}`);
    const origin = new URL(getRequest().url).origin;
    let status = 0; let text = "";
    try {
      const res = await fetch(`${origin}/api/public/ingest-event`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-site-id": saas.site_id, "x-timestamp": ts, "x-signature": `sha256=${sig}` },
        body,
      });
      status = res.status; text = await res.text();
    } catch {
      return { ok: false, status: 0, message: "Adresse de réception injoignable" };
    }
    // The test must not count in the stats.
    await supabaseAdmin.from("events").delete().eq("saas_id", saas.id).eq("external_user_id", externalId);
    const ok = status === 201 || status === 200;
    return { ok, status, message: ok ? "Événement test reçu et vérifié" : `Refusé (${status}) ${text.slice(0, 120)}` };
  });

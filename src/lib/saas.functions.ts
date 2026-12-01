import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const saasInput = z.object({
  name: z.string().trim().min(1).max(80),
  url: z.string().trim().url().max(500),
  logo_url: z.string().trim().max(1_000_000).optional().or(z.literal("")),
});

async function makeCredentials() {
  const { randomToken, encrypt } = await import("@/lib/server/crypto");
  const webhookSecret = `whsec_${randomToken(32)}`;
  return {
    webhookSecret,
    row: {
      webhook_secret_encrypted: await encrypt(webhookSecret),
    },
  };
}

export const createSaas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => saasInput.parse(d))
  .handler(async ({ data, context }) => {
    const creds = await makeCredentials();
    const { data: row, error } = await context.supabase
      .from("saas")
      .insert({ name: data.name, url: data.url, logo_url: data.logo_url || null, ...creds.row })
      .select("id, name, site_id, public_key")
      .single();
    if (error) throw new Error(error.message);
    await context.supabase.from("audit_logs").insert({ user_id: context.userId, action: "saas.create", details: { saas_id: row.id, name: row.name } });
    return { id: row.id, webhookSecret: creds.webhookSecret, siteId: row.site_id ?? "", publicKey: row.public_key ?? "" };
  });

export const regenerateSaasCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const creds = await makeCredentials();
    const { data: row, error } = await context.supabase.from("saas").update(creds.row).eq("id", data.id).select("site_id, public_key").single();
    if (error) throw new Error(error.message);
    await context.supabase.from("audit_logs").insert({ user_id: context.userId, action: "saas.regenerate_keys", details: { saas_id: data.id } });
    return { webhookSecret: creds.webhookSecret, siteId: row.site_id ?? "", publicKey: row.public_key ?? "" };
  });

export const updateSaas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => saasInput.extend({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("saas")
      .update({ name: data.name, url: data.url, logo_url: data.logo_url || null })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    await context.supabase.from("audit_logs").insert({ user_id: context.userId, action: "saas.update", details: { saas_id: data.id, name: data.name, url: data.url } });
    return { ok: true };
  });

export const clearSaasError = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("saas")
      .update({ last_error: null, last_error_at: null })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteSaas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("saas").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    await context.supabase.from("audit_logs").insert({ user_id: context.userId, action: "saas.delete", details: { saas_id: data.id } });
    return { ok: true };
  });

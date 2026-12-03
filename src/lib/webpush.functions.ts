import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(16).max(512),
    auth: z.string().min(8).max(256),
  }),
  userAgent: z.string().max(300).optional(),
});

export const getVapidPublicKey = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { ensureWebPushConfig } = await import("@/lib/server/webpush.server");
    const cfg = await ensureWebPushConfig(context.supabase);
    return {
      publicKey: cfg.publicKey,
      subscriptionsCount: cfg.subscriptions.length,
    };
  });

export const subscribeWebPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => subscriptionSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { upsertPushSubscription } = await import("@/lib/server/webpush.server");
    const count = await upsertPushSubscription(context.supabase, {
      endpoint: data.endpoint,
      keys: data.keys,
      userAgent: data.userAgent,
      createdAt: new Date().toISOString(),
    });
    return { ok: true, subscriptionsCount: count };
  });

export const unsubscribeWebPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ endpoint: z.string().url() }).parse(d))
  .handler(async ({ data, context }) => {
    const { removePushSubscription } = await import("@/lib/server/webpush.server");
    await removePushSubscription(context.supabase, data.endpoint);
    return { ok: true };
  });

export const clearWebPushBadge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { resetWebPushBadge } = await import("@/lib/server/webpush.server");
    await resetWebPushBadge(context.supabase);
    return { ok: true };
  });

export const sendWebPushTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { sendWebPushToAll } = await import("@/lib/server/webpush.server");
    return await sendWebPushToAll(context.supabase, {
      title: "VisionNet · Test Web Push",
      body: "Les notifications et le badge PWA fonctionnent même lorsque l'application est fermée.",
      url: "/dashboard",
      tag: `vn-test-${Date.now()}`,
      incrementBadge: false,
    });
  });

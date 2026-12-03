// Server-only: link attribution (first touch, 30 days) and error recording for VisionNet ingestion.
type Db = typeof import("@/integrations/supabase/client.server").supabaseAdmin;

/**
 * Shared database rule: keep a known user source, then visitor first touch
 * within 30 days, then a valid reference; otherwise the simple System link.
 */
export async function resolveLink(
  db: Db,
  saasId: string,
  opts: { ref?: string | null; visitorId?: string | null; externalUserId?: string | null },
): Promise<string | null> {
  const ref = opts.ref?.trim() ?? "";
  if (ref) {
    const { data: direct } = await db
      .from("tracking_links")
      .select("id")
      .eq("saas_id", saasId)
      .eq("code", ref)
      .is("system_kind", null)
      .maybeSingle();
    if (direct?.id) return direct.id;
  }
  const { data, error } = await db.rpc("event_source_link", {
    _saas: saasId, _user: opts.externalUserId ?? "", _visitor: opts.visitorId ?? "",
    _ref: ref, _link: "00000000-0000-0000-0000-000000000000", _at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return data || null;
}

export async function recordError(db: Db, saasId: string, message: string) {
  await db.from("saas").update({ last_error: message.slice(0, 300), last_error_at: new Date().toISOString() }).eq("id", saasId);
}

export { sameSite } from "./ingest-rules";

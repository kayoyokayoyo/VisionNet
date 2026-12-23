import { supabase } from "@/integrations/supabase/client";
import type { ClickRow, EventRow, LinkMeta } from "./analytics";

async function all<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const out: T[] = []; const size = 1000;
  for (let p = 0; p < 50; p++) {
    const { data, error } = await build(p * size, p * size + size - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < size) break;
  }
  return out;
}

export type RawClickRow = {
  id: string;
  link_id: string;
  country: string | null;
  user_agent: string | null;
  referrer: string | null;
  ip_hash: string | null;
  created_at: string;
};

export type VisitEventRow = EventRow & {
  visitor_id: string | null;
};

const isRealEvent = (e: EventRow) => {
  const m = e.metadata as Record<string, unknown> | null | undefined;
  return !m?.["vn_test"] && !m?.["sandbox_test"];
};

export async function loadAnalytics(from: Date, to: Date) {
  const start = new Date(from);
  start.setHours(0, 0, 0, 0);
  const end = new Date(to);
  end.setHours(23, 59, 59, 999);
  const f = start.toISOString();
  const t = end.toISOString();
  const [links, saas, clicks, rawEvents, rawClicks, rawVisitEvents] = await Promise.all([
    all<LinkMeta>((a, b) => supabase.from("tracking_links").select("id, saas_id, code, channel, name, system_kind").range(a, b)),
    all<{ id: string; name: string; logo_url: string | null }>((a, b) => supabase.from("saas").select("id, name, logo_url").order("name").range(a, b)),
    all<ClickRow>((a, b) => supabase.from("visits_unified").select("link_id, saas_id, created_at").gte("created_at", f).lte("created_at", t).range(a, b)),
    all<EventRow>((a, b) => supabase.from("events").select("saas_id, link_id, ref_code, event_type, external_user_id, visitor_id, step, metadata, created_at").neq("event_type", "visit").gte("created_at", f).lte("created_at", t).order("created_at").range(a, b)),
    all<RawClickRow>((a, b) => supabase.from("clicks").select("id, link_id, country, user_agent, referrer, ip_hash, created_at").gte("created_at", f).lte("created_at", t).order("created_at").range(a, b)),
    all<VisitEventRow>((a, b) => supabase.from("events").select("saas_id, link_id, ref_code, event_type, external_user_id, visitor_id, step, metadata, created_at").eq("event_type", "visit").gte("created_at", f).lte("created_at", t).order("created_at").range(a, b)),
  ]);
  const events = rawEvents.filter(isRealEvent);
  const visitEvents = rawVisitEvents.filter(isRealEvent);
  return { links, saas, clicks, events, rawClicks, visitEvents };
}

/** Loads real collected activity for the trailing N minutes (independent of date range picker). */
export async function loadRealtimeWindow(minutes = 30) {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const [rawEvents, rawClicks, rawVisitEvents] = await Promise.all([
    all<EventRow>((a, b) => supabase.from("events").select("saas_id, link_id, ref_code, event_type, external_user_id, visitor_id, step, metadata, created_at").neq("event_type", "visit").gte("created_at", since).order("created_at").range(a, b)),
    all<RawClickRow>((a, b) => supabase.from("clicks").select("id, link_id, country, user_agent, referrer, ip_hash, created_at").gte("created_at", since).order("created_at").range(a, b)),
    all<VisitEventRow>((a, b) => supabase.from("events").select("saas_id, link_id, ref_code, event_type, external_user_id, visitor_id, step, metadata, created_at").eq("event_type", "visit").gte("created_at", since).order("created_at").range(a, b)),
  ]);
  return {
    events: rawEvents.filter(isRealEvent),
    rawClicks,
    visitEvents: rawVisitEvents.filter(isRealEvent),
  };
}

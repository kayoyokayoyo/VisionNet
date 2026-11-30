import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

let verifiedAdminUserId: string | null = null;

export function clearAdminCache() {
  verifiedAdminUserId = null;
}

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_OUT" || !s) clearAdminCache();
      setSession(s);
    });
    supabase.auth.getSession().then(({ data: d }) => {
      setSession(d.session);
      setLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return { session, user: session?.user ?? null, loading };
}

export async function fetchIsAdmin(userId: string) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (!error) {
    const ok = !!data;
    if (ok) verifiedAdminUserId = userId;
    return ok;
  }
  return verifiedAdminUserId === userId;
}

export async function ensureValidAdminSession(): Promise<
  | { status: "unauthenticated" }
  | { status: "ok"; user: { id: string; email: string; mustChangePassword: boolean }; isAdmin: boolean }
> {
  const { data } = await supabase.auth.getSession();
  let session = data.session;
  if (!session) {
    clearAdminCache();
    return { status: "unauthenticated" };
  }

  // Refresh proactively if token is expired or expires within 60 seconds
  const nowSec = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - nowSec < 60) {
    const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
    if (refreshErr || !refreshed.session) {
      clearAdminCache();
      return { status: "unauthenticated" };
    }
    session = refreshed.session;
  }

  const user = session.user;
  let { data: roleRow, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id)
    .eq("role", "admin")
    .maybeSingle();

  // If the query failed (e.g. stale JWT or transient issue), refresh session and retry once
  if (error) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    if (!refreshed.session) {
      clearAdminCache();
      return { status: "unauthenticated" };
    }
    const retry = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", refreshed.session.user.id)
      .eq("role", "admin")
      .maybeSingle();
    roleRow = retry.data;
    error = retry.error;
  }

  let isAdmin = false;
  if (!error) {
    isAdmin = !!roleRow;
    if (isAdmin) verifiedAdminUserId = user.id;
  } else if (verifiedAdminUserId === user.id) {
    // Transient network error while user was already verified admin in this session
    isAdmin = true;
  }

  return {
    status: "ok",
    user: {
      id: user.id,
      email: user.email ?? "",
      mustChangePassword: !!user.user_metadata?.["must_change_password"],
    },
    isAdmin,
  };
}

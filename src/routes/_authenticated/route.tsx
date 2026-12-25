import { useEffect, useState } from "react";
import { Logo } from "@/components/app/logo";
import { createFileRoute, Outlet, redirect, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { LogOut, RefreshCw, ShieldOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { clearAdminCache, ensureValidAdminSession } from "@/hooks/use-auth";
import { usePwaNotifications } from "@/hooks/use-pwa-notifications";
import { NotificationCenter } from "@/components/app/notification-center";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AppShellSkeleton } from "@/components/app/loading-skeletons";
import { NavigationProgress } from "@/components/app/navigation-progress";
import { AppSidebar } from "@/components/app/app-sidebar";
import { ThemeToggle } from "@/components/app/theme-toggle";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const auth = await ensureValidAdminSession();
    if (auth.status === "unauthenticated") {
      throw redirect({ to: "/login" });
    }
    if (auth.user.mustChangePassword) {
      throw redirect({ to: "/reset-password" });
    }
    return { user: { id: auth.user.id, email: auth.user.email }, isAdmin: auth.isAdmin };
  },
  pendingComponent: AppShellSkeleton,
  component: AppLayout,
});

function AppLayout() {
  const { user, isAdmin } = Route.useRouteContext();
  const navigate = useNavigate();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isCartographie = pathname.startsWith("/cartographie");
  const {
    notifications,
    unreadCount,
    permission,
    pushSubscribed,
    markAllRead,
    markRead,
    clearAll,
    requestPermission,
    sendTestPush,
  } = usePwaNotifications(isAdmin);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        clearAdminCache();
        navigate({ to: "/login" });
      }
    });
    return () => data.subscription.unsubscribe();
  }, [navigate]);

  const logout = async () => {
    clearAdminCache();
    await supabase.auth.signOut();
    navigate({ to: "/login" });
  };

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
        <ShieldOff className="size-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Accès réservé à l'administrateur.</p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => router.invalidate()}>
            <RefreshCw className="mr-1.5 size-3.5" />
            Réessayer
          </Button>
          <Button variant="outline" size="sm" onClick={logout}>Se déconnecter</Button>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider>
      <NavigationProgress />
      <AppSidebar />
      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur sm:px-8">
          <SidebarTrigger />
          <Logo className="md:hidden" showMark={false} />
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <HeaderLivePill />
            <span className="mr-1 hidden max-w-48 truncate text-sm text-muted-foreground sm:inline">{user.email}</span>
            <NotificationCenter
              notifications={notifications}
              unreadCount={unreadCount}
              permission={permission}
              pushSubscribed={pushSubscribed}
              onMarkAllRead={markAllRead}
              onMarkRead={markRead}
              onClearAll={clearAll}
              onRequestPermission={requestPermission}
              onTestPush={sendTestPush}
            />
            <ThemeToggle />
            <Button variant="ghost" size="icon" onClick={logout} aria-label="Se déconnecter">
              <LogOut className="size-4" />
            </Button>
          </div>
        </header>
        <main
          className={
            isCartographie
              ? "animate-fade-in flex w-full min-w-0 flex-1 flex-col px-3 py-3 sm:px-5 sm:py-4 lg:h-[calc(100svh-4rem)] lg:overflow-hidden"
              : "animate-fade-in mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-10 lg:px-10"
          }
        >
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}

function HeaderLivePill() {
  const [groups, setGroups] = useState<
    { saasId: string; name: string; count: number; lastAt: string; lastTime: string }[]
  >([]);
  const [totalCount, setTotalCount] = useState(0);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const [eventsRes, saasRes] = await Promise.all([
        supabase
          .from("events")
          .select("saas_id, visitor_id, external_user_id, created_at")
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(200),
        supabase.from("saas").select("id, name"),
      ]);

      if (!active || !eventsRes.data) return;

      const saasNames = new Map<string, string>();
      for (const s of saasRes.data ?? []) {
        saasNames.set(s.id, s.name);
      }

      const globalVisitors = new Set<string>();
      const bySaas = new Map<string, { visitors: Set<string>; lastAt: string }>();

      for (const row of eventsRes.data) {
        const visitorKey = row.external_user_id || row.visitor_id || "";
        if (!visitorKey) continue;

        const sid = row.saas_id || "unknown";
        globalVisitors.add(`${sid}:${visitorKey}`);

        const existing = bySaas.get(sid);
        if (existing) {
          existing.visitors.add(visitorKey);
        } else {
          bySaas.set(sid, {
            visitors: new Set([visitorKey]),
            lastAt: row.created_at,
          });
        }
      }

      const list = [...bySaas.entries()]
        .map(([sid, info]) => ({
          saasId: sid,
          name: saasNames.get(sid) ?? "SaaS inconnu",
          count: info.visitors.size,
          lastAt: info.lastAt,
          lastTime: new Date(info.lastAt).toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        }))
        .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));

      setTotalCount(globalVisitors.size);
      setGroups(list);
    };

    void load();
    const interval = window.setInterval(() => void load(), 20_000);
    const channel = supabase
      .channel("vn-header-live-visitors")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "events" }, () => {
        void load();
      })
      .subscribe();

    return () => {
      active = false;
      window.clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, []);

  const isOnline = totalCount > 0;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={
            isOnline
              ? "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-[11px] font-medium text-success transition-colors hover:bg-success/15"
              : "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted"
          }
          aria-label={
            isOnline
              ? `${totalCount} visiteur${totalCount > 1 ? "s" : ""} actif${totalCount > 1 ? "s" : ""}`
              : "Aucun visiteur actif"
          }
        >
          <span className="relative flex size-2 shrink-0">
            {isOnline ? (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
            ) : null}
            <span
              className={
                isOnline
                  ? "relative inline-flex size-2 rounded-full bg-success"
                  : "relative inline-flex size-2 rounded-full bg-muted-foreground/50"
              }
            />
          </span>
          <span className="tabular-nums sm:hidden">{totalCount}</span>
          <span className="hidden tabular-nums sm:inline">
            {isOnline ? `${totalCount} en ligne` : "0 actif"}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <div className="mb-2 flex items-center justify-between text-xs font-medium">
          <span>Activité (5 min)</span>
          <span className="tabular-nums text-muted-foreground">{totalCount}</span>
        </div>
        {totalCount === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">
            Aucun visiteur détecté pour le moment.
          </p>
        ) : (
          <ul className="max-h-56 space-y-1.5 overflow-y-auto text-xs">
            {groups.map((g) => (
              <li
                key={g.saasId}
                className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-1.5"
              >
                <span className="truncate font-medium">
                  {g.count} visiteur{g.count > 1 ? "s" : ""} ({g.name})
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{g.lastTime}</span>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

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
  const [visitors, setVisitors] = useState<{ id: string; label: string; time: string }[]>([]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const { data } = await supabase
        .from("events")
        .select("visitor_id, external_user_id, metadata, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(30);

      if (!active || !data) return;
      const seen = new Map<string, { id: string; label: string; time: string }>();
      for (const row of data) {
        const meta = row.metadata as Record<string, unknown> | null | undefined;
        const name =
          (typeof meta?.["name"] === "string" && meta["name"].trim()) ||
          (typeof meta?.["email"] === "string" && meta["email"].trim()) ||
          (typeof meta?.["user_name"] === "string" && meta["user_name"].trim()) ||
          null;
        const key = row.external_user_id || row.visitor_id || "";
        if (!key || seen.has(key)) continue;
        seen.set(key, {
          id: key,
          label: name ?? `Visiteur ${key.slice(0, 6)}`,
          time: new Date(row.created_at).toLocaleTimeString("fr-FR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        });
      }
      setVisitors([...seen.values()]);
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

  const count = visitors.length;
  const isOnline = count > 0;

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
          aria-label={isOnline ? `${count} visiteur actif` : "Aucun visiteur actif"}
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
          <span className="tabular-nums sm:hidden">{count}</span>
          <span className="hidden tabular-nums sm:inline">
            {isOnline ? `${count} en ligne` : "0 actif"}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-3">
        <div className="mb-2 flex items-center justify-between text-xs font-medium">
          <span>Activité (5 min)</span>
          <span className="tabular-nums text-muted-foreground">{count}</span>
        </div>
        {count === 0 ? (
          <p className="py-2 text-xs text-muted-foreground">
            Aucun visiteur détecté pour le moment.
          </p>
        ) : (
          <ul className="max-h-56 space-y-1.5 overflow-y-auto text-xs">
            {visitors.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1.5">
                <span className="truncate font-medium">{v.label}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{v.time}</span>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

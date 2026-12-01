import { useEffect } from "react";
import { Logo } from "@/components/app/logo";
import { createFileRoute, Outlet, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { Bell, LogOut, RefreshCw, ShieldOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { clearAdminCache, ensureValidAdminSession } from "@/hooks/use-auth";
import { usePwaNotifications } from "@/hooks/use-pwa-notifications";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
  pendingComponent: () => (
    <div className="flex min-h-screen items-center justify-center"><Skeleton className="h-8 w-40" /></div>
  ),
  component: AppLayout,
});

function AppLayout() {
  const { user, isAdmin } = Route.useRouteContext();
  const navigate = useNavigate();
  const router = useRouter();
  const { unreadCount, permission, clearBadge, requestPermission } = usePwaNotifications(isAdmin);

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
      <AppSidebar />
      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur sm:px-8">
          <SidebarTrigger />
          <Logo className="md:hidden" showMark={false} />
          <div className="ml-auto flex items-center gap-1">
            <span className="mr-2 hidden max-w-48 truncate text-sm text-muted-foreground sm:inline">{user.email}</span>
            <Button
              variant={unreadCount === 0 && permission === "default" ? "outline" : "ghost"}
              size={unreadCount === 0 && permission === "default" ? "sm" : "icon"}
              className={unreadCount === 0 && permission === "default" ? "relative h-8 gap-1.5 px-2.5 text-xs" : "relative"}
              onClick={async () => {
                if (unreadCount > 0) {
                  clearBadge();
                  navigate({ to: "/evenements" });
                  return;
                }
                if (permission === "default") {
                  await requestPermission();
                } else {
                  navigate({ to: "/evenements" });
                }
              }}
              aria-label={
                unreadCount > 0
                  ? `${unreadCount} nouvelle${unreadCount > 1 ? "s" : ""} notification${unreadCount > 1 ? "s" : ""}`
                  : permission === "default"
                    ? "Activer les notifications"
                    : "Événements"
              }
              title={
                unreadCount > 0
                  ? `${unreadCount} nouveau${unreadCount > 1 ? "x" : ""} événement${unreadCount > 1 ? "s" : ""} — cliquer pour voir`
                  : permission === "default"
                    ? "Activer les notifications PWA"
                    : "Voir les événements"
              }
            >
              <Bell className="size-4" />
              {unreadCount === 0 && permission === "default" && <span>Activer</span>}
              {unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </Button>
            <ThemeToggle />
            <Button variant="ghost" size="icon" onClick={logout} aria-label="Se déconnecter">
              <LogOut className="size-4" />
            </Button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-10 lg:px-10">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}

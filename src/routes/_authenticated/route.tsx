import { useEffect, useState } from "react";
import { Logo } from "@/components/app/logo";
import { createFileRoute, Outlet, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { LogOut, RefreshCw, ShieldOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { clearAdminCache, ensureValidAdminSession } from "@/hooks/use-auth";
import { usePwaNotifications } from "@/hooks/use-pwa-notifications";
import { NotificationCenter } from "@/components/app/notification-center";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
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
        <main className="animate-fade-in mx-auto w-full max-w-7xl min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-10 lg:px-10">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}

function HeaderLivePill() {
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const channel = supabase
      .channel("vn-header-live")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "events" }, () => {
        setConnected(true);
      })
      .subscribe((status) => {
        setConnected(status === "SUBSCRIBED");
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  if (!connected) return null;

  return (
    <span
      className="animate-fade-in inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-[11px] font-medium text-success"
      aria-label="Connexion temps réel active"
    >
      <span className="relative flex size-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
        <span className="relative inline-flex size-2 rounded-full bg-success" />
      </span>
      <span className="hidden xs:inline sm:inline">Live</span>
    </span>
  );
}

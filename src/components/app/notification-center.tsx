import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCheck,
  CreditCard,
  Mail,
  Rocket,
  Send,
  Trash2,
  UserPlus,
} from "lucide-react";
import type { PwaNotificationItem } from "@/hooks/use-pwa-notifications";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type Props = {
  notifications: PwaNotificationItem[];
  unreadCount: number;
  permission: NotificationPermission;
  pushSubscribed?: boolean;
  onMarkAllRead: () => void;
  onMarkRead: (id: string) => void;
  onClearAll: () => void;
  onRequestPermission: () => Promise<NotificationPermission>;
  onTestPush?: () => Promise<unknown>;
};

function EventIcon({ type }: { type: string }) {
  switch (type) {
    case "signup":
      return <UserPlus className="size-4 text-emerald-600 dark:text-emerald-400" />;
    case "activation":
      return <Rocket className="size-4 text-blue-600 dark:text-blue-400" />;
    case "subscription_activated":
      return <CreditCard className="size-4 text-primary" />;
    case "subscription_cancelled":
      return <AlertTriangle className="size-4 text-destructive" />;
    case "report_sent":
      return <Mail className="size-4 text-primary" />;
    default:
      return <Bell className="size-4 text-muted-foreground" />;
  }
}

export function NotificationCenter({
  notifications,
  unreadCount,
  permission,
  pushSubscribed,
  onMarkAllRead,
  onMarkRead,
  onClearAll,
  onRequestPermission,
  onTestPush,
}: Props) {
  const [open, setOpen] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  const triggerBtn = (
    <Button
      variant="ghost"
      size="icon"
      className="relative"
      onClick={() => (isMobile ? setOpen((v) => !v) : undefined)}
      aria-label={
        unreadCount > 0
          ? `${unreadCount} notification${unreadCount > 1 ? "s" : ""} non lue${unreadCount > 1 ? "s" : ""}`
          : "Notifications"
      }
      title={unreadCount > 0 ? `${unreadCount} non lue(s)` : "Notifications"}
    >
      <Bell className="size-4" />
      {unreadCount > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
      {unreadCount === 0 && permission === "default" && (
        <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-amber-500 ring-2 ring-background" />
      )}
    </Button>
  );

  const panelBody = (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">Notifications</span>
          {unreadCount > 0 && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary tabular-nums">
              {unreadCount} nouvelle{unreadCount > 1 ? "s" : ""}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 pr-6 sm:pr-0">
          {unreadCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={onMarkAllRead}
              title="Tout marquer comme lu"
            >
              <CheckCheck className="size-3.5" />
              Tout lire
            </Button>
          )}
          {notifications.length > 0 && (
            <Button
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-destructive"
              onClick={onClearAll}
              aria-label="Vider l'historique"
              title="Vider les notifications"
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      {permission === "default" && (
        <div className="flex items-center justify-between gap-2 border-b bg-amber-500/10 px-4 py-2.5 text-xs">
          <span className="text-foreground/90">Activez les alertes système et le badge PWA.</span>
          <Button size="sm" className="h-7 shrink-0 px-2.5 text-xs" onClick={onRequestPermission}>
            Activer
          </Button>
        </div>
      )}

      {permission === "denied" && (
        <div className="border-b bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground">
          Notifications système bloquées dans les réglages du navigateur.
        </div>
      )}

      {permission === "granted" && onTestPush && (
        <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-4 py-2 text-[11px]">
          <span className="text-muted-foreground">
            {pushSubscribed ? "Web Push PWA actif (même fermé)" : "Synchronisation Web Push…"}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-2 text-[11px]"
            disabled={testingPush}
            onClick={async () => {
              setTestingPush(true);
              try {
                await onTestPush();
              } finally {
                setTestingPush(false);
              }
            }}
          >
            <Send className="size-3" />
            Tester
          </Button>
        </div>
      )}

      {!notifications.length ? (
        <div className="px-4 py-8 text-center text-xs text-muted-foreground">
          Aucune notification récente.
        </div>
      ) : (
        <ul className="max-h-72 divide-y overflow-y-auto sm:max-h-80">
          {notifications.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => {
                  onMarkRead(n.id);
                  setOpen(false);
                  navigate({ to: n.eventType === "report_sent" ? "/integrations" : "/evenements" });
                }}
                className={cn(
                  "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60",
                  !n.read && "bg-primary/5",
                )}
              >
                <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-muted">
                  <EventIcon type={n.eventType} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">{n.title}</span>
                    {!n.read && <span className="size-2 shrink-0 rounded-full bg-primary" />}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{n.description}</p>
                  <span className="mt-1 block text-[11px] text-muted-foreground/80">
                    {formatDistanceToNow(new Date(n.createdAt), { locale: fr, addSuffix: true })}
                  </span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="border-t px-3 py-2">
        <Button
          variant="ghost"
          size="sm"
          className="h-8 w-full justify-between text-xs text-muted-foreground hover:text-foreground"
          onClick={() => {
            onMarkAllRead();
            setOpen(false);
            navigate({ to: "/evenements" });
          }}
        >
          <span>Voir tous les événements</span>
          <ArrowRight className="size-3.5" />
        </Button>
      </div>
    </>
  );

  if (isMobile) {
    return (
      <>
        {triggerBtn}
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="top-16 translate-y-0 w-[calc(100vw-1.5rem)] max-w-sm gap-0 overflow-hidden rounded-xl p-0">
            <DialogHeader className="sr-only">
              <DialogTitle>Notifications</DialogTitle>
            </DialogHeader>
            {panelBody}
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{triggerBtn}</PopoverTrigger>
      <PopoverContent align="end" collisionPadding={12} className="w-96 p-0">
        {panelBody}
      </PopoverContent>
    </Popover>
  );
}

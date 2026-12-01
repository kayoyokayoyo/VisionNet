import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { eventUserName } from "@/lib/analytics";

const STORAGE_KEY = "vn_unread_count";
const POLL_MS = 15000;

type EventNotif = {
  id: string;
  saas_id: string;
  event_type: string;
  external_user_id: string;
  step: string;
  metadata?: Record<string, unknown> | null;
  created_at: string;
};

const EVENT_TITLES: Record<string, { title: string; toastTone: "success" | "info" | "warning" }> = {
  signup: { title: "Nouvelle inscription", toastTone: "success" },
  activation: { title: "Onboarding terminé (Offre gratuite)", toastTone: "info" },
  subscription_activated: { title: "Nouvel abonnement payant", toastTone: "success" },
  subscription_cancelled: { title: "Abonnement annulé", toastTone: "warning" },
};

function applyAppBadge(count: number) {
  if (typeof navigator === "undefined") return;
  const nav = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  if (count > 0 && typeof nav.setAppBadge === "function") {
    nav.setAppBadge(count).catch(() => undefined);
  } else if (count === 0 && typeof nav.clearAppBadge === "function") {
    nav.clearAppBadge().catch(() => undefined);
  }
}

function readStoredCount(): number {
  if (typeof window === "undefined") return 0;
  const raw = Number(window.localStorage.getItem(STORAGE_KEY) ?? "0");
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

export function usePwaNotifications(enabled: boolean) {
  const [unreadCount, setUnreadCount] = useState<number>(() => readStoredCount());
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification !== "undefined" ? Notification.permission : "default",
  );

  const swRef = useRef<ServiceWorkerRegistration | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const lastCheckedRef = useRef<string>(new Date().toISOString());
  const saasNamesRef = useRef<Map<string, string>>(new Map());
  const userNamesRef = useRef<Map<string, string>>(new Map());

  // Keep localStorage + PWA App Badge in sync with unreadCount
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, String(unreadCount));
    }
    applyAppBadge(unreadCount);
  }, [unreadCount]);

  // Register lightweight service worker
  useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        swRef.current = reg;
      })
      .catch(() => undefined);
  }, [enabled]);

  const clearBadge = useCallback(() => {
    setUnreadCount(0);
  }, []);

  const requestPermission = useCallback(async () => {
    if (typeof Notification === "undefined") return "denied" as NotificationPermission;
    const res = await Notification.requestPermission();
    setPermission(res);
    if (res === "granted") {
      toast.success("Notifications activées");
    }
    return res;
  }, []);

  useEffect(() => {
    if (!enabled) return;

    // Cache SaaS names for clean notification labels
    supabase
      .from("saas")
      .select("id, name")
      .then(({ data }) => {
        if (data) {
          saasNamesRef.current = new Map(data.map((s) => [s.id, s.name]));
        }
      });

    const handleNewEvent = (ev: EventNotif) => {
      if (!ev.id || seenIdsRef.current.has(ev.id)) return;
      seenIdsRef.current.add(ev.id);
      if (ev.created_at > lastCheckedRef.current) {
        lastCheckedRef.current = ev.created_at;
      }

      const uKey = `${ev.saas_id}:${ev.external_user_id}`;
      const metaName = eventUserName(ev.metadata);
      if (metaName) {
        userNamesRef.current.set(uKey, metaName);
      }

      const meta = EVENT_TITLES[ev.event_type];
      if (!meta) return;

      const saasName = saasNamesRef.current.get(ev.saas_id) ?? "VisionNet";
      const knownName = metaName ?? userNamesRef.current.get(uKey);
      const userLabel =
        knownName ??
        (ev.external_user_id.length > 20
          ? `${ev.external_user_id.slice(0, 16)}…`
          : ev.external_user_id);
      const body = `${saasName} · ${userLabel}${ev.step ? ` (${ev.step})` : ""}`;

      setUnreadCount((c) => c + 1);

      if (meta.toastTone === "success") {
        toast.success(meta.title, { description: body });
      } else if (meta.toastTone === "warning") {
        toast.warning(meta.title, { description: body });
      } else {
        toast.info(meta.title, { description: body });
      }

      // Send OS/PWA notification when tab is in background and permission granted
      if (
        typeof document !== "undefined" &&
        document.hidden &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        const options: NotificationOptions = {
          body,
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          tag: `vn-${ev.event_type}-${ev.id}`,
          data: { url: "/evenements" },
        };
        if (swRef.current) {
          swRef.current.showNotification(meta.title, options).catch(() => undefined);
        } else {
          new Notification(meta.title, options);
        }
      }
    };

    // 1) Instant Supabase Realtime listener
    const channel = supabase
      .channel("pwa-events-badge")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "events" },
        (payload) => {
          const row = payload.new as EventNotif | undefined;
          if (row) handleNewEvent(row);
        },
      )
      .subscribe();

    // 2) Lightweight 15s fallback poll for environments without Realtime publication enabled
    const poll = async () => {
      const { data } = await supabase
        .from("events")
        .select("id, saas_id, event_type, external_user_id, step, metadata, created_at")
        .in("event_type", ["signup", "activation", "subscription_activated", "subscription_cancelled"])
        .gt("created_at", lastCheckedRef.current)
        .order("created_at", { ascending: true })
        .limit(20);
      if (data) {
        for (const ev of data) handleNewEvent(ev as EventNotif);
      }
    };
    const interval = setInterval(poll, POLL_MS);

    return () => {
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [enabled]);

  return {
    unreadCount,
    permission,
    clearBadge,
    requestPermission,
  };
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { eventUserName } from "@/lib/analytics";
import {
  clearWebPushBadge,
  getVapidPublicKey,
  sendWebPushTest,
  subscribeWebPush,
} from "@/lib/webpush.functions";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const buf = new ArrayBuffer(raw.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
  return view;
}

const NOTIFS_KEY = "vn_notifications_v1";
const LAST_SEEN_KEY = "vn_last_seen_event_at";
const MAX_ITEMS = 25;
const POLL_MS = 12000;

export type PwaNotificationItem = {
  id: string;
  eventType: string;
  title: string;
  description: string;
  saasName: string;
  createdAt: string;
  read: boolean;
};

type EventRow = {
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

function readStoredNotifs(): PwaNotificationItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(NOTIFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ITEMS) : [];
  } catch {
    return [];
  }
}

function readLastSeen(): string {
  if (typeof window === "undefined") return new Date().toISOString();
  const saved = window.localStorage.getItem(LAST_SEEN_KEY);
  if (saved && !Number.isNaN(Date.parse(saved))) return saved;
  const now = new Date().toISOString();
  window.localStorage.setItem(LAST_SEEN_KEY, now);
  return now;
}

async function syncAppBadge(count: number, swReg: ServiceWorkerRegistration | null) {
  if (typeof navigator === "undefined") return;
  const nav = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (count > 0 && typeof nav.setAppBadge === "function") {
      await nav.setAppBadge(count);
    } else if (count <= 0 && typeof nav.clearAppBadge === "function") {
      await nav.clearAppBadge();
    }
  } catch {
    // Ignore on browsers that restrict window-level badging
  }

  try {
    const reg = swReg ?? (await navigator.serviceWorker?.ready);
    reg?.active?.postMessage({ type: "SET_BADGE", count });
  } catch {
    // Ignore if SW is not active yet
  }
}

export function usePwaNotifications(enabled: boolean) {
  const [notifications, setNotifications] = useState<PwaNotificationItem[]>(() => readStoredNotifs());
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification !== "undefined" ? Notification.permission : "default",
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);

  const swRef = useRef<ServiceWorkerRegistration | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set(readStoredNotifs().map((n) => n.id)));
  const lastCheckedRef = useRef<string>(readLastSeen());
  const saasNamesRef = useRef<Map<string, string>>(new Map());
  const userNamesRef = useRef<Map<string, string>>(new Map());

  const syncPushSubscription = useCallback(async (reg: ServiceWorkerRegistration | null) => {
    if (!reg || !("pushManager" in reg)) return false;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
    try {
      const { publicKey } = await getVapidPublicKey();
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }
      const json = sub.toJSON();
      const endpoint = json.endpoint;
      const p256dh = json.keys?.["p256dh"];
      const auth = json.keys?.["auth"];
      if (!endpoint || !p256dh || !auth) return false;
      await subscribeWebPush({
        data: {
          endpoint,
          keys: { p256dh, auth },
          userAgent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 200) : undefined,
        },
      });
      setPushSubscribed(true);
      return true;
    } catch {
      return false;
    }
  }, []);

  const unreadCount = useMemo(
    () => notifications.reduce((acc, n) => acc + (n.read ? 0 : 1), 0),
    [notifications],
  );

  // Persist notifications & sync OS/PWA badge whenever list changes
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(NOTIFS_KEY, JSON.stringify(notifications));
    }
    syncAppBadge(unreadCount, swRef.current);
  }, [notifications, unreadCount]);

  // Multi-tab sync via localStorage events
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === NOTIFS_KEY) {
        setNotifications(readStoredNotifs());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Register & keep Service Worker fresh + sync Web Push VAPID subscription
  useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    let active = true;
    navigator.serviceWorker
      .register("/sw.js")
      .then(async (reg) => {
        await reg.update().catch(() => undefined);
        const readyReg = await navigator.serviceWorker.ready.catch(() => reg);
        if (active) {
          swRef.current = readyReg;
          syncAppBadge(unreadCount, readyReg);
          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            void syncPushSubscription(readyReg);
          }
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [enabled, syncPushSubscription]);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })));
    void clearWebPushBadge().catch(() => undefined);
  }, []);

  const markRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const clearAll = useCallback(() => {
    setNotifications([]);
    void clearWebPushBadge().catch(() => undefined);
  }, []);

  const requestPermission = useCallback(async () => {
    if (typeof Notification === "undefined") return "denied" as NotificationPermission;
    const res = await Notification.requestPermission();
    setPermission(res);
    if (res === "granted") {
      const reg = swRef.current ?? (await navigator.serviceWorker?.ready.catch(() => null)) ?? null;
      const ok = await syncPushSubscription(reg);
      toast.success(ok ? "Web Push PWA activé" : "Notifications PWA activées");
    } else if (res === "denied") {
      toast.error("Notifications bloquées par le navigateur");
    }
    return res;
  }, [syncPushSubscription]);

  const sendTestPush = useCallback(async () => {
    const reg = swRef.current ?? (await navigator.serviceWorker?.ready.catch(() => null)) ?? null;
    if (reg && !pushSubscribed) {
      await syncPushSubscription(reg);
    }
    const res = await sendWebPushTest();
    if (res.sent > 0) {
      toast.success(`Notification Push envoyée (${res.sent} appareil${res.sent > 1 ? "s" : ""})`);
    } else {
      toast.error("Aucun appareil abonné au Web Push");
    }
    return res;
  }, [pushSubscribed, syncPushSubscription]);

  useEffect(() => {
    if (!enabled) return;

    supabase
      .from("saas")
      .select("id, name")
      .then(({ data }) => {
        if (data) {
          saasNamesRef.current = new Map(data.map((s) => [s.id, s.name]));
        }
      });

    const handleNewEvent = (ev: EventRow, silentToast = false) => {
      if (!ev.id || seenIdsRef.current.has(ev.id)) return;
      seenIdsRef.current.add(ev.id);

      if (ev.created_at > lastCheckedRef.current) {
        lastCheckedRef.current = ev.created_at;
        if (typeof window !== "undefined") {
          window.localStorage.setItem(LAST_SEEN_KEY, ev.created_at);
        }
      }

      const rawMeta = ev.metadata as Record<string, unknown> | null | undefined;
      if (rawMeta?.["vn_test"] || rawMeta?.["sandbox_test"]) return;

      const uKey = `${ev.saas_id}:${ev.external_user_id}`;
      const metaName = eventUserName(ev.metadata);
      if (metaName) userNamesRef.current.set(uKey, metaName);

      const meta = EVENT_TITLES[ev.event_type];
      if (!meta) return;

      const saasName = saasNamesRef.current.get(ev.saas_id) ?? "VisionNet";
      const knownName = metaName ?? userNamesRef.current.get(uKey);
      const userLabel =
        knownName ??
        (ev.external_user_id.length > 20
          ? `${ev.external_user_id.slice(0, 16)}…`
          : ev.external_user_id);
      const description = `${saasName} · ${userLabel}${ev.step ? ` (${ev.step})` : ""}`;

      const item: PwaNotificationItem = {
        id: ev.id,
        eventType: ev.event_type,
        title: meta.title,
        description,
        saasName,
        createdAt: ev.created_at,
        read: false,
      };

      setNotifications((prev) => [item, ...prev.filter((x) => x.id !== ev.id)].slice(0, MAX_ITEMS));

      if (!silentToast) {
        if (meta.toastTone === "success") {
          toast.success(meta.title, { description });
        } else if (meta.toastTone === "warning") {
          toast.warning(meta.title, { description });
        } else {
          toast.info(meta.title, { description });
        }
      }

      if (
        typeof document !== "undefined" &&
        document.hidden &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        const options: NotificationOptions = {
          body: description,
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          tag: `vn-${ev.event_type}-${ev.id}`,
          data: { url: "/evenements" },
        };
        if (swRef.current?.active) {
          swRef.current.active.postMessage({
            type: "SHOW_NOTIFICATION",
            title: meta.title,
            options,
          });
        } else if (swRef.current) {
          swRef.current.showNotification(meta.title, options).catch(() => undefined);
        } else {
          new Notification(meta.title, options);
        }
      }
    };

    const channel = supabase
      .channel("pwa-events-badge")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "events" },
        (payload) => {
          const row = payload.new as EventRow | undefined;
          if (row) handleNewEvent(row);
        },
      )
      .subscribe();

    const poll = async (silentToast = false) => {
      const { data: evData } = await supabase
        .from("events")
        .select("id, saas_id, event_type, external_user_id, step, metadata, created_at")
        .in("event_type", ["signup", "activation", "subscription_activated", "subscription_cancelled"])
        .gt("created_at", lastCheckedRef.current)
        .order("created_at", { ascending: true })
        .limit(25);
      if (evData) {
        for (const ev of evData) handleNewEvent(ev as EventRow, silentToast);
      }

      const { data: reportLogs } = await supabase
        .from("audit_logs")
        .select("id, action, details, created_at")
        .eq("action", "email.report_sent")
        .gt("created_at", lastCheckedRef.current)
        .order("created_at", { ascending: true })
        .limit(10);
      if (reportLogs) {
        for (const log of reportLogs) {
          if (!log.id || seenIdsRef.current.has(log.id)) continue;
          seenIdsRef.current.add(log.id);
          if (log.created_at > lastCheckedRef.current) {
            lastCheckedRef.current = log.created_at;
            if (typeof window !== "undefined") {
              window.localStorage.setItem(LAST_SEEN_KEY, log.created_at);
            }
          }
          const det = (log.details ?? {}) as Record<string, unknown>;
          const saas = typeof det["saas"] === "string" ? det["saas"] : "VisionNet";
          const to = typeof det["to"] === "string" ? det["to"] : "";
          const title = "Rapport analytique envoyé";
          const description = to ? `${saas} · Envoyé à ${to}` : saas;
          const item: PwaNotificationItem = {
            id: log.id,
            eventType: "report_sent",
            title,
            description,
            saasName: saas,
            createdAt: log.created_at,
            read: false,
          };
          setNotifications((prev) => [item, ...prev.filter((x) => x.id !== log.id)].slice(0, MAX_ITEMS));
          if (!silentToast) {
            toast.success(title, { description });
          }
          if (
            typeof document !== "undefined" &&
            document.hidden &&
            typeof Notification !== "undefined" &&
            Notification.permission === "granted"
          ) {
            const options: NotificationOptions = {
              body: description,
              icon: "/icon-192.png",
              badge: "/icon-192.png",
              tag: `vn-report-${log.id}`,
              data: { url: "/integrations" },
            };
            if (swRef.current?.active) {
              swRef.current.active.postMessage({ type: "SHOW_NOTIFICATION", title, options });
            } else if (swRef.current) {
              swRef.current.showNotification(title, options).catch(() => undefined);
            }
          }
        }
      }
    };

    // Catch up immediately on mount (quietly without toast flood)
    poll(true);
    const interval = setInterval(() => poll(false), POLL_MS);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        poll(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      supabase.removeChannel(channel);
    };
  }, [enabled]);

  return {
    notifications,
    unreadCount,
    permission,
    pushSubscribed,
    markAllRead,
    markRead,
    clearAll,
    requestPermission,
    sendTestPush,
  };
}

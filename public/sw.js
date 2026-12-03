self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

async function syncBadge(count) {
  try {
    if (self.navigator) {
      if (count > 0 && typeof self.navigator.setAppBadge === "function") {
        await self.navigator.setAppBadge(count);
      } else if (count <= 0 && typeof self.navigator.clearAppBadge === "function") {
        await self.navigator.clearAppBadge();
      }
    }
    if (count <= 0 && self.registration && typeof self.registration.getNotifications === "function") {
      const list = await self.registration.getNotifications();
      for (const n of list) n.close();
    }
  } catch {
    // Ignore unsupported platform errors
  }
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SET_BADGE") {
    event.waitUntil(syncBadge(Number(data.count) || 0));
  } else if (data.type === "SHOW_NOTIFICATION" && self.registration) {
    event.waitUntil(
      self.registration.showNotification(String(data.title || "VisionNet"), data.options || {}),
    );
  }
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "VisionNet",
    body: "Nouvel événement détecté",
    url: "/evenements",
    tag: "vn-push",
    badgeCount: undefined,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = { ...payload, ...parsed };
      }
    } catch {
      try {
        payload.body = event.data.text() || payload.body;
      } catch {
        // Keep default payload
      }
    }
  }

  const tasks = [
    self.registration.showNotification(String(payload.title || "VisionNet"), {
      body: String(payload.body || ""),
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: String(payload.tag || "vn-push"),
      data: { url: payload.url || "/evenements" },
    }),
  ];

  if (typeof payload.badgeCount === "number" && payload.badgeCount >= 0) {
    tasks.push(syncBadge(payload.badgeCount));
  }

  event.waitUntil(Promise.all(tasks));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/evenements";

  event.waitUntil(
    (async () => {
      await syncBadge(0);
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client && targetUrl) {
            await client.navigate(targetUrl).catch(() => undefined);
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});

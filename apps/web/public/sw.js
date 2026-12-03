/*
 * cipher's service worker. One job: show an alert pushed by the server
 * (a stop fired, a limit filled) while no cipher tab is open, and open
 * cipher when it is tapped. It caches nothing.
 */
self.addEventListener("push", (event) => {
  let n = { title: "cipher", body: "", url: "/trade", tag: undefined };
  try {
    n = { ...n, ...event.data.json() };
  } catch {
    /* an unreadable push still says something happened */
  }
  event.waitUntil(
    self.registration.showNotification(n.title, {
      body: n.body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: n.tag,
      data: { url: n.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/trade";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((tabs) => {
      for (const t of tabs) {
        if (new URL(t.url).origin === self.location.origin && "focus" in t) return t.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});

const CACHE_VERSION = "simak-pwa-v3";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)),
    )),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request).catch(async () => {
      const cached = await caches.match(event.request);
      if (cached) return cached;
      return new Response("SIMAK sedang tidak dapat dijangkau. Periksa koneksi internet, lalu coba lagi.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }),
  );
});

function safeNotificationUrl(value) {
  try {
    const url = new URL(value || "/", self.location.origin);
    if (url.origin !== self.location.origin) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch (_error) {
    return "/";
  }
}

// Setiap push wajib menghasilkan notifikasi yang terlihat. Payload rusak
// atau kosong tetap ditampilkan sebagai pemberitahuan umum SIMAK.
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_error) {
    payload = {};
  }

  const title = typeof payload.title === "string" && payload.title.trim()
    ? payload.title.trim().slice(0, 160)
    : "SIMAK";
  const body = typeof payload.body === "string" && payload.body.trim()
    ? payload.body.trim().slice(0, 320)
    : "Ada pemberitahuan baru di SIMAK.";
  const url = safeNotificationUrl(payload.url);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: typeof payload.tag === "string" && payload.tag.trim()
        ? payload.tag.trim().slice(0, 128)
        : "simak-notification",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = safeNotificationUrl(event.notification.data && event.notification.data.url);

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        const clientUrl = new URL(client.url);
        if (clientUrl.origin === self.location.origin && "focus" in client) {
          if ("navigate" in client) {
            return client.navigate(targetUrl).then((navigatedClient) => {
              if (navigatedClient && "focus" in navigatedClient) return navigatedClient.focus();
              return client.focus();
            });
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});

// Browser dapat mengganti subscription. Subscription baru tidak dapat
// diikat ke akun dari service worker karena sesi pengguna tidak dibaca di
// sini; halaman SIMAK akan mengikatnya ulang saat pengguna berikutnya
// membuka ruang guru/murid dan komponen notifikasi melakukan sinkronisasi.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(Promise.resolve());
});

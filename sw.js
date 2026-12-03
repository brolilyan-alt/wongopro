/* WonGoPro PWA – cache minimal et prudent. Les données Supabase, API et requêtes POST ne sont jamais mises en cache. */
const CACHE_NAME = "wongopro-shell-v1";
const APP_SHELL = ["/", "/index.html", "/manifest.json", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("wongopro-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  // Navigation : réseau prioritaire pour toujours charger la version récente.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).then((response) => {
      if (response && response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then((cache) => cache.put("/index.html", copy)); }
      return response;
    }).catch(() => caches.match("/index.html")));
    return;
  }
  // Seulement les éléments du shell explicitement listés sont servis depuis le cache.
  if (APP_SHELL.includes(url.pathname)) {
    event.respondWith(caches.match(req).then((cached) => cached || fetch(req)));
  }
});

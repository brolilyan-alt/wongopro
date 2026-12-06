/* WonGoPro · service worker : l'application s'ouvre sans internet */
const V = "wgp-v1";
const SHELL = ["./", "./index.html", "./wgp-supabase.js", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"];
const CDN = ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"];
self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(V);
    await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {})));
    await Promise.all(CDN.map((u) => fetch(new Request(u, { mode: "no-cors" })).then((r) => c.put(u, r)).catch(() => {})));
    self.skipWaiting();
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== V) await caches.delete(k);
    await self.clients.claim();
  })());
});
function withTimeout(p, ms) { return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("timeout")), ms); p.then((r) => { clearTimeout(t); res(r); }, (e) => { clearTimeout(t); rej(e); }); }); }
async function networkFirst(req, fallbackKey) {
  const c = await caches.open(V);
  try {
    const r = await withTimeout(fetch(req), 3500);
    if (r && r.ok) c.put(req, r.clone());
    return r;
  } catch (e) {
    return (await c.match(req)) || (fallbackKey && await c.match(fallbackKey)) || Response.error();
  }
}
async function cacheFirst(req) {
  const c = await caches.open(V), hit = await c.match(req);
  if (hit) return hit;
  try { const r = await fetch(req); if (r && (r.ok || r.type === "opaque")) c.put(req, r.clone()); return r; } catch (e) { return Response.error(); }
}
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.hostname.endsWith("supabase.co")) return;                       /* données : toujours le réseau */
  if (req.mode === "navigate") { e.respondWith(networkFirst(req, "./index.html")); return; }
  if (u.origin === location.origin) { e.respondWith(networkFirst(req)); return; }
  e.respondWith(cacheFirst(req));                                       /* polices, bibliothèque Supabase */
});

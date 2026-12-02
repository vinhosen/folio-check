const CACHE_NAME = "foliocheck-pwa-v4";
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./FolioCheck%20Logo%20picture.png",
  "./FolioCheck%20Logo%20name.png",
  "./wasm/foliocheck_core.wasm",
  "./css/tokens.css",
  "./css/layout.css",
  "./css/components.css",
  "./css/motion.css",
  "./js/core/wasm-bridge.js",
  "./js/core/state.js",
  "./js/core/engines.js",
  "./js/core/sync.js",
  "./js/core/media.js",
  "./js/ui/viz.js",
  "./js/ui/router.js",
  "./js/ui/app.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => {
        if (cached) return cached;
        if (req.mode === "navigate") {
          return caches.match("./index.html").then((idx) => idx || caches.match("./"));
        }
        return undefined;
      }))
  );
});

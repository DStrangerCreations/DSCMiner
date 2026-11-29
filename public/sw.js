// Service worker: keeps a copy of the whole game on the device, so it also starts and runs offline.
// Firebase requests (sign-in, cloud saves) go straight to the network; Firestore queues saves itself.
const CACHE = "dscminer-v3";
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/favicon.svg", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    // the built files are listed in the asset manifest
    try {
      const manifest = await (await fetch("/asset-manifest.json", { cache: "no-store" })).json();
      const files = new Set();
      // only the game itself: the Firebase parts are stored the first time a player signs in
      const add = (key) => {
        const entry = manifest[key];
        if (!entry || files.has("/" + entry.file)) return;
        files.add("/" + entry.file);
        for (const css of entry.css ?? []) files.add("/" + css);
        for (const dep of entry.imports ?? []) add(dep);
      };
      for (const [key, entry] of Object.entries(manifest)) if (entry.isEntry) add(key);
      await cache.addAll([...files]);
    } catch {
      // no manifest (dev build): files are cached as they are used
    }
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith("/__/")) return;
  if (req.mode === "navigate") {
    // the page itself: fresh when online, the cached copy when offline
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put("/index.html", copy));
      return res;
    }).catch(() => caches.match("/index.html")));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  })));
});

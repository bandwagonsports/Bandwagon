/*
 * Bandwagon service worker (hand-written, no libraries).
 * Goal: the app still opens with no signal, showing the last scores and recaps it saw.
 *
 *  - Pages (/, /privacy, ...): try the network first; offline, use the saved copy (or the saved home page).
 *  - /api/... (scores, recaps, rosters, team lists): network first, saving each good answer.
 *    Offline, the saved answer is returned with an "X-Bandwagon-Offline" header so the app can say
 *    "Offline, showing last saved".
 *  - /assets/... (code, fonts built by Vite; file names change every release): saved copy first, it never changes.
 *  - Icons and other files: network first, saved copy offline.
 * Only this site's own GET requests are handled. Nothing is sent anywhere else.
 *
 * VERSION: bump it whenever the build layout changes. Activating a new version deletes every older
 * "bw-" cache, so nobody is left with files from the previous build.
 *   v1: Create React App (/static/)   v2: Vite (/assets/)
 */
const VERSION = "v2";
const PAGES = `bw-pages-${VERSION}`;
const API = `bw-api-${VERSION}`;
const STATIC = `bw-static-${VERSION}`;
const KEEP = [PAGES, API, STATIC];
const SHELL = ["/", "/manifest.webmanifest", "/icon-192.png"];
const MAX_STATIC = 60; // old releases' files get dropped after this many
const MAX_API = 120;

self.addEventListener("install", event => {
  event.waitUntil(
    caches
      .open(PAGES)
      .then(c => c.addAll(SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("bw-") && !KEEP.includes(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch other sites
  if (url.pathname === "/sw.js") return;

  if (req.mode === "navigate") event.respondWith(page(req));
  else if (url.pathname.startsWith("/api/")) event.respondWith(api(req));
  else if (url.pathname.startsWith("/assets/")) event.respondWith(staticFile(req));
  else event.respondWith(networkFirst(req, PAGES));
});

async function page(req) {
  try {
    const res = await fetch(req);
    if (res.ok) put(PAGES, req, res.clone());
    return res;
  } catch {
    const cache = await caches.open(PAGES);
    return (await cache.match(req, { ignoreSearch: true })) || (await cache.match("/")) || offlinePage();
  }
}

async function api(req) {
  try {
    const res = await fetch(req);
    // Save good answers only (an error must not replace the last good copy). Skip "no-store" answers.
    if (res.ok && !/no-store/i.test(res.headers.get("Cache-Control") || "")) put(API, req, res.clone(), MAX_API);
    return res;
  } catch (err) {
    const saved = await (await caches.open(API)).match(req, { ignoreSearch: false });
    if (!saved) throw err;
    const headers = new Headers(saved.headers);
    headers.set("X-Bandwagon-Offline", "1");
    return new Response(saved.body, { status: 200, headers });
  }
}

async function staticFile(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) put(STATIC, req, res.clone(), MAX_STATIC);
  return res;
}

async function networkFirst(req, name) {
  try {
    const res = await fetch(req);
    if (res.ok) put(name, req, res.clone());
    return res;
  } catch (err) {
    const hit = await (await caches.open(name)).match(req);
    if (hit) return hit;
    throw err;
  }
}

/** Save a response; with `max`, drop the oldest entries beyond it. */
async function put(name, req, res, max) {
  try {
    const cache = await caches.open(name);
    await cache.put(req, res);
    if (max) {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map(k => cache.delete(k)));
    }
  } catch {
    /* storage full or private mode: just don't save */
  }
}

function offlinePage() {
  return new Response(
    "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Bandwagon</title>" +
      "<body style='background:#1D2329;color:#F4E8C1;font-family:sans-serif;padding:40px 24px;text-align:center'>" +
      "<h1>You're offline</h1><p>Open Bandwagon once with a connection and it will work offline next time.</p>",
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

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
 * BUILD: never edit by hand. `npm run build` (scripts/sw-build.mjs) fills in build/sw.js with a version
 * made from this build's files, and the build's own JS/CSS; the build fails if the line below is missing.
 * Each deploy therefore changes sw.js, so browsers install the new worker. Activating it deletes the
 * previous build's page and /assets/ caches, so nobody is left with files from an older build.
 * Saved API answers (scores, recaps) are kept across deploys: their cache name only changes if the
 * answers' shape changes (then rename API below, and every user's saved answers are dropped once).
 *   v2: saved any 2xx answer   v3: only complete 200s (v2 may hold partial lists, empty rosters...)
 */
const BUILD = { version: "dev", assets: [] }; // __BW_BUILD__
const VERSION = BUILD.version;
const PAGES = `bw-pages-${VERSION}`;
const API = "bw-api-v3";
const STATIC = `bw-static-${VERSION}`;
const KEEP = [PAGES, API, STATIC];
const SHELL = ["/", "/manifest.webmanifest", "/icon-192.png"];
// Saved at install and never dropped by the size limits below: this build's own JS/CSS (so the saved
// home page always opens offline) and the home page, manifest and icon. Exact paths: "/?x=1" isn't "/".
const OWN = new Set([...BUILD.assets, ...SHELL]);
const MAX_STATIC = 60; // fonts and other /assets/ files beyond this many get dropped, oldest first
const MAX_API = 120;
const MAX_PAGES = 30; // other pages and files (privacy page, other icons...) beyond this many, oldest first
// A bad signal can leave a request hanging with no error. After this long the saved copy is shown instead
// (if there is one; if not, the worker keeps waiting and the app's own time limit in src/net.js applies).
const PAGE_WAIT_MS = 8000;
const API_WAIT_MS = 12000;
const RECAP_WAIT_MS = 50000; // recaps can take up to 45 s on the server (api/get-meat.js)

// If saving the home page or this build's files fails (bad signal mid-update), the install fails on
// purpose: the browser keeps the old worker and its offline copy, and tries the update again later.
self.addEventListener("install", event => {
  event.waitUntil(
    Promise.all([saveShell(), caches.open(STATIC).then(c => c.addAll(BUILD.assets))]).then(() => self.skipWaiting()),
  );
});

/**
 * Save the home page, manifest and icon. Each must be a direct 200, and only "/" may be HTML: a missing
 * file is answered with the home page by vercel.json's catch-all, and that must never be saved as the
 * icon or manifest. Any problem fails the install (the old worker stays). Nothing is saved unless all
 * of them are good.
 */
async function saveShell() {
  const answers = await Promise.all(
    SHELL.map(async path => {
      const req = new Request(new URL(path, self.location.origin).href);
      const res = await fetch(req);
      const html = /text\/html/i.test(res.headers.get("Content-Type") || "");
      if (res.status !== 200 || res.redirected || (html && path !== "/"))
        throw new Error(`sw install: ${path} answered ${res.status}${html ? " with HTML" : ""}`);
      return [req, res];
    }),
  );
  const cache = await caches.open(PAGES);
  await Promise.all(answers.map(([req, res]) => cache.put(req, res)));
}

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

  // Saves happen after the answer goes back. They're collected in `saves` and handed to waitUntil,
  // so the browser can't stop the worker half-way through saving (phones do this often).
  const saves = [];
  let answer;
  if (req.mode === "navigate") answer = page(req, saves);
  else if (url.pathname.startsWith("/api/")) answer = api(req, saves);
  else if (url.pathname.startsWith("/assets/")) answer = staticFile(req, saves);
  else answer = networkFirst(req, PAGES, saves, MAX_PAGES);
  event.respondWith(answer);
  // Called right away (not later), which every browser accepts. Waits for the answer, then the saves.
  event.waitUntil(answer.then(() => Promise.all(saves)).catch(() => {}));
});

const SLOW = Symbol("slow");

/**
 * Asks the network. `save(res)` saves a good answer (returning the save's promise, or nothing).
 * If there's no answer within `ms`, or the network fails, `fallback(failed)` gives the saved copy (or null);
 * `failed` is true when there's no connection at all, false when the network is only slow.
 * With no saved copy, a slow request is simply waited for, and a failed one throws.
 * isBad(res) (optional): an answer that arrived but is a failure; the saved copy is used instead, if there is one.
 * An answer that arrives after the saved copy was shown is still saved for next time.
 */
async function withFallback(req, saves, ms, save, fallback, isBad) {
  const live = fetch(req).then(res => ({ res, saving: save(res) }));
  live.catch(() => {}); // a late failure is handled below; don't report it as unhandled
  let timer;
  const slow = new Promise(resolve => (timer = setTimeout(() => resolve(SLOW), ms)));
  try {
    const first = await Promise.race([live, slow]);
    if (first !== SLOW) {
      // The server answered, but with a failure: a saved copy is better than an error (if there is one)
      if (isBad && isBad(first.res)) {
        const saved = await fallback(false);
        if (saved) return saved;
      }
      if (first.saving) saves.push(first.saving);
      return first.res;
    }
  } catch (err) {
    const saved = await fallback(true);
    if (saved) return saved;
    throw err;
  } finally {
    clearTimeout(timer);
  }
  // Slow network: show the saved copy now, and keep the worker alive until the real answer is saved
  const saved = await fallback(false);
  if (saved) {
    saves.push(live.then(x => x.saving).catch(() => {}));
    return saved;
  }
  const { res, saving } = await live;
  if (saving) saves.push(saving);
  return res;
}

function page(req, saves) {
  return withFallback(
    req,
    saves,
    PAGE_WAIT_MS,
    res => (saveable(req, res) ? put(PAGES, req, res.clone(), MAX_PAGES) : undefined),
    async failed => {
      // This page's own saved copy; with no connection at all, the saved home page as a stand-in
      const cache = await caches.open(PAGES);
      return (await cache.match(req, { ignoreSearch: true })) || (failed && (await cache.match("/"))) || null;
    },
  ).catch(() => offlinePage());
}

function api(req, saves) {
  const wait = new URL(req.url).pathname === "/api/get-meat" ? RECAP_WAIT_MS : API_WAIT_MS;
  return withFallback(
    req,
    saves,
    wait,
    res => {
      // Save good answers only (an error must not replace the last good copy). Skip "no-store" answers,
      // and partial ones (e.g. a team list with a league missing) so they don't replace a full saved copy.
      if (
        saveable(req, res) &&
        !/no-store/i.test(res.headers.get("Cache-Control") || "") &&
        res.headers.get("X-Bandwagon-Partial") !== "1"
      )
        return put(API, req, res.clone(), MAX_API);
    },
    async () => {
      const saved = await (await caches.open(API)).match(req, { ignoreSearch: false });
      if (!saved) return null;
      const headers = new Headers(saved.headers);
      headers.set("X-Bandwagon-Offline", "1"); // the app says "showing last saved"
      headers.set("X-Bandwagon-Stale", "1");
      return new Response(saved.body, { status: 200, headers });
    },
    res => res.status >= 500, // a server error: show the saved copy instead (the next Refresh asks again)
  );
}

async function staticFile(req, saves) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (saveable(req, res)) saves.push(put(STATIC, req, res.clone(), MAX_STATIC));
  return res;
}

async function networkFirst(req, name, saves, max) {
  try {
    const res = await fetch(req);
    if (saveable(req, res)) saves.push(put(name, req, res.clone(), max));
    return res;
  } catch (err) {
    const hit = await (await caches.open(name)).match(req);
    if (hit) return hit;
    throw err;
  }
}

/**
 * Only complete, direct, successful answers are saved:
 *  - status exactly 200 (no errors, no 206 partial content, no opaque answers, which have status 0)
 *  - not redirected (browsers refuse a redirected answer when it's used for opening a page)
 *  - for anything that isn't a page: not HTML, unless an .html file was asked for. A missing file
 *    answered with the home page must never be saved as code, a font, a picture or API data.
 */
function saveable(req, res) {
  if (!res || res.status !== 200 || res.redirected) return false;
  if (req.mode === "navigate") return true;
  const html = /text\/html/i.test(res.headers.get("Content-Type") || "");
  return !html || new URL(req.url).pathname.endsWith(".html");
}

/**
 * Save a response; with `max`, drop the oldest entries beyond it (re-saving an entry makes it the newest).
 * The files in OWN (this build's JS/CSS, the home page, manifest and icon) are never dropped.
 */
async function put(name, req, res, max) {
  try {
    const cache = await caches.open(name);
    await cache.put(req, res);
    if (max) {
      const keys = await cache.keys();
      const droppable = keys.filter(k => {
        const u = new URL(k.url);
        return !OWN.has(u.pathname + u.search);
      });
      const over = Math.max(0, keys.length - max);
      await Promise.all(droppable.slice(0, over).map(k => cache.delete(k)));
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

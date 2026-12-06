// Tests for the public/sw.js fixes from the review of 4 Dec 2026 (all five applied). Run with: npm run test:api
// Fix 1: saves kept alive with waitUntil. 2: the build's own JS/CSS kept. 3: version made at build time.
// 4: safe updates after a deploy. 5: only good answers saved.
//
// The fake browser here is closer to the real one than the one in sw.test.mjs:
//  - fetch events have waitUntil, and saving can be made slow (like a real phone's storage)
//  - a re-saved entry moves to the end of the cache (as the Cache API spec says)
//  - cache.put refuses 206 partial answers, and addAll fails if any file fails (both as in browsers)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ORIGIN = "https://www.bandwagon.news";
const SOURCE = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

/**
 * A fresh service worker. `net(req)` plays the network; `slowSave` delays every cache write (ms).
 * `timeScale` speeds up the worker's own timers (0.001: its 12 s wait takes 12 ms).
 */
function load(net, { code = SOURCE, slowSave = 0, timeScale = 1 } = {}) {
  const stores = new Map();
  const keyOf = r => new URL(typeof r === "string" ? r : r.url, ORIGIN).href;
  const bare = href => {
    const u = new URL(href);
    return u.origin + u.pathname;
  };
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    const put = async (req, res) => {
      if (slowSave) await new Promise(r => setTimeout(r, slowSave));
      if (res.status === 206) throw new TypeError("Cache.put: partial response (206) not allowed");
      const k = keyOf(req);
      m.delete(k); // re-saving moves the entry to the end, like the real Cache API
      m.set(k, res);
    };
    return {
      put,
      match: async (req, o = {}) => {
        const k = keyOf(req);
        for (const [key, v] of m) if (o.ignoreSearch ? bare(key) === bare(k) : key === k) return v.clone();
      },
      keys: async () => [...m.keys()].map(url => new Request(url)),
      delete: async k => m.delete(keyOf(k)),
      addAll: async urls => {
        const answers = await Promise.all(urls.map(u => net({ url: keyOf(u), mode: "cors", method: "GET" })));
        if (answers.some(r => !r.ok)) throw new TypeError("Cache.addAll: a file failed");
        await Promise.all(answers.map((r, i) => put(urls[i], r)));
      },
    };
  };
  const listeners = {};
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (t, fn) => {
      listeners[t] = fn;
    },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const ctx = {
    self,
    caches: { open, keys: async () => [...stores.keys()], delete: async k => stores.delete(k) },
    fetch: net,
    URL,
    Headers,
    Response,
    Request,
    console,
    Promise,
    setTimeout: (fn, ms) => setTimeout(fn, ms * timeScale),
    clearTimeout,
  };
  vm.runInNewContext(code, ctx);

  /** One request through the worker: { res, waits } (res undefined if the worker let the browser handle it). */
  async function request(path, { mode = "cors", method = "GET" } = {}) {
    let answer;
    const waits = [];
    listeners.fetch({
      request: { url: new URL(path, ORIGIN).href, mode, method },
      respondWith: p => {
        answer = p;
      },
      waitUntil: p => waits.push(p),
    });
    return { res: answer && (await answer), waits };
  }
  /** Fire "install" or "activate" and wait for its work (rejects if the work fails). */
  async function lifecycle(type) {
    let work;
    listeners[type]({ waitUntil: p => (work = p) });
    await work;
  }
  /** The cache whose name starts with `prefix` (e.g. "bw-api-"), as a Map of URL → Response. */
  const store = prefix => [...stores].find(([name]) => name.startsWith(prefix))?.[1] || new Map();
  return { request, lifecycle, stores, store };
}

/** Wait for a request's saves: those handed to waitUntil, plus a short pause for un-awaited ones. */
async function finish({ waits }) {
  await Promise.all(waits);
  await new Promise(r => setTimeout(r, 15));
}

const ok = (body, type, headers = {}) =>
  new Response(body, { status: 200, headers: { "Content-Type": type, ...headers } });
const html = body => ok(body, "text/html; charset=utf-8");
const js = body => ok(body, "text/javascript");
const json = (body, headers) => ok(JSON.stringify(body), "application/json", headers);
const offline = async () => {
  throw new TypeError("Failed to fetch");
};
const build = () => import("../scripts/sw-build.mjs"); // the build-time helper (fix 3)
/** A healthy site: the home page, manifest and icon with their real types; anything else is JS. */
const shellOrJs = req => {
  const path = new URL(req.url).pathname;
  if (path === "/") return html("<html>home</html>");
  if (path === "/manifest.webmanifest") return ok("{}", "application/manifest+json");
  if (path === "/icon-192.png") return ok("png", "image/png");
  return js("app");
};

// ---------------------------------------------------------------------------------------------
// Fix 1: every background save is handed to event.waitUntil, so the browser can't stop the worker
// half-way through saving. The answer itself must still come back before the save finishes.
// ---------------------------------------------------------------------------------------------
for (const [kind, path, mode, answer] of [
  ["API answers", "/api/scores?teamId=21&sport=NFL", "cors", () => json({ score: 1 })],
  ["pages", "/", "navigate", () => html("<html>home</html>")],
  ["/assets/ files", "/assets/index-AAA.js", "cors", () => js("code")],
  ["icons and other files", "/icon-192.png", "cors", () => ok("png", "image/png")],
]) {
  test(`fix 1: saving ${kind} is kept alive with waitUntil, without delaying the answer`, async () => {
    const sw = load(async () => answer(), { slowSave: 30 });
    const r = await sw.request(path, { mode });
    assert.equal(r.res.status, 200);
    assert.ok(
      [...sw.stores.values()].every(m => m.size === 0),
      "the answer came back before saving finished",
    );
    assert.ok(r.waits.length >= 1, "the save was handed to event.waitUntil");
    await Promise.all(r.waits); // only what the browser is told to wait for, no extra pause
    assert.ok(
      [...sw.stores.values()].some(m => m.has(new URL(path, ORIGIN).href)),
      "saved once waitUntil settles",
    );
  });
}

// ---------------------------------------------------------------------------------------------
// Fix 2: the size limits. The API limit (120) lives in its own cache, so it can never drop the
// saved home page. The /assets/ limit must never drop the current build's own JS/CSS (the saved
// home page needs them to open offline).
// ---------------------------------------------------------------------------------------------
test("fix 2: 130 different API answers keep the newest 120 and never touch the home page", async () => {
  const sw = load(async req => (req.url.endsWith("/") ? html("<html>home</html>") : json({ u: req.url })));
  await sw.lifecycle("install");
  for (let i = 0; i < 130; i++) await finish(await sw.request(`/api/scores?teamId=${i}&sport=NFL`));
  const api = sw.store("bw-api-");
  assert.equal(api.size, 120);
  assert.ok(!api.has(`${ORIGIN}/api/scores?teamId=0&sport=NFL`), "oldest dropped");
  assert.ok(api.has(`${ORIGIN}/api/scores?teamId=129&sport=NFL`), "newest kept");
  assert.ok(sw.store("bw-pages-").has(`${ORIGIN}/`), "home page still saved");
});

test("fix 2: a team checked again counts as new, so it isn't the next one dropped", async () => {
  const sw = load(async req => json({ u: req.url }));
  const team = i => `/api/scores?teamId=${i}&sport=NFL`;
  for (let i = 0; i < 120; i++) await finish(await sw.request(team(i)));
  await finish(await sw.request(team(0))); // the user's own team, refreshed
  await finish(await sw.request(team(500))); // one more pushes the cache over 120
  const api = sw.store("bw-api-");
  assert.ok(api.has(`${ORIGIN}${team(0)}`), "refreshed team kept");
  assert.ok(!api.has(`${ORIGIN}${team(1)}`), "least recently saved dropped instead");
});

test("pages limit: 60 different pages keep the newest 30, never dropping the home page, manifest or icon", async () => {
  let online = true;
  const sw = load(async req => (online ? shellOrJs(req) : offline()));
  await sw.lifecycle("install");
  for (let i = 0; i < 30; i++) await finish(await sw.request(`/team/${i}`, { mode: "navigate" }));
  for (let i = 0; i < 30; i++) await finish(await sw.request(`/?team=${i}`, { mode: "navigate" })); // "/" with extras
  const pages = sw.store("bw-pages-");
  assert.equal(pages.size, 30, "capped");
  for (const p of ["/", "/manifest.webmanifest", "/icon-192.png"]) assert.ok(pages.has(ORIGIN + p), `${p} kept`);
  assert.ok(!pages.has(`${ORIGIN}/team/0`), "oldest page dropped");
  assert.ok(!pages.has(`${ORIGIN}/?team=0`), "'/?team=0' isn't protected like '/'");
  assert.ok(pages.has(`${ORIGIN}/?team=29`), "newest kept");
  online = false;
  assert.equal(await (await sw.request("/team/0", { mode: "navigate" })).res.text(), "<html>home</html>");
});

test("fix 2: the build's own JS/CSS are saved at install and never dropped by the /assets/ limit", async () => {
  const { injectBuildInfo } = await build();
  const assets = ["/assets/index-AAA.js", "/assets/index-AAA.css"];
  const code = injectBuildInfo(SOURCE, { version: "t1", assets });
  let online = true;
  const sw = load(async req => (online ? shellOrJs(req) : offline()), { code });
  await sw.lifecycle("install");
  for (const a of assets) assert.ok(sw.store("bw-static-").has(ORIGIN + a), `${a} saved at install`);

  for (let i = 0; i < 100; i++) await finish(await sw.request(`/assets/font-${i}.woff2`)); // lots of font files
  for (const a of assets) assert.ok(sw.store("bw-static-").has(ORIGIN + a), `${a} survived the limit`);

  online = false;
  assert.equal(await (await sw.request("/", { mode: "navigate" })).res.text(), "<html>home</html>");
  assert.equal(await (await sw.request("/assets/index-AAA.js")).res.text(), "app");
});

// ---------------------------------------------------------------------------------------------
// Fix 3: the cache version is made at build time from the build's files, not typed by hand.
// public/sw.js keeps a marker line; scripts/sw-build.mjs (a small Vite plugin) fills it in build/sw.js.
// ---------------------------------------------------------------------------------------------
test("fix 3: public/sw.js has the build marker instead of a hand-typed version", () => {
  assert.match(SOURCE, /__BW_BUILD__/);
  assert.doesNotMatch(SOURCE, /const VERSION = "v\d+";/);
});

test("fix 3: the version comes from the build's file names: same files, same version", async () => {
  const { buildVersion } = await build();
  const a = buildVersion(["/assets/index-AAA.js", "/assets/index-AAA.css"]);
  assert.equal(a, buildVersion(["/assets/index-AAA.css", "/assets/index-AAA.js"]), "order doesn't matter");
  assert.notEqual(a, buildVersion(["/assets/index-BBB.js", "/assets/index-AAA.css"]), "new code, new version");
  assert.match(a, /^[a-z0-9]{8,16}$/, "short and safe for a cache name");
});

test("fix 3: filling in the marker works, and fails loudly if the marker is missing", async () => {
  const { injectBuildInfo } = await build();
  const out = injectBuildInfo(SOURCE, { version: "abc123", assets: ["/assets/index-AAA.js"] });
  assert.doesNotMatch(out, /"dev"/);
  assert.match(out, /abc123/);
  assert.match(out, /\/assets\/index-AAA\.js/);
  assert.throws(() => injectBuildInfo("const x = 1;", { version: "abc123", assets: [] }), /__BW_BUILD__/);
});

test("fix 3: activating a new build deletes every other build's caches, keeps its own and other sites'", async () => {
  const { injectBuildInfo } = await build();
  const code = injectBuildInfo(SOURCE, { version: "new1", assets: [] });
  const sw = load(async () => html(""), { code });
  for (const name of [
    "bw-pages-v2",
    "bw-api-v2",
    "bw-api-v3",
    "bw-static-v2",
    "bw-api-old9",
    "bw-pages-new1",
    "someone-else",
  ])
    sw.stores.set(name, new Map());
  await sw.lifecycle("activate");
  // bw-api-v3 stays: saved scores and recaps don't depend on the build, so a deploy doesn't wipe them.
  // bw-api-v2 goes: it was saved under the old, looser rules.
  assert.deepEqual([...sw.stores.keys()].sort(), ["bw-api-v3", "bw-pages-new1", "someone-else"]);
});

test("fix 3: vite.config.mjs runs the sw build step", async () => {
  const { default: config } = await import("../vite.config.mjs");
  assert.ok(config.plugins.flat().some(p => p?.name === "bandwagon-sw-build"));
});
// ---------------------------------------------------------------------------------------------
// Fix 4: getting updates after a deploy.
// ---------------------------------------------------------------------------------------------
test("fix 4: if saving the home page fails during install, the install fails (the old worker stays)", async () => {
  const sw = load(offline);
  await assert.rejects(sw.lifecycle("install"));
});

test("install: the home page, manifest and icon are all saved when the site answers properly", async () => {
  const sw = load(async req => shellOrJs(req));
  await sw.lifecycle("install");
  const pages = sw.store("bw-pages-");
  for (const p of ["/", "/manifest.webmanifest", "/icon-192.png"]) assert.ok(pages.has(ORIGIN + p), `${p} saved`);
  assert.equal(await pages.get(`${ORIGIN}/icon-192.png`).clone().text(), "png");
});

test("install: an icon or manifest answered with the home page (HTML) fails the install, nothing saved", async () => {
  for (const missing of ["/icon-192.png", "/manifest.webmanifest"]) {
    const sw = load(async req => (new URL(req.url).pathname === missing ? html("<html>home</html>") : shellOrJs(req)));
    await assert.rejects(sw.lifecycle("install"), /with HTML/, `${missing} as HTML is refused`);
    assert.equal(sw.store("bw-pages-").size, 0, "nothing half-saved");
  }
});

test("install: a redirected or non-200 shell file fails the install", async () => {
  const redirected = () => {
    const r = ok("png", "image/png");
    Object.defineProperty(r, "redirected", { value: true });
    return r;
  };
  for (const bad of [redirected, () => new Response("gone", { status: 404 })]) {
    const sw = load(async req => (new URL(req.url).pathname === "/icon-192.png" ? bad() : shellOrJs(req)));
    await assert.rejects(sw.lifecycle("install"));
  }
});

/** Fakes for the page side: navigator.serviceWorker and document. */
function pageFakes({ hadController, activeWorker = false }) {
  const on = {};
  const sw = {
    controller: hadController ? {} : null,
    addEventListener: (t, fn) => (on[t] = fn),
  };
  const docOn = {};
  const doc = { visibilityState: "visible", addEventListener: (t, fn) => (docOn[t] = fn) };
  const calls = { reload: 0, update: 0 };
  const registration = { active: activeWorker ? {} : null, update: async () => calls.update++ };
  const fire = t => on[t]?.();
  const clock = { t: 1_000_000 };
  const setVisible = v => {
    doc.visibilityState = v ? "visible" : "hidden";
    docOn.visibilitychange?.();
  };
  // Off screen for `ms`, then back
  const away = ms => {
    setVisible(false);
    clock.t += ms;
    setVisible(true);
  };
  const opts = () => ({
    serviceWorker: sw,
    document: doc,
    registration,
    reload: () => calls.reload++,
    now: () => clock.t,
  });
  return { sw, doc, registration, calls, fire, setVisible, away, opts, reload: () => calls.reload++ };
}
const updates = () => import("../src/sw-update.js"); // the page-side helper (fix 4)

test("fix 4: a new version taking over reloads the app the next time it's opened, never mid-read", async () => {
  const { watchForUpdates, AWAY_MS } = await updates();
  const f = pageFakes({ hadController: true });
  watchForUpdates(f.opts());
  f.fire("controllerchange");
  assert.equal(f.calls.reload, 0, "not while the user is looking");
  f.away(AWAY_MS);
  assert.equal(f.calls.reload, 1, "reloaded when they come back after a while");
  f.away(AWAY_MS);
  assert.equal(f.calls.reload, 1, "only once");
});

test("fix 4: a quick switch to another app and back never reloads (nothing in progress is lost)", async () => {
  const { watchForUpdates, AWAY_MS } = await updates();
  const f = pageFakes({ hadController: true });
  watchForUpdates(f.opts());
  f.fire("controllerchange");
  f.away(3000); // checked a text
  f.away(AWAY_MS - 1); // just under the limit
  assert.equal(f.calls.reload, 0, "short trips away never reload");
  f.away(AWAY_MS);
  assert.equal(f.calls.reload, 1, "a real break picks up the new version");
});

test("fix 4: coming back on screen without having been hidden first never reloads", async () => {
  const { watchForUpdates } = await updates();
  const f = pageFakes({ hadController: true });
  watchForUpdates(f.opts());
  f.fire("controllerchange");
  f.setVisible(true);
  assert.equal(f.calls.reload, 0);
});

test("fix 4: the very first install (nothing in control before) never reloads", async () => {
  const { watchForUpdates } = await updates();
  const f = pageFakes({ hadController: false });
  watchForUpdates(f.opts());
  f.fire("controllerchange");
  f.away(60 * 60 * 1000);
  assert.equal(f.calls.reload, 0);
});

test("fix 4: after a hard refresh (page not controlled, worker active) an update still reloads later", async () => {
  const { watchForUpdates, AWAY_MS } = await updates();
  const f = pageFakes({ hadController: false, activeWorker: true });
  watchForUpdates(f.opts());
  f.fire("controllerchange"); // a deploy's new worker takes over this page
  assert.equal(f.calls.reload, 0, "not while the user is looking");
  f.away(AWAY_MS);
  assert.equal(f.calls.reload, 1, "the new version is picked up");
});

test("fix 4: coming back to an app left open asks for a new version", async () => {
  const { watchForUpdates } = await updates();
  const f = pageFakes({ hadController: true });
  watchForUpdates(f.opts());
  f.away(1000);
  assert.equal(f.calls.update, 1);
});

// ---------------------------------------------------------------------------------------------
// Fix 5: never save error, partial, opaque, redirected or wrong-type answers.
// ---------------------------------------------------------------------------------------------
test("fix 5: a missing /assets/ file answered with the home page (200, HTML) is not saved as code", async () => {
  let calls = 0;
  const sw = load(async () => {
    calls++;
    return html("<html>home</html>"); // what vercel.json's catch-all rewrite sends for a missing file today
  });
  await finish(await sw.request("/assets/index-OLD.js"));
  assert.equal(sw.store("bw-static-").size, 0);
  await finish(await sw.request("/assets/index-OLD.js"));
  assert.equal(calls, 2, "asked the network again instead of using a bad saved copy");
});

test("fix 5: vercel.json doesn't answer missing /assets/ files with the home page", () => {
  const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const catchAll = vercel.rewrites.find(r => r.destination === "/");
  assert.ok(catchAll, "the app's catch-all rewrite exists");
  assert.match(catchAll.source, /assets/, "it leaves /assets/ out");
  // Vercel reads `source` as a whole-path pattern; check which paths still get the app (index.html)
  const toApp = new RegExp(`^${catchAll.source}$`);
  for (const p of ["/", "/schedule", "/team/21", "/settings/teams", "/privacy", "/assets-old", "/apis", "/x/assets/y"])
    assert.ok(toApp.test(p), `${p} still opens the app`);
  for (const p of ["/assets/index-OLD.js", "/assets/font.woff2", "/api/scores", "/api/nope"])
    assert.ok(!toApp.test(p), `${p} is not answered with the app`);
  // /api/ goes straight to the API functions: Vercel finds them before applying rewrites, and no rewrite
  // touches /api/ (the old "/api/(.*)" → "/api/$1" rule did nothing and was removed)
  assert.equal(
    vercel.rewrites.some(r => new RegExp(`^${r.source}$`).test("/api/scores")),
    false,
  );
});

test("fix 5: an icon or other file answered with the home page is not saved either", async () => {
  const sw = load(async () => html("<html>home</html>"));
  await finish(await sw.request("/icon-old.png"));
  assert.ok([...sw.stores.values()].every(m => m.size === 0));
});

test("fix 4: a second update in the same visit also waits for the next return", async () => {
  const { watchForUpdates, AWAY_MS } = await updates();
  const f = pageFakes({ hadController: false });
  watchForUpdates(f.opts());
  f.fire("controllerchange"); // first install: no reload
  f.fire("controllerchange"); // a deploy while the app is open
  assert.equal(f.calls.reload, 0, "not while the user is looking");
  f.setVisible(false);
  assert.equal(f.calls.reload, 0, "not while hidden either");
  f.away(AWAY_MS);
  assert.equal(f.calls.reload, 1);
});

test("fix 5: a redirected page answer is not saved (browsers refuse it for an offline page)", async () => {
  let mode = "good";
  const sw = load(async () => {
    if (mode === "offline") return offline();
    const res = html(mode === "good" ? "<html>home</html>" : "<html>moved</html>");
    if (mode === "redirected") Object.defineProperty(res, "redirected", { value: true });
    return res;
  });
  await finish(await sw.request("/", { mode: "navigate" }));
  mode = "redirected";
  await finish(await sw.request("/", { mode: "navigate" }));
  mode = "offline";
  assert.equal(await (await sw.request("/", { mode: "navigate" })).res.text(), "<html>home</html>");
});

test("fix 5: an API answer marked X-Bandwagon-Partial doesn't replace the last full one", async () => {
  let mode = "full";
  const sw = load(async () => {
    if (mode === "full") return json({ teams: ["a", "b", "c"], failed: [] });
    if (mode === "partial") return json({ teams: ["a"], failed: ["ENG1"] }, { "X-Bandwagon-Partial": "1" });
    return offline();
  });
  await finish(await sw.request("/api/teams?sport=SOCCER"));
  mode = "partial";
  const partial = await sw.request("/api/teams?sport=SOCCER");
  assert.deepEqual((await partial.res.json()).teams, ["a"], "the partial answer is still shown live");
  await finish(partial);
  mode = "offline";
  assert.deepEqual((await (await sw.request("/api/teams?sport=SOCCER")).res.json()).teams, ["a", "b", "c"]);
});

// ---------------------------------------------------------------------------------------------
// Slow network (hardening-2): a request that hangs falls back to the saved copy instead of waiting forever.
// The worker's timers run 1000x faster here: its 8 s page wait is 8 ms, the 12 s API wait 12 ms,
// the 50 s recap wait 50 ms.
// ---------------------------------------------------------------------------------------------
const later = (ms, make) => new Promise(r => setTimeout(() => r(make()), ms));
const FAST = { timeScale: 0.001 };

test("slow network: a hanging API request shows the saved copy, and the late answer is still saved", async () => {
  let mode = "fast";
  const sw = load(async () => (mode === "fast" ? json({ v: "old" }) : later(40, () => json({ v: "new" }))), FAST);
  await finish(await sw.request("/api/scores?teamId=21&sport=NFL"));
  mode = "slow";
  const r = await sw.request("/api/scores?teamId=21&sport=NFL");
  assert.equal(r.res.headers.get("X-Bandwagon-Offline"), "1", "marked as the saved copy");
  assert.deepEqual(await r.res.json(), { v: "old" });
  await Promise.all(r.waits); // the worker is kept alive until the real answer is saved
  const saved = sw.store("bw-api-").get(`${ORIGIN}/api/scores?teamId=21&sport=NFL`);
  assert.deepEqual(await saved.clone().json(), { v: "new" }, "next time the newer answer is used");
});

test("slow network: with nothing saved, a slow API request is simply waited for", async () => {
  const sw = load(async () => later(40, () => json({ v: "new" })), FAST);
  const r = await sw.request("/api/scores?teamId=21&sport=NFL");
  assert.equal(r.res.headers.get("X-Bandwagon-Offline"), null);
  assert.deepEqual(await r.res.json(), { v: "new" });
});

test("slow network: recaps get longer (they can take 45 s on the server) before the saved copy is used", async () => {
  let mode = "fast";
  const sw = load(async () => (mode === "fast" ? json({ v: "old" }) : later(30, () => json({ v: "new" }))), FAST);
  await finish(await sw.request("/api/get-meat?teamId=21&sport=NFL"));
  mode = "slow"; // 30 s: too slow for scores, fine for a recap
  const r = await sw.request("/api/get-meat?teamId=21&sport=NFL");
  assert.deepEqual(await r.res.json(), { v: "new" });
});

test("slow network: a hanging page opens the saved copy; with nothing saved it waits for the real page", async () => {
  let n = 0;
  const sw = load(async () => {
    const body = `<html>visit ${++n}</html>`;
    return later(30, () => html(body)); // every answer takes 30 s; pages wait 8 s
  }, FAST);
  const first = await sw.request("/", { mode: "navigate" });
  assert.equal(await first.res.text(), "<html>visit 1</html>", "nothing saved yet: waited for the real page");
  await finish(first);
  const second = await sw.request("/", { mode: "navigate" });
  assert.equal(await second.res.text(), "<html>visit 1</html>", "saved copy shown instead of waiting");
});

test("slow network: another page isn't swapped for the saved home page (that's only for no connection)", async () => {
  let mode = "fast";
  const sw = load(async req => {
    if (mode === "offline") return offline();
    const body = new URL(req.url).pathname === "/" ? "<html>home</html>" : "<html>privacy</html>";
    return mode === "fast" ? html(body) : later(30, () => html(body));
  }, FAST);
  await finish(await sw.request("/", { mode: "navigate" })); // only the home page is saved
  mode = "slow";
  assert.equal(await (await sw.request("/privacy", { mode: "navigate" })).res.text(), "<html>privacy</html>");
  mode = "offline";
  assert.equal(await (await sw.request("/terms", { mode: "navigate" })).res.text(), "<html>home</html>");
});

test("network failure with nothing saved: pages get the offline page, API requests fail", async () => {
  const sw = load(offline, FAST);
  assert.equal((await sw.request("/", { mode: "navigate" })).res.status, 503);
  await assert.rejects(sw.request("/api/scores?teamId=21&sport=NFL"));
});

test("fix 5: 206 partial, opaque and error answers are never saved", async () => {
  const opaque = { ok: false, status: 0, type: "opaque", headers: new Headers(), clone: () => opaque };
  for (const [label, path, answer] of [
    ["206 /assets/", "/assets/video.mp4", () => new Response("part", { status: 206 })],
    ["206 API", "/api/scores?teamId=1&sport=NFL", () => new Response("{}", { status: 206 })],
    ["opaque icon", "/icon-512.png", () => opaque],
    ["network error", "/icon-48.png", () => Response.error()],
    ["502 API", "/api/get-meat?teamId=1&sport=NFL", () => new Response("{}", { status: 502 })],
    ["404 page", "/nope", () => new Response("no", { status: 404 })],
  ]) {
    const sw = load(async () => answer());
    await finish(await sw.request(path, { mode: path === "/nope" ? "navigate" : "cors" }));
    assert.ok(
      [...sw.stores.values()].every(m => m.size === 0),
      `${label}: nothing saved`,
    );
  }
});

test("build: the fonts a stylesheet loads are saved at install too (woff2 only, no duplicates, only /assets/)", async () => {
  const { fontAssets, installAssets } = await build();
  const css =
    "@font-face{src:url(/assets/b-400-AAA.woff2) format(woff2),url(/assets/b-400-AAA.woff) format(woff)}" +
    '@font-face{src:url("/assets/b-700-BBB.woff2") format("woff2")}' +
    "@font-face{src:url(/assets/b-400-AAA.woff2)}" +
    "@font-face{src:url(https://elsewhere.example/x.woff2)}";
  assert.deepEqual(fontAssets(css), ["/assets/b-400-AAA.woff2", "/assets/b-700-BBB.woff2"]);

  const html =
    '<script type="module" src="/assets/index-1.js"></script><link rel="stylesheet" href="/assets/index-1.css">';
  const files = { "/assets/index-1.css": css };
  assert.deepEqual(
    installAssets(html, p => files[p]),
    ["/assets/b-400-AAA.woff2", "/assets/b-700-BBB.woff2", "/assets/index-1.css", "/assets/index-1.js"],
  );
});

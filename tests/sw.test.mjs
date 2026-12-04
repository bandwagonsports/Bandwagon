// Tests for public/sw.js (the offline helper) — runs it in node with a fake network and fake storage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ORIGIN = "https://www.bandwagon.news";
const code = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

/** A fresh service worker with its own fake caches; `net` decides what the network does. */
function load(net) {
  const stores = new Map();
  const keyOf = (r, ignoreSearch) => {
    const u = new URL(typeof r === "string" ? r : r.url, ORIGIN);
    return ignoreSearch ? u.origin + u.pathname : u.href;
  };
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      put: async (req, res) => {
        m.set(keyOf(req), res);
      },
      match: async (req, o = {}) => {
        for (const [k, v] of m)
          if (o.ignoreSearch ? keyOf(k, true) === keyOf(req, true) : k === keyOf(req)) return v.clone();
      },
      keys: async () => [...m.keys()],
      delete: async k => m.delete(k),
      addAll: async () => {},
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
  };
  vm.runInNewContext(code, ctx);

  /** Run one request through the worker; resolves to its Response, or undefined if it lets the browser handle it. */
  async function request(path, { mode = "cors", method = "GET" } = {}) {
    let answer;
    listeners.fetch({
      request: { url: new URL(path, ORIGIN).href, mode, method },
      respondWith: p => {
        answer = p;
      },
    });
    return answer;
  }
  return { request, stores };
}

const json = (body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", Date: "Fri, 04 Dec 2026 15:00:00 GMT", ...headers },
  });
const offline = async () => {
  throw new TypeError("Failed to fetch");
};
const settle = () => new Promise(r => setTimeout(r, 10)); // let the background save finish

test("API: online answers pass through; offline gets the last saved copy, marked offline", async () => {
  let online = true;
  const sw = load(async () => (online ? json({ score: 1 }) : offline()));
  const live = await sw.request("/api/scores?teamId=21&sport=NFL");
  assert.equal(live.headers.get("X-Bandwagon-Offline"), null);
  assert.deepEqual(await live.json(), { score: 1 });
  await settle();

  online = false;
  const saved = await sw.request("/api/scores?teamId=21&sport=NFL");
  assert.equal(saved.headers.get("X-Bandwagon-Offline"), "1");
  assert.deepEqual(await saved.json(), { score: 1 });
  assert.equal(saved.headers.get("Date"), "Fri, 04 Dec 2026 15:00:00 GMT"); // the app shows how old it is
});

test("API: a different team is not answered with another team's saved data", async () => {
  let online = true;
  const sw = load(async () => (online ? json({ team: 21 }) : offline()));
  await sw.request("/api/scores?teamId=21&sport=NFL");
  await settle();
  online = false;
  await assert.rejects(sw.request("/api/scores?teamId=13&sport=NBA"));
});

test("API: errors and no-store answers never replace the saved copy", async () => {
  let mode = "good";
  const sw = load(async () => {
    if (mode === "good") return json({ v: "good" });
    if (mode === "error") return new Response("{}", { status: 502 });
    if (mode === "nostore") return json({ v: "bad" }, { "Cache-Control": "no-store" });
    return offline();
  });
  await sw.request("/api/get-meat?teamId=21&sport=NFL");
  await settle();
  mode = "error";
  await sw.request("/api/get-meat?teamId=21&sport=NFL");
  await settle();
  mode = "nostore";
  await sw.request("/api/get-meat?teamId=21&sport=NFL");
  await settle();
  mode = "offline";
  assert.deepEqual(await (await sw.request("/api/get-meat?teamId=21&sport=NFL")).json(), { v: "good" });
});

test("pages: offline falls back to the saved home page, or a friendly offline page", async () => {
  let online = true;
  const sw = load(async () => (online ? new Response("<html>home</html>", { status: 200 }) : offline()));
  online = false;
  const none = await sw.request("/", { mode: "navigate" });
  assert.equal(none.status, 503);
  assert.match(await none.text(), /You're offline/);

  online = true;
  await sw.request("/", { mode: "navigate" });
  await settle();
  online = false;
  assert.equal(await (await sw.request("/schedule", { mode: "navigate" })).text(), "<html>home</html>");
});

test("leaves other sites and non-GET requests alone", async () => {
  const sw = load(async () => json({}));
  assert.equal(await sw.request("https://site.api.espn.com/x"), undefined);
  assert.equal(await sw.request("/api/scores", { method: "POST" }), undefined);
});

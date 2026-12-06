// Shared fakes for the API handler tests: a fake ESPN, a fake Gemini, a fake Upstash and a fake Vercel `res`.
// The real handlers run unchanged; only global fetch is replaced.
import { vi } from "vitest";

const DAY = 86400000;
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/";
const GEMINI = /generativelanguage\.googleapis\.com\/v1beta\/models\/([^:]+):generateContent/;

export const json = (body, status = 200) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/** ESPN's /teams answer for a league. */
export const teamList = teams => ({ sports: [{ leagues: [{ teams: teams.map(team => ({ team })) }] }] });

export const NFL_TEAMS = teamList([
  {
    id: "21",
    name: "Eagles",
    displayName: "Philadelphia Eagles",
    abbreviation: "PHI",
    location: "Philadelphia",
    color: "004C54",
    alternateColor: "A5ACAF",
  },
  { id: "6", name: "Cowboys", displayName: "Dallas Cowboys", abbreviation: "DAL", location: "Dallas", color: "003594" },
]);

/** One ESPN schedule event from the Eagles' point of view. */
export function event(
  id,
  { daysAgo = 0, us = 0, them = 0, done = true, oppId = "6", opp = "Dallas Cowboys", home = false } = {},
) {
  return {
    id,
    date: new Date(Date.now() - daysAgo * DAY).toISOString(),
    competitions: [
      {
        status: {
          type: { completed: done, state: done ? "post" : "pre", name: done ? "STATUS_FINAL" : "STATUS_SCHEDULED" },
        },
        competitors: [
          {
            team: { id: "21", displayName: "Philadelphia Eagles" },
            homeAway: home ? "home" : "away",
            score: String(us),
          },
          {
            team: { id: oppId, displayName: opp, abbreviation: opp.slice(0, 3).toUpperCase() },
            homeAway: home ? "away" : "home",
            score: String(them),
          },
        ],
      },
    ],
  };
}

export const EAGLES_SCHEDULE = {
  team: { displayName: "Philadelphia Eagles", recordSummary: "4-7" },
  season: { displayName: "2026 NFL" },
  events: [
    event("1", { daysAgo: 12, us: 11, them: 19, opp: "New York Giants", oppId: "19", home: true }),
    event("2", { daysAgo: 5, us: 39, them: 38 }),
    event("3", { daysAgo: -2, done: false, opp: "Arizona Cardinals", oppId: "22" }),
  ],
};

export const RECAP = {
  whatYouMissed: "The Eagles edged the Cowboys 39-38 in Dallas.",
  hotTakes: ["OFFENSE", "DEFENSE", "COACHING", "MOMENTUM", "OVERALL"].map((label, i) => ({
    label,
    rating: ["A", "D", "B", "B+", "C+"][i],
    take: `${label.toLowerCase()} take.`,
  })),
  waterCooler: ["One-point win in Dallas.", "Arizona is next."],
};
export const PASS = { verdict: "PASS", fixes: [] };

/** A Gemini generateContent answer carrying `body` as its JSON text. */
export const geminiAnswer = (body, model = "gemini-3.5-flash-lite") =>
  json({
    modelVersion: model,
    candidates: [{ content: { parts: [{ text: typeof body === "string" ? body : JSON.stringify(body) }] } }],
  });

/**
 * Installs a fake fetch.
 *  espn:   { "football/nfl/teams?limit=1000": body | Response | () => Response, ... } (path after /sports/)
 *  gemini: array of answers handed out in order (writer first, then fact checker), or a function
 *          (model, body, init) → Response (init.signal is the request's abort signal)
 *  redis:  function (commands) → Response, for the Upstash pipeline
 * Anything not listed answers 404. Returns { fetch, calls } where calls lists every URL asked for.
 */
export function fakeUpstream({ espn = {}, gemini = [], redis } = {}) {
  const calls = { espn: [], gemini: [], redis: [] };
  const queue = Array.isArray(gemini) ? [...gemini] : null;
  const fetch = vi.fn(async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith(ESPN)) {
      const path = u.slice(ESPN.length);
      calls.espn.push(path);
      const hit = espn[path];
      if (hit === undefined) return json({ error: "no such fake" }, 404);
      if (typeof hit === "function") return hit();
      if (hit instanceof Response) return hit.clone();
      return json(hit);
    }
    const m = u.match(GEMINI);
    if (m) {
      const body = JSON.parse(init.body);
      calls.gemini.push({ model: m[1], body, headers: init.headers, signal: init.signal });
      if (queue) {
        const next = queue.shift();
        if (!next) throw new Error("test gave Gemini no more answers");
        return typeof next === "function" ? next() : next;
      }
      return gemini(m[1], body, init);
    }
    if (u.endsWith("/pipeline") && redis) {
      const cmds = JSON.parse(init.body);
      calls.redis.push(cmds);
      return redis(cmds);
    }
    return json({ error: "unexpected request in test: " + u }, 404);
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, calls };
}

/**
 * A tiny working Upstash for the `redis` option above: handles INCR, DECR, EXPIRE, TTL and GET in a pipeline.
 * `store` holds the counts, so a test can read or preset them.
 */
export function fakeRedis(store = new Map()) {
  const run = ([cmd, key]) => {
    if (cmd === "INCR") store.set(key, (store.get(key) || 0) + 1);
    if (cmd === "DECR") store.set(key, (store.get(key) || 0) - 1);
    if (cmd === "INCR" || cmd === "DECR" || cmd === "GET")
      return { result: store.has(key) ? String(store.get(key)) : null };
    if (cmd === "EXPIRE") return { result: 1 };
    if (cmd === "TTL") return { result: 600 };
    return { error: `ERR unknown command ${cmd}` };
  };
  return { store, redis: cmds => json(cmds.map(run)) };
}

/** Enough of Vercel's `res` for the handlers. */
export function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      this.ended = true;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

/** Calls a handler like Vercel would and returns the finished `res`. */
export async function call(handler, url, { method = "GET", ip = "1.2.3.4" } = {}) {
  const res = mockRes();
  await handler({ method, url, headers: { "x-real-ip": ip } }, res);
  return res;
}

/**
 * Fresh copies of the API modules, so in-memory caches and counters (team lists, rate limits, the Gemini budget)
 * never carry over between tests. Environment variables must be set before calling this.
 */
export async function loadApi() {
  vi.resetModules();
  return {
    scores: (await import("../../api/scores.js")).default,
    teams: (await import("../../api/teams.js")).default,
    roster: (await import("../../api/roster.js")).default,
    check: (await import("../../api/check.js")).default,
    meat: (await import("../../api/get-meat.js")).default,
  };
}

/** Keeps the handlers' own console logging out of the test output; returns what was logged as errors. */
export function quietConsole() {
  const errors = [];
  vi.spyOn(console, "error").mockImplementation((...a) => errors.push(a.join(" ")));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  return errors;
}

/** No shared Redis, real-looking key, default limits. Call in beforeEach. */
export function baseEnv() {
  for (const k of [
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "KV_REST_API_URL",
    "KV_REST_API_TOKEN",
    "GEMINI_MODEL",
    "GEMINI_FALLBACK_MODEL",
    "RECAP_RATE_LIMIT",
    "GEMINI_DAILY_LIMIT",
    "GEMINI_VISITOR_DAILY_LIMIT",
    "VERCEL_ENV",
  ])
    vi.stubEnv(k, undefined);
  vi.stubEnv("GEMINI_API_KEY", "test-key-not-real");
}

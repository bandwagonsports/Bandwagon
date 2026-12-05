/**
 * api/_limits.js — per-visitor rate limit, a per-visitor daily cap on Gemini calls, and a daily cap for the site.
 *
 * Two kinds of counter:
 *  - Shared (Upstash Redis, free tier): used when its two settings are present in Vercel's
 *    Environment Variables (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, or the KV_REST_API_URL +
 *    KV_REST_API_TOKEN names that Vercel's Upstash integration creates). Counts are exact across
 *    every server Vercel runs.
 *  - In memory: always on. Each warm server counts on its own, so it's a looser backstop.
 *
 * Production (VERCEL_ENV=production) must have the shared counter: without it each server would give every
 * visitor a fresh allowance. So there, if Redis isn't set up or doesn't answer, no Gemini call is made (the app
 * shows its usual "warming up" message) and the logs say so loudly, once per server. Previews and local
 * development keep working on in-memory counts.
 *
 * A "visitor" is one IPv4 address, or one IPv6 /64 network (a single home or phone usually gets a whole /64,
 * so counting each IPv6 address separately would let one person look like millions).
 *
 * Settings (Vercel → Settings → Environment Variables, optional):
 *   RECAP_RATE_LIMIT             recap requests one visitor may make per 10 minutes (default 30)
 *   GEMINI_VISITOR_DAILY_LIMIT   Gemini calls one visitor may cause per day (default 20). One recap uses 2.
 *   GEMINI_DAILY_LIMIT           Gemini calls per day for the whole site (default 900).
 */

const env = name => (process.env[name] || "").trim();
const redisUrl = () => env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
const redisToken = () => env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
const redisReady = () => !!(redisUrl() && redisToken());
const isProduction = () => env("VERCEL_ENV") === "production";
// Every counter's name starts with the environment ("production:", "preview:", "development:", or "local:"
// off Vercel), so previews sharing the one free Redis database never use up or reset production's counts.
const named = key => `${env("VERCEL_ENV") || "local"}:${key}`;
const positive = (v, fallback) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : fallback);

export const recapRateLimit = () => positive(env("RECAP_RATE_LIMIT"), 30);
export const geminiVisitorLimit = () => positive(env("GEMINI_VISITOR_DAILY_LIMIT"), 20);
export const geminiDailyLimit = () => positive(env("GEMINI_DAILY_LIMIT"), 900);
export const RATE_WINDOW_SEC = 600;
const DAY_KEY_SEC = 2 * 86400; // daily counters carry the date in their name; this just tidies them away

// ── Who is the visitor ──────────────────────────────────────────────────────────
/**
 * The key a visitor is counted under: an IPv4 address as is, an IPv6 address cut to its /64 network
 * ("2001:db8:1:2::/64"). IPv4 written inside IPv6 ("::ffff:1.2.3.4") counts as the IPv4 address.
 */
export function visitorId(ip) {
  const s = String(ip || "")
    .trim()
    .toLowerCase()
    .replace(/%.*$/, ""); // "fe80::1%eth0": drop the zone
  if (!s.includes(":")) return s || "unknown";
  const mapped = s.match(/^(?:0{1,4}:){0,5}:?:?ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return mapped[1];

  const halves = s.split("::");
  if (halves.length > 2) return s; // not a real address; count it as written
  const groups = half => (half ? half.split(":").flatMap(g => (g.includes(".") ? ["0", "0"] : [g])) : []);
  const head = groups(halves[0]);
  const tail = halves.length === 2 ? groups(halves[1]) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 2 ? fill < 1 : fill !== 0) return s;
  const all = [...head, ...Array(fill).fill("0"), ...tail];
  if (!all.every(g => /^[0-9a-f]{1,4}$/.test(g))) return s;
  return `${all
    .slice(0, 4)
    .map(g => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

// ── In-memory fixed-window counter ────────────────────────────────────────────
const mem = new Map(); // key → { count, reset }
const MAX_KEYS = 5000;

/** Adds one to `key` and returns the new count; the count starts over after `windowSec`. */
export function memoryCount(key, windowSec, now = Date.now()) {
  let e = mem.get(key);
  if (!e || now >= e.reset) {
    if (mem.size >= MAX_KEYS) for (const [k, v] of mem) if (now >= v.reset) mem.delete(k);
    if (mem.size >= MAX_KEYS) mem.delete(mem.keys().next().value); // still full: drop the oldest
    e = { count: 0, reset: now + windowSec * 1000 };
    mem.set(key, e);
  }
  e.count += 1;
  return { count: e.count, reset: e.reset };
}

/** The current count for `key`, without adding to it. */
function memoryPeek(key, now = Date.now()) {
  const e = mem.get(key);
  return e && now < e.reset ? e.count : 0;
}

export function resetMemory() {
  mem.clear();
  loud = false;
}

// ── Shared counter (Upstash Redis REST API: a plain HTTPS call, no extra package) ─
let loud = false; // the loud production warning has been logged on this server

/** Logs Redis trouble: loudly the first time in production (recaps are off), quietly otherwise. */
function redisTrouble(why) {
  if (isProduction() && !loud) {
    loud = true;
    console.error(
      `[limits] REDIS UNAVAILABLE IN PRODUCTION (${why}). Recaps are switched off so the Gemini limits can't be ` +
        `bypassed. Check the Upstash database in Vercel → Storage and its KV_REST_API_URL / KV_REST_API_TOKEN settings.`,
    );
  } else {
    console.warn("[limits] Redis unavailable, using in-memory counts:", why);
  }
}

/** True (after logging) when this is production and no shared counter is set up. */
function sharedMissing() {
  if (!isProduction() || redisReady()) return false;
  redisTrouble("not set up");
  return true;
}

/** Runs commands in one Upstash pipeline and returns their results. Throws on timeout or a bad answer. */
async function redis(commands) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 1000);
  try {
    const r = await fetch(`${redisUrl().replace(/\/+$/, "")}/pipeline`, {
      method: "POST",
      signal: ctl.signal,
      headers: { Authorization: `Bearer ${redisToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
    });
    if (!r.ok) throw new Error(`status ${r.status}`);
    const out = await r.json();
    if (!Array.isArray(out) || out.length !== commands.length) throw new Error("bad answer");
    return out.map(x => x?.result);
  } finally {
    clearTimeout(timer);
  }
}

/** Shared count for `key`: { count, reset }, null when Redis isn't set up, false when it failed. */
async function redisCount(key, windowSec) {
  if (!redisReady()) return null;
  try {
    const [incr, , ttl] = await redis([
      ["INCR", key],
      ["EXPIRE", key, String(windowSec), "NX"],
      ["TTL", key],
    ]);
    const count = Number(incr);
    if (incr == null || !Number.isFinite(count)) throw new Error("bad answer");
    let secs = Number(ttl);
    // TTL -1: the counter exists but has no expiry (e.g. a Redis that ignores "NX", or a key set by hand).
    // Left alone it would never reset and that visitor would stay blocked forever, so give it one now.
    if (secs === -1) {
      await redis([["EXPIRE", key, String(windowSec)]]).catch(e => redisTrouble(e.message));
      secs = windowSec;
    }
    return { count, reset: Date.now() + (secs > 0 ? secs : windowSec) * 1000 };
  } catch (e) {
    redisTrouble(e.message);
    return false;
  }
}

/** Adds one to `key`. `failed` is true when Redis is set up but didn't answer (the in-memory count is used). */
async function count(key, windowSec) {
  const local = memoryCount(key, windowSec);
  const shared = await redisCount(key, windowSec);
  return shared || { ...local, failed: shared === false };
}

/**
 * Per-visitor limit for recap requests. Returns { ok, retryAfter } (seconds).
 * Only requests that reach the server count: recaps the CDN already has cached don't.
 */
export function checkRecapRate(ip) {
  return checkRate("meat", ip, recapRateLimit());
}

/**
 * Looser per-visitor limits for the free ESPN routes: requests per 10 minutes that reach the server
 * (answers the CDN serves from cache don't count). Far more than the app itself ever asks for:
 * scores are cached 5 minutes and Refresh waits 30 s between taps; rosters are cached a day; team lists too.
 */
export const ROUTE_LIMITS = { scores: 120, roster: 60, teams: 60 };

/** Per-visitor limit for one of the ESPN routes (a key of ROUTE_LIMITS). Returns { ok, retryAfter }. */
export function checkRouteRate(route, ip) {
  return checkRate(route, ip, ROUTE_LIMITS[route]);
}

async function checkRate(route, ip, limit) {
  const { count: n, reset } = await count(named(`rl:${route}:${visitorId(ip)}`), RATE_WINDOW_SEC);
  const ok = n <= limit;
  return { ok, retryAfter: ok ? 0 : Math.max(1, Math.ceil((reset - Date.now()) / 1000)) };
}

// ── Daily Gemini budgets ────────────────────────────────────────────────────────
/** Gemini's free quotas reset at midnight Pacific time, so the budget day does too. */
export function budgetDay(now = new Date()) {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); // YYYY-MM-DD
}

/** Seconds until the next budget day starts (midnight Pacific), at least a minute. */
export function secondsUntilNextDay(now = new Date()) {
  const [h, m, s] = now
    .toLocaleTimeString("en-GB", { timeZone: "America/Los_Angeles", hourCycle: "h23" })
    .split(":")
    .map(Number);
  return Math.max(60, 86400 - (h * 3600 + m * 60 + s));
}

const siteKey = day => named(`gemini:${day}`);
const visitorKey = (day, ip) => named(`gemini:ip:${day}:${visitorId(ip)}`);

let spentDay = null; // set once today's site budget is known to be used up, to skip ESPN work too

export function budgetSpent(now = new Date()) {
  return spentDay === budgetDay(now);
}

/**
 * Checked before any ESPN or Gemini work, without using anything up.
 * Returns "ok", "visitor" (this visitor's daily calls are used up), "site" (the whole site's are),
 * or "redis" (production without a working shared counter).
 */
export async function geminiAllowed(ip, now = new Date()) {
  if (sharedMissing()) return "redis";
  const day = budgetDay(now);
  if (spentDay === day) return "site";
  let site = memoryPeek(siteKey(day)),
    visitor = memoryPeek(visitorKey(day, ip));
  if (redisReady()) {
    try {
      const [s, v] = await redis([
        ["GET", siteKey(day)],
        ["GET", visitorKey(day, ip)],
      ]);
      site = Number(s) || 0;
      visitor = Number(v) || 0;
    } catch (e) {
      redisTrouble(e.message);
      if (isProduction()) return "redis";
    }
  }
  if (site >= geminiDailyLimit()) return "site";
  if (visitor >= geminiVisitorLimit()) return "visitor";
  return "ok";
}

/**
 * Uses one Gemini call from this visitor's and the site's daily budgets.
 * Returns "ok", or why not: "visitor", "site" or "redis" (as in geminiAllowed).
 * The visitor is counted first, so a visitor over their cap never uses up the site's budget.
 */
export async function takeGeminiCall(ip, now = new Date()) {
  if (sharedMissing()) return "redis";
  const day = budgetDay(now);
  if (spentDay === day) return "site";
  const v = await count(visitorKey(day, ip), DAY_KEY_SEC);
  if (v.failed && isProduction()) return "redis";
  if (v.count > geminiVisitorLimit()) return "visitor";
  const s = await count(siteKey(day), DAY_KEY_SEC);
  if (s.failed && isProduction()) return "redis";
  if (s.count > geminiDailyLimit()) {
    spentDay = day;
    console.warn(`[limits] Gemini daily budget (${geminiDailyLimit()}) reached for ${day}`);
    return "site";
  }
  return "ok";
}

export function resetBudget() {
  spentDay = null;
}

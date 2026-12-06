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
 * visitor a fresh allowance. So there, if Redis isn't set up or doesn't answer, NEW Gemini calls are refused (the
 * app shows its usual "warming up" message, or a recap this server already made) and the logs say so loudly, once
 * per server. Everything else keeps working: rate limits fall back to each server's own memory, and after a failure
 * Redis isn't asked again for 30 s so requests don't each wait out its timeout. Previews and local development
 * keep working on in-memory counts.
 *
 * Keeping Upstash commands down: junk requests (see withinRate in _guard.js) are counted in memory only; a visitor
 * (or network) this server already sees over a limit is refused without asking Redis; daily counters use 2 commands.
 *
 * A "visitor" is one IPv4 address, or one IPv6 /64 network (a single home or phone usually gets a whole /64,
 * so counting each IPv6 address separately would let one person look like millions). A "network" is the visitor's
 * IPv4 /24 or IPv6 /48 (the IP-derived counter names are kept for 2 days at most).
 *
 * The site-wide Gemini count has no environment prefix: previews and production share one Google key and quota.
 * Previews/local runs are held to GEMINI_PREVIEW_DAILY_LIMIT calls a day of it, and never use the reserve.
 *
 * Settings (Vercel → Settings → Environment Variables, optional):
 *   RECAP_RATE_LIMIT             recap requests one visitor may make per 10 minutes (default 30)
 *   GEMINI_VISITOR_DAILY_LIMIT   Gemini calls one visitor may cause per day (default 20). One recap uses 2.
 *   GEMINI_NETWORK_DAILY_LIMIT   Gemini calls one IPv4 /24 or IPv6 /48 network may cause per day (default 60).
 *   GEMINI_DAILY_LIMIT           Gemini calls per day for the whole site (default 900).
 *   GEMINI_RESERVE_PERCENT       share of GEMINI_DAILY_LIMIT kept for new visitors, 0-90 (default 25). New =
 *                                used at most 2 calls (one recap) today, in a network that has used at most 2.
 *   GEMINI_PREVIEW_DAILY_LIMIT   calls a day previews and local runs may take from the site's budget (default 50).
 */

const env = name => (process.env[name] || "").trim();
const redisUrl = () => env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
const redisToken = () => env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
const redisReady = () => !!(redisUrl() && redisToken());
const isProduction = () => env("VERCEL_ENV") === "production";
// Per-visitor counters' names start with the environment ("production:", "preview:", "development:", or "local:"
// off Vercel), so previews sharing the one free Redis database never use up or reset production's per-visitor counts.
// The site-wide Gemini counter is the exception: previews and production share one Google key (and its quota), so
// they share one count too (see siteKey below).
const named = key => `${env("VERCEL_ENV") || "local"}:${key}`;
const positive = (v, fallback) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : fallback);
const percent = (v, fallback) =>
  v !== "" && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 90 ? Number(v) : fallback;

export const recapRateLimit = () => positive(env("RECAP_RATE_LIMIT"), 30);
export const geminiVisitorLimit = () => positive(env("GEMINI_VISITOR_DAILY_LIMIT"), 20);
export const geminiDailyLimit = () => positive(env("GEMINI_DAILY_LIMIT"), 900);
// One IPv4 /24 or IPv6 /48 network (a whole home, office, school or carrier block): a few visitors' worth, no more
export const geminiNetworkLimit = () => positive(env("GEMINI_NETWORK_DAILY_LIMIT"), 60);
// Previews (and local runs) may spend at most this many of the site's calls a day
export const geminiPreviewLimit = () => positive(env("GEMINI_PREVIEW_DAILY_LIMIT"), 50);
// The last part of the site's budget is kept for new visitors (see takeGeminiCall)
export const geminiReservePercent = () => percent(env("GEMINI_RESERVE_PERCENT"), 25);
const poolLimit = () => geminiDailyLimit() - Math.floor((geminiDailyLimit() * geminiReservePercent()) / 100);
// A "new visitor" has used at most one recap's worth (2 calls) today, and so has their network
const NEW_VISITOR_CALLS = 2;
// Previews and local runs never use the reserve: only real production visitors do
const mayUseReserve = () => !["preview", "development"].includes(env("VERCEL_ENV"));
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

/**
 * The wider network a visitor belongs to, for the per-network daily cap: an IPv4 address's /24 ("1.2.3.0/24"),
 * an IPv6 address's /48 ("2001:db8:1::/48"). Anything that isn't a real address ("unknown", junk) shares one bucket.
 */
export function networkId(ip) {
  const v = visitorId(ip);
  const v4 = v.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/);
  if (v4) return `${v4[1]}.0/24`;
  if (v.endsWith("::/64")) return `${v.split(":").slice(0, 3).join(":")}::/48`;
  return "unknown";
}

// ── In-memory fixed-window counter ────────────────────────────────────────────
const mem = new Map(); // key → { count, reset }
const MAX_KEYS = 5000;
// The few site-wide counters live apart and never evict: a flood of made-up visitors fills `mem` and pushes old
// entries out, and that must never reset the site's budget count.
const siteMem = new Map();

/** Adds one to `key` and returns the new count; the count starts over after `windowSec`. */
export function memoryCount(key, windowSec, now = Date.now(), store = mem) {
  let e = store.get(key);
  if (!e || now >= e.reset) {
    if (store === mem) {
      if (mem.size >= MAX_KEYS) for (const [k, v] of mem) if (now >= v.reset) mem.delete(k);
      if (mem.size >= MAX_KEYS) mem.delete(mem.keys().next().value); // still full: drop the oldest
    }
    e = { count: 0, reset: now + windowSec * 1000 };
    store.set(key, e);
  }
  e.count += 1;
  return { count: e.count, reset: e.reset };
}

/** The current count for `key`, without adding to it. */
function memoryPeek(key, now = Date.now(), store = mem) {
  const e = store.get(key);
  return e && now < e.reset ? e.count : 0;
}

/** Takes one back off `key` (a request that was counted but then refused). */
function memoryUndo(key, now = Date.now(), store = mem) {
  const e = store.get(key);
  if (e && now < e.reset && e.count > 0) e.count -= 1;
}

/**
 * Records what the shared counter said (`count`, valid until `reset`), when it is higher than this server's own
 * count. Later requests from the same visitor then see "over the limit" here and never need to ask Redis again.
 */
function memoryMark(key, count, reset, now = Date.now()) {
  const e = mem.get(key);
  if (e && now < e.reset) {
    e.count = Math.max(e.count, count);
    e.reset = reset; // the shared counter's window is the real one
  } else {
    memoryCount(key, 1, now); // makes room and creates the entry
    mem.set(key, { count, reset });
  }
}

export function resetMemory() {
  mem.clear();
  siteMem.clear();
  loud = false;
  redisPausedUntil = 0;
}

// ── Shared counter (Upstash Redis REST API: a plain HTTPS call, no extra package) ─
let loud = false; // the loud production warning has been logged on this server
let redisPausedUntil = 0; // after a failure, Redis isn't asked again until this time (ms)
const REDIS_PAUSE_MS = 30_000;

/** Logs Redis trouble: loudly the first time in production (new recaps are off), quietly otherwise. */
function redisTrouble(why) {
  if (why?.paused) return; // already logged when it failed; skipping Redis during the pause isn't news
  why = why?.message ?? why;
  if (isProduction() && !loud) {
    loud = true;
    console.error(
      `[limits] REDIS UNAVAILABLE IN PRODUCTION (${why}). New recaps are switched off so the Gemini limits can't be ` +
        `bypassed (recaps already saved are still served). Check the Upstash database in Vercel → Storage and its ` +
        `KV_REST_API_URL / KV_REST_API_TOKEN settings.`,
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
  // Right after a failure, don't make every request wait out the 1 s timeout again: fail at once for a while
  if (Date.now() < redisPausedUntil) throw Object.assign(new Error("Redis paused after a failure"), { paused: true });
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
    // Upstash answers 200 even when one command in the batch failed (that entry has an "error"): the numbers in
    // the rest of the answer can't be trusted then, so the whole batch counts as failed
    const bad = out.find(x => x?.error);
    if (bad) throw new Error(`Redis command failed: ${String(bad.error).slice(0, 100)}`);
    return out.map(x => x?.result);
  } catch (e) {
    redisPausedUntil = Date.now() + REDIS_PAUSE_MS;
    throw e;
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
      await redis([["EXPIRE", key, String(windowSec)]]).catch(e => redisTrouble(e));
      secs = windowSec;
    }
    return { count, reset: Date.now() + (secs > 0 ? secs : windowSec) * 1000 };
  } catch (e) {
    redisTrouble(e);
    return false;
  }
}

/**
 * Adds one to a daily counter, in this server's memory (`store`) and, when it's set up, in Redis (2 commands:
 * INCR, then EXPIRE NX so the counter tidies itself away). Returns { count }, plus `failed: true` when Redis is
 * set up but didn't answer (the in-memory count is used then).
 */
async function dailyCount(key, store = mem) {
  const local = memoryCount(key, DAY_KEY_SEC, Date.now(), store);
  if (!redisReady()) return local;
  try {
    const [incr] = await redis([
      ["INCR", key],
      ["EXPIRE", key, String(DAY_KEY_SEC), "NX"],
    ]);
    const count = Number(incr);
    if (incr == null || !Number.isFinite(count)) throw new Error("bad answer");
    return { count };
  } catch (e) {
    redisTrouble(e);
    return { ...local, failed: true };
  }
}

/** Takes back the one that dailyCount just added (a request that was counted and then refused). */
async function dailyUndo(key, store = mem) {
  memoryUndo(key, Date.now(), store);
  if (!redisReady()) return;
  await redis([["DECR", key]]).catch(e => redisTrouble(e));
}
/**
 * Per-visitor limit for recap requests. Returns { ok, retryAfter } (seconds).
 * Only requests that reach the server count: recaps the CDN already has cached don't.
 */
export function checkRecapRate(ip, opts) {
  return checkRate("meat", ip, recapRateLimit(), opts);
}

/**
 * Looser per-visitor limits for the free ESPN routes: requests per 10 minutes that reach the server
 * (answers the CDN serves from cache don't count). Far more than the app itself ever asks for:
 * scores are cached 5 minutes and Refresh waits 30 s between taps; rosters are cached a day; team lists too.
 */
export const ROUTE_LIMITS = { scores: 120, roster: 60, teams: 60, check: 10 };

/** Per-visitor limit for one of the ESPN routes (a key of ROUTE_LIMITS). Returns { ok, retryAfter }. */
export function checkRouteRate(route, ip, opts) {
  return checkRate(route, ip, ROUTE_LIMITS[route], opts);
}

/**
 * Counts one request for this visitor. Every request counts in this server's memory. The shared Redis counter
 * (3 commands) is asked only when `shared` is true (a valid request) and this server doesn't already see the
 * visitor over the limit. (Junk counts here but not in Redis, so "over here" can be a little sooner than Redis
 * would say: the visitor is refused a little early, never let through late.)
 * When Redis says the visitor is over, that is remembered here for the rest of the window.
 */
async function checkRate(route, ip, limit, { shared = true } = {}) {
  const key = named(`rl:${route}:${visitorId(ip)}`);
  let { count: n, reset } = memoryCount(key, RATE_WINDOW_SEC);
  if (shared && n <= limit) {
    const s = await redisCount(key, RATE_WINDOW_SEC);
    if (s) {
      ({ count: n, reset } = s);
      if (n > limit) memoryMark(key, n, reset);
    }
  }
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

// The site-wide count is NOT prefixed with the environment: previews and production use the same Google key (and
// so the same Google quota), so every call from either spends from one count. Previews are held to their own
// small daily cap (previewKey) so testing can't use up what production needs.
const siteKey = day => `gemini:${day}`;
const previewKey = day => named(`gemini:cap:${day}`);
const visitorKey = (day, ip) => named(`gemini:ip:${day}:${visitorId(ip)}`);
const networkKey = (day, ip) => named(`gemini:net:${day}:${networkId(ip)}`);

let spentDay = null; // set once today's site budget is known to be used up, to skip ESPN work too
let poolSpentDay = null; // set once today's general part of the budget is used up (only new visitors may go on)

export function budgetSpent(now = new Date()) {
  return spentDay === budgetDay(now);
}

/**
 * Checked before any ESPN or Gemini work, without using anything up.
 * Returns "ok", "visitor" (this visitor's daily calls are used up), "network" (their /24 or /48 network's are),
 * "site" (the whole site's are, or all but the reserve for a visitor who isn't new), or "redis" (production
 * without a working shared counter).
 * This server's own counts can never be higher than Redis's, so anything already over here needs no Redis question.
 */
export async function geminiAllowed(ip, now = new Date()) {
  if (sharedMissing()) return "redis";
  const day = budgetDay(now);
  if (spentDay === day) return "site";
  const [vKey, nKey, sKey, pKey] = [visitorKey(day, ip), networkKey(day, ip), siteKey(day), previewKey(day)];
  const preview = !isProduction();
  let visitor = memoryPeek(vKey),
    network = memoryPeek(nKey),
    site = memoryPeek(sKey, Date.now(), siteMem),
    previewUsed = preview ? memoryPeek(pKey, Date.now(), siteMem) : 0;
  const isNew = () => mayUseReserve() && visitor < NEW_VISITOR_CALLS && network < NEW_VISITOR_CALLS;

  if (visitor >= geminiVisitorLimit()) return "visitor";
  if (network >= geminiNetworkLimit()) return "network";
  if (preview && previewUsed >= geminiPreviewLimit()) return "site";
  if (poolSpentDay === day && !isNew()) return "site";

  if (redisReady()) {
    try {
      const commands = [["GET", sKey], ["GET", vKey], ["GET", nKey], ...(preview ? [["GET", pKey]] : [])];
      const out = await redis(commands);
      [site, visitor, network] = out.slice(0, 3).map(x => Number(x) || 0);
      if (preview) previewUsed = Number(out[3]) || 0;
    } catch (e) {
      redisTrouble(e);
      if (isProduction()) return "redis";
    }
  }
  const later = Date.now() + DAY_KEY_SEC * 1000;
  if (site >= geminiDailyLimit()) {
    spentDay = day; // remembered, so the rest of today's requests here don't ask Redis either
    return "site";
  }
  if (visitor >= geminiVisitorLimit()) {
    memoryMark(vKey, visitor, later);
    return "visitor";
  }
  if (network >= geminiNetworkLimit()) {
    memoryMark(nKey, network, later);
    return "network";
  }
  if (preview && previewUsed >= geminiPreviewLimit()) return "site";
  if (site >= poolLimit() && !isNew()) {
    poolSpentDay = day;
    return "site";
  }
  return "ok";
}

/**
 * Uses one Gemini call from this visitor's, their network's and the site's daily budgets.
 * Returns "ok", or why not: "visitor", "network", "site" or "redis" (as in geminiAllowed).
 * Counted in that order, so a visitor or network over its cap never uses up the site's budget.
 *
 * The last GEMINI_RESERVE_PERCENT of the site's budget is a reserve for new visitors: someone who has used at most
 * one recap's worth (2 calls) today, in a network that has too. Everyone else stops at the rest, so a few heavy
 * users (or one attacker with many addresses in a few networks) can't leave the people who turn up later with
 * nothing. Previews never use the reserve.
 */
export async function takeGeminiCall(ip, now = new Date()) {
  if (sharedMissing()) return "redis";
  const day = budgetDay(now);
  if (spentDay === day) return "site";
  const [vKey, nKey, sKey] = [visitorKey(day, ip), networkKey(day, ip), siteKey(day)];
  if (memoryPeek(vKey) >= geminiVisitorLimit()) return "visitor";
  if (memoryPeek(nKey) >= geminiNetworkLimit()) return "network";

  const v = await dailyCount(vKey);
  if (v.failed && isProduction()) return "redis";
  if (v.count > geminiVisitorLimit()) return "visitor";
  const n = await dailyCount(nKey);
  if (n.failed && isProduction()) return "redis";
  if (n.count > geminiNetworkLimit()) return "network";

  const isNew = mayUseReserve() && v.count <= NEW_VISITOR_CALLS && n.count <= NEW_VISITOR_CALLS;
  if (poolSpentDay === day && !isNew) return "site"; // refused without touching the site's count at all
  if (!isProduction()) {
    const p = await dailyCount(previewKey(day), siteMem);
    if (p.count > geminiPreviewLimit()) return "site";
  }
  const s = await dailyCount(sKey, siteMem);
  if (s.failed && isProduction()) return "redis";
  if (s.count > geminiDailyLimit()) {
    spentDay = day;
    console.warn(`[limits] Gemini daily budget (${geminiDailyLimit()}) reached for ${day}`);
    return "site";
  }
  if (s.count > poolLimit() && !isNew) {
    poolSpentDay = day;
    await dailyUndo(sKey, siteMem); // this call wasn't made, so it must not use up the reserve
    return "site";
  }
  return "ok";
}

export function resetBudget() {
  spentDay = null;
  poolSpentDay = null;
}

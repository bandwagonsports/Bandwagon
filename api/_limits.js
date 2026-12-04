/**
 * api/_limits.js — per-visitor rate limit and a daily cap on Gemini calls.
 *
 * Two kinds of counter:
 *  - Shared (Upstash Redis, free tier): used when its two settings are present in Vercel's
 *    Environment Variables (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN, or the KV_REST_API_URL +
 *    KV_REST_API_TOKEN names that Vercel's Upstash integration creates). Counts are exact across
 *    every server Vercel runs.
 *  - In memory: always on. Each warm server counts on its own, so it's a looser backstop, and it's
 *    what's used if Redis isn't set up or doesn't answer within a second.
 *
 * Settings (Vercel → Settings → Environment Variables, optional):
 *   RECAP_RATE_LIMIT     recap requests one visitor may make per 10 minutes (default 30)
 *   GEMINI_DAILY_LIMIT   Gemini calls per day for the whole site (default 900). One recap uses 2.
 */

const env = name => (process.env[name] || "").trim();
const redisUrl = () => env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
const redisToken = () => env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
const positive = (v, fallback) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : fallback);

export const recapRateLimit = () => positive(env("RECAP_RATE_LIMIT"), 30);
export const geminiDailyLimit = () => positive(env("GEMINI_DAILY_LIMIT"), 900);
export const RATE_WINDOW_SEC = 600;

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

export function resetMemory() {
  mem.clear();
}

// ── Shared counter (Upstash Redis REST API: a plain HTTPS call, no extra package) ─
async function redisCount(key, windowSec) {
  const url = redisUrl(),
    token = redisToken();
  if (!url || !token) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 1000);
  try {
    const r = await fetch(`${url.replace(/\/+$/, "")}/pipeline`, {
      method: "POST",
      signal: ctl.signal,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, String(windowSec), "NX"],
        ["TTL", key],
      ]),
    });
    if (!r.ok) throw new Error(`status ${r.status}`);
    const [incr, , ttl] = await r.json();
    const count = Number(incr?.result);
    if (!Number.isFinite(count)) throw new Error("bad answer");
    const secs = Number(ttl?.result);
    return { count, reset: Date.now() + (secs > 0 ? secs : windowSec) * 1000 };
  } catch (e) {
    console.warn("[limits] Redis unavailable, using in-memory counts:", e.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function count(key, windowSec) {
  const local = memoryCount(key, windowSec);
  return (await redisCount(key, windowSec)) || local;
}

/**
 * Per-visitor limit for recap requests. Returns { ok, retryAfter } (seconds).
 * Only requests that reach the server count: recaps the CDN already has cached don't.
 */
export async function checkRecapRate(ip) {
  const { count: n, reset } = await count(`rl:meat:${ip}`, RATE_WINDOW_SEC);
  const ok = n <= recapRateLimit();
  return { ok, retryAfter: ok ? 0 : Math.max(1, Math.ceil((reset - Date.now()) / 1000)) };
}

// ── Daily Gemini budget ───────────────────────────────────────────────────────
/** Gemini's free quotas reset at midnight Pacific time, so the budget day does too. */
export function budgetDay(now = new Date()) {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); // YYYY-MM-DD
}

let spentDay = null; // set once today's budget is known to be used up, to skip ESPN work too

export function budgetSpent(now = new Date()) {
  return spentDay === budgetDay(now);
}

/** Uses one Gemini call from today's budget. False when the budget is used up. */
export async function takeGeminiCall(now = new Date()) {
  const day = budgetDay(now);
  if (spentDay === day) return false;
  const { count: n } = await count(`gemini:${day}`, 2 * 86400);
  if (n > geminiDailyLimit()) {
    spentDay = day;
    console.warn(`[limits] Gemini daily budget (${geminiDailyLimit()}) reached for ${day}`);
    return false;
  }
  return true;
}

export function resetBudget() {
  spentDay = null;
}

/**
 * api/_guard.js — strict checks on what a request may contain, shared by every route.
 *
 * Each route lists the exact query params it takes, in order, with a test for each value.
 *  - Anything else (unknown params, repeats, empty or badly formed values) → 400, never cached.
 *  - A valid request written differently from the app's own form (params swapped, %-encoded letters,
 *    a stray "&") → 308 redirect to the one canonical URL, so the CDN keeps one cached copy per team
 *    and odd spellings can't be used to skip the cache and run the function (and ESPN/Gemini) again.
 *  - Only GET and HEAD are allowed.
 * The app itself always asks for the canonical URL, so real users never see a 400 or a redirect.
 */
import { isLeague, TEAM_ID } from "./_espn.js";

const MAX_QUERY = 200; // far longer than any real request

/** Value tests for the params the routes use. */
export const PARAMS = {
  teamId: v => TEAM_ID.test(v),
  league: v => isLeague(v),
  leagueOrSoccer: v => v === "SOCCER" || isLeague(v),
};

function splitUrl(req) {
  const url = String(req.url || "");
  const i = url.indexOf("?");
  return i < 0 ? { path: url, raw: null } : { path: url.slice(0, i), raw: url.slice(i + 1) };
}

/**
 * Checks a request's query string against `spec`: an ordered list of [name, test].
 * Returns { ok: true, params, canonical, redirect } or { ok: false, error }.
 * `redirect` is true when the request is valid but not written in the canonical form.
 */
export function checkQuery(req, spec) {
  const { raw } = splitUrl(req);
  if (raw != null && raw.length > MAX_QUERY) return { ok: false, error: "Query too long." };

  // The raw query string is what the CDN caches on, so read that. (req.query only as a fallback.)
  let entries;
  if (raw != null) {
    try {
      entries = [...new URLSearchParams(raw)];
    } catch {
      return { ok: false, error: "Bad query." };
    }
  } else {
    entries = Object.entries(req.query || {}).flatMap(([k, v]) => (Array.isArray(v) ? v.map(x => [k, x]) : [[k, v]]));
  }

  const allowed = new Map(spec);
  const params = {};
  for (const [k, v] of entries) {
    if (!allowed.has(k)) return { ok: false, error: `Unknown parameter "${k.slice(0, 30)}".` };
    if (Object.hasOwn(params, k)) return { ok: false, error: `Repeated parameter "${k}".` };
    if (typeof v !== "string" || !allowed.get(k)(v)) return { ok: false, error: `Invalid ${k}.` };
    params[k] = v;
  }
  for (const [k] of spec) if (!Object.hasOwn(params, k)) return { ok: false, error: `Missing ${k}.` };

  // Values passed their tests, so they're plain letters/digits and need no encoding
  const canonical = spec.map(([k]) => `${k}=${params[k]}`).join("&");
  // Only redirect when we can see the raw query (otherwise a missing req.url could loop forever)
  // (A route with no params has no "?" at all in its canonical URL, so a bare "?" redirects too.)
  const redirect = raw != null && (raw !== canonical || canonical === "");
  return { ok: true, params, canonical, redirect };
}

/**
 * The route's own address for a redirect ("/api/scores"), rebuilt from its name only, or null if the path
 * isn't a plain /api/<name>. The redirect must never copy the path as sent: "//evil.example/api/scores"
 * would be read by the browser as another site, and odd encodings could point elsewhere on this one.
 */
export function routePath(req) {
  const m = splitUrl(req).path.match(/^\/api\/([a-z][a-z-]{0,30})\/?$/);
  return m ? `/api/${m[1]}` : null;
}

/**
 * Runs the method and query checks for a route. Returns the params when the request may go on;
 * otherwise sends the 405/400/308 itself and returns null. `extra` is merged into 400 bodies
 * (e.g. { roster: [] }) so every error keeps the shape the app already expects.
 */
export function guard(req, res, spec, extra = {}) {
  if (req.method && req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    res.setHeader("Cache-Control", "no-store");
    res.status(405).json({ error: "Method not allowed.", ...extra });
    return null;
  }
  const q = checkQuery(req, spec);
  if (!q.ok) {
    res.setHeader("Cache-Control", "no-store");
    res.status(400).json({ error: q.error, ...extra });
    return null;
  }
  if (q.redirect) {
    const path = routePath(req);
    if (!path) {
      res.setHeader("Cache-Control", "no-store");
      res.status(400).json({ error: "Bad path.", ...extra });
      return null;
    }
    res.setHeader("Location", q.canonical ? `${path}?${q.canonical}` : path);
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400"); // the redirect itself is cached
    res.status(308).end();
    return null;
  }
  return q.params;
}

/**
 * True for a request that will really be served: GET, and a query string that passes `spec` in its canonical
 * form. Junk, 308 redirects, HEAD and other methods are answered cheaply and never need the shared counter.
 */
function worthSharedCount(req, spec) {
  if (req.method && req.method !== "GET" && req.method !== "HEAD") return false; // (a HEAD does the same work)
  const q = checkQuery(req, spec);
  return q.ok && !q.redirect;
}

/**
 * Runs a per-visitor rate limit (`check(ip, { shared })` → { ok, retryAfter }, from api/_limits.js) before anything
 * else. Every request counts in this server's memory, so a looping client is cut off even with junk. Only requests
 * that pass `spec` (see checkQuery) are also counted in the shared Redis counter: junk never costs an Upstash
 * command. Over the limit: sends the 429 itself and returns false.
 * `extra` is merged into the body (e.g. { roster: [] }) so the answer keeps the shape the app expects.
 */
export async function withinRate(req, res, check, extra = {}, spec = null) {
  const rate = await check(clientIp(req), { shared: !spec || worthSharedCount(req, spec) });
  if (rate.ok) return true;
  res.setHeader("Retry-After", String(rate.retryAfter));
  res.setHeader("Cache-Control", "no-store");
  res.status(429).json({ error: "Too many requests. Try again in a few minutes.", ...extra });
  return false;
}

/**
 * 400 for a team ID that isn't in the league. Never cached: a team ESPN adds later (or a list that loaded
 * short) must not stay "unknown" in Vercel's cache or the service worker's saved copies.
 */
export function unknownTeam(res, extra = {}) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(400).json({ error: "Unknown team.", ...extra });
}

/** The caller's IP. On Vercel these headers are set by Vercel itself, not the visitor. */
export function clientIp(req) {
  const h = req.headers || {};
  const real = String(h["x-real-ip"] || "").trim();
  if (real) return real;
  const fwd = String(h["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  return fwd || "unknown";
}

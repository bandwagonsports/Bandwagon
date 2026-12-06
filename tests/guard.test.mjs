// Tests for the abuse protection: api/_guard.js, api/_limits.js, the routes that use them,
// and the Refresh interval in src/utils.js. Run with: npm run test:api
// ESPN and Redis are never called: fetch is replaced with a fake that only knows a tiny NFL team list.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// No shared Redis in tests: in-memory counters only. Small limits so they're quick to reach.
for (const k of [
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "VERCEL_ENV",
  "GEMINI_VISITOR_DAILY_LIMIT",
])
  delete process.env[k];

const espnCalls = [];
globalThis.fetch = async url => {
  espnCalls.push(String(url));
  if (String(url).endsWith("/football/nfl/teams?limit=1000")) {
    return new Response(
      JSON.stringify({
        sports: [
          {
            leagues: [
              {
                teams: [
                  { team: { id: "21", name: "Eagles", displayName: "Philadelphia Eagles", abbreviation: "PHI" } },
                  { team: { id: "6", name: "Cowboys", displayName: "Dallas Cowboys", abbreviation: "DAL" } },
                ],
              },
            ],
          },
        ],
      }),
      { status: 200 },
    );
  }
  return new Response("not in this test", { status: 500 });
};

const { checkQuery, guard, clientIp, PARAMS } = await import("../api/_guard.js");
const { isLeague, validTeam } = await import("../api/_espn.js");
const limits = await import("../api/_limits.js");
const scores = (await import("../api/scores.js")).default;
const roster = (await import("../api/roster.js")).default;
const teams = (await import("../api/teams.js")).default;
const check = (await import("../api/check.js")).default;
const meat = (await import("../api/get-meat.js")).default;
const { refreshAllowed, REFRESH_MIN_MS } = await import("../src/utils.js");

const TEAM_SPEC = [
  ["teamId", PARAMS.teamId],
  ["sport", PARAMS.league],
];
const req = (url, extra = {}) => ({ method: "GET", url, headers: { "x-real-ip": "1.2.3.4" }, ...extra });
function mockRes() {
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
async function call(handler, url, extra) {
  const res = mockRes();
  await handler(req(url, extra), res);
  return res;
}

beforeEach(() => {
  espnCalls.length = 0;
  limits.resetMemory();
  limits.resetBudget();
});

// ── League codes and team IDs ───────────────────────────────────────────────
test("league codes: only the supported list, exact case, no object built-ins", () => {
  for (const ok of ["NFL", "NBA", "MLB", "NHL", "FIFA", "ENG1", "ENG4", "MEX1"]) assert.equal(isLeague(ok), true, ok);
  for (const bad of [
    "nfl",
    "Nfl",
    "SOCCER",
    "ENG5",
    "",
    " NFL",
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    undefined,
    null,
    1,
  ])
    assert.equal(isLeague(bad), false, String(bad));
  assert.equal(PARAMS.leagueOrSoccer("SOCCER"), true);
  assert.equal(PARAMS.leagueOrSoccer("soccer"), false);
});

test("team IDs: 1-7 digits only", () => {
  for (const ok of ["1", "21", "1234567"]) assert.equal(PARAMS.teamId(ok), true, ok);
  for (const bad of ["", "12345678", "-1", "2.5", "21 ", " 21", "0x15", "21a", "1e3", "２１"])
    assert.equal(PARAMS.teamId(bad), false, bad);
});

test("validTeam checks ESPN's own list and never fetches for a bad league", async () => {
  assert.equal(await validTeam("NFL", "21"), true);
  assert.equal(await validTeam("NFL", "9999"), false);
  espnCalls.length = 0;
  assert.equal(await validTeam("constructor", "21"), false);
  assert.equal(await validTeam("NFL", "abc"), false);
  assert.equal(espnCalls.length, 0);
});

// ── Query allowlist ──────────────────────────────────────────────────────────
test("the app's own URL passes with no redirect", () => {
  const q = checkQuery(req("/api/scores?teamId=21&sport=NFL"), TEAM_SPEC);
  assert.deepEqual(q, {
    ok: true,
    params: { teamId: "21", sport: "NFL" },
    canonical: "teamId=21&sport=NFL",
    redirect: false,
  });
});

test("unknown, repeated, missing, empty and malformed params are rejected", () => {
  const bad = [
    "/api/scores?teamId=21&sport=NFL&x=1", // unknown
    "/api/scores?teamId=21&sport=NFL&_=123", // cache-buster
    "/api/scores?teamId=21&sport=NFL&sport=NFL", // repeated
    "/api/scores?teamId=21&teamId=6&sport=NFL",
    "/api/scores?teamId=21", // missing
    "/api/scores?sport=NFL",
    "/api/scores",
    "/api/scores?teamId=&sport=NFL", // empty
    "/api/scores?teamId=21&sport=nfl", // wrong case
    "/api/scores?teamId=21&sport=SOCCER", // SOCCER is only for /api/teams
    "/api/scores?teamId=21x&sport=NFL",
    "/api/scores?teamId=21&sport=N+FL",
    "/api/scores?teamId=21&sport=constructor",
    "/api/scores?teamId=21&sport=NFL&teamid=21", // names are case-sensitive
    `/api/scores?teamId=21&sport=NFL&pad=${"a".repeat(300)}`,
  ];
  for (const url of bad) assert.equal(checkQuery(req(url), TEAM_SPEC).ok, false, url);
});

test("valid but differently written requests redirect to one canonical URL", () => {
  for (const url of [
    "/api/scores?sport=NFL&teamId=21", // swapped
    "/api/scores?teamId=21&sport=%4EFL", // %-encoded letter
    "/api/scores?teamId=%32%31&sport=NFL",
    "/api/scores?teamId=21&sport=NFL&", // stray &
    "/api/scores?&teamId=21&sport=NFL",
  ]) {
    const q = checkQuery(req(url), TEAM_SPEC);
    assert.equal(q.ok, true, url);
    assert.equal(q.redirect, true, url);
    assert.equal(q.canonical, "teamId=21&sport=NFL");
  }
});

test("no raw query visible: falls back to req.query and never redirects", () => {
  const q = checkQuery({ url: "/api/scores", query: { sport: "NFL", teamId: "21" } }, TEAM_SPEC);
  assert.equal(q.ok, true);
  assert.equal(q.redirect, false);
  assert.equal(checkQuery({ url: "/api/scores", query: { teamId: "21", sport: "NFL", x: "1" } }, TEAM_SPEC).ok, false);
  assert.equal(checkQuery({ url: "/api/scores", query: { teamId: ["21", "6"], sport: "NFL" } }, TEAM_SPEC).ok, false);
});

test("guard: 405 for other methods, 400 keeps the route's shape, 308 points at the canonical URL", () => {
  let res = mockRes();
  assert.equal(guard(req("/api/roster?teamId=21&sport=NFL", { method: "POST" }), res, TEAM_SPEC, { roster: [] }), null);
  assert.equal(res.statusCode, 405);
  assert.deepEqual(res.body.roster, []);

  res = mockRes();
  assert.equal(guard(req("/api/roster?teamId=21&sport=NFL&z=1"), res, TEAM_SPEC, { roster: [] }), null);
  assert.equal(res.statusCode, 400);
  assert.equal(res.headers["cache-control"], "no-store");
  assert.deepEqual(res.body.roster, []);

  res = mockRes();
  assert.equal(guard(req("/api/roster?sport=NFL&teamId=21"), res, TEAM_SPEC), null);
  assert.equal(res.statusCode, 308);
  assert.equal(res.headers.location, "/api/roster?teamId=21&sport=NFL");
  assert.match(res.headers["cache-control"], /s-maxage/);

  // The redirect is rebuilt from the route's name, never copied from the path as sent
  for (const [path, location] of [
    ["/api/roster/", "/api/roster"],
    ["/api/get-meat", "/api/get-meat"],
  ]) {
    res = mockRes();
    guard(req(`${path}?sport=NFL&teamId=21`), res, TEAM_SPEC);
    assert.equal(res.headers.location, `${location}?teamId=21&sport=NFL`, path);
  }
  for (const path of [
    "//evil.example/api/roster",
    "/api/../roster",
    "/api/%2F%2Fevil.example",
    "/x/api/roster",
    "/api/Roster",
  ]) {
    res = mockRes();
    assert.equal(guard(req(`${path}?sport=NFL&teamId=21`), res, TEAM_SPEC, { roster: [] }), null, path);
    assert.equal(res.statusCode, 400, path);
    assert.equal(res.headers.location, undefined, path);
    assert.equal(res.headers["cache-control"], "no-store", path);
    assert.deepEqual(res.body.roster, [], path);
  }

  res = mockRes();
  assert.deepEqual(guard(req("/api/roster?teamId=21&sport=NFL", { method: "HEAD" }), res, TEAM_SPEC), {
    teamId: "21",
    sport: "NFL",
  });
});

test("clientIp prefers Vercel's x-real-ip, then the first x-forwarded-for", () => {
  assert.equal(clientIp({ headers: { "x-real-ip": "9.9.9.9", "x-forwarded-for": "1.1.1.1" } }), "9.9.9.9");
  assert.equal(clientIp({ headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } }), "1.1.1.1");
  assert.equal(clientIp({ headers: {} }), "unknown");
});

// ── Routes ───────────────────────────────────────────────────────────────────
test("scores/roster: junk is rejected before any ESPN call; unknown team is a 400", async () => {
  for (const h of [scores, roster]) {
    let res = await call(h, "/api/x?teamId=21&sport=NFL&cb=1");
    assert.equal(res.statusCode, 400);
    res = await call(h, "/api/x?teamId=21&sport=XYZ");
    assert.equal(res.statusCode, 400);
    assert.equal(espnCalls.length, 0);
    res = await call(h, "/api/x?teamId=9999&sport=NFL"); // well formed, but not on ESPN's list
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "Unknown team.");
  }
  assert.deepEqual((await call(roster, "/api/roster?teamId=1&sport=BAD")).body.roster, []);
});

test("teams: one known code or SOCCER, nothing else", async () => {
  for (const url of [
    "/api/teams?sport=nfl",
    "/api/teams?sport=NFL&x=1",
    "/api/teams",
    "/api/teams?sport=constructor",
  ]) {
    const res = await call(teams, url);
    assert.equal(res.statusCode, 400, url);
    assert.deepEqual(res.body.teams, []);
  }
  assert.equal(espnCalls.length, 0);
  const ok = await call(teams, "/api/teams?sport=NFL");
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(
    ok.body.teams.map(t => t.id),
    ["6", "21"],
  );
});

test("check: no params allowed, results cached at the CDN", async () => {
  assert.equal((await call(check, "/api/check?x=1")).statusCode, 400);
  assert.equal((await call(check, "/api/check?")).statusCode, 308);
  const res = await call(check, "/api/check");
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["cache-control"], /s-maxage=(60|900)/);
  assert.doesNotMatch(res.headers["cache-control"], /no-store/);
});

// ── Rate limit and Gemini budget ─────────────────────────────────────────────
test("memory counter: counts within the window, starts over after it", () => {
  const t = 1_000_000;
  assert.equal(limits.memoryCount("k", 60, t).count, 1);
  assert.equal(limits.memoryCount("k", 60, t + 1000).count, 2);
  assert.equal(limits.memoryCount("other", 60, t + 1000).count, 1);
  assert.equal(limits.memoryCount("k", 60, t + 61_000).count, 1);
});

test("get-meat: per-IP rate limit answers 429 with Retry-After, other IPs unaffected", async () => {
  process.env.RECAP_RATE_LIMIT = "3";
  try {
    for (let i = 0; i < 3; i++)
      assert.equal((await call(meat, "/api/get-meat?teamId=21&sport=NFL&junk=1")).statusCode, 400);
    const res = await call(meat, "/api/get-meat?teamId=21&sport=NFL");
    assert.equal(res.statusCode, 429);
    assert.ok(Number(res.headers["retry-after"]) > 0);
    assert.equal(res.headers["cache-control"], "no-store");
    const other = await call(meat, "/api/get-meat?teamId=21&sport=NFL&junk=1", { headers: { "x-real-ip": "5.6.7.8" } });
    assert.equal(other.statusCode, 400);
  } finally {
    delete process.env.RECAP_RATE_LIMIT;
  }
});

test("Gemini budget: stops after the daily limit, resets the next Pacific day", async () => {
  process.env.GEMINI_DAILY_LIMIT = "2";
  try {
    const day1 = new Date("2026-12-04T20:00:00Z");
    // Different visitors, so only the site-wide budget is tested here
    assert.equal(await limits.takeGeminiCall("1.1.1.1", day1), "ok");
    assert.equal(await limits.takeGeminiCall("2.2.2.2", day1), "ok");
    assert.equal(await limits.takeGeminiCall("3.3.3.3", day1), "site");
    assert.equal(limits.budgetSpent(day1), true);
    assert.equal(await limits.geminiAllowed("4.4.4.4", day1), "site");
    const day2 = new Date("2026-12-05T09:00:00Z"); // 1am Pacific, Dec 5
    assert.equal(limits.budgetSpent(day2), false);
    assert.equal(await limits.takeGeminiCall("3.3.3.3", day2), "ok");
  } finally {
    delete process.env.GEMINI_DAILY_LIMIT;
  }
});

test("per-visitor daily Gemini cap: default 20, others unaffected, the site budget isn't used past the cap", async () => {
  const day = new Date("2026-12-04T20:00:00Z");
  assert.equal(limits.geminiVisitorLimit(), 20);
  for (let i = 0; i < 20; i++) assert.equal(await limits.takeGeminiCall("1.2.3.4", day), "ok", `call ${i + 1}`);
  assert.equal(await limits.geminiAllowed("1.2.3.4", day), "visitor");
  assert.equal(await limits.takeGeminiCall("1.2.3.4", day), "visitor");
  assert.equal(await limits.geminiAllowed("5.6.7.8", day), "ok");

  // The site budget saw only the 20 allowed calls: 21 more from others fill a 41-call budget exactly
  process.env.GEMINI_DAILY_LIMIT = "41";
  process.env.GEMINI_RESERVE_PERCENT = "0"; // (the reserve for new visitors has its own tests)
  try {
    for (let i = 0; i < 21; i++) assert.equal(await limits.takeGeminiCall(`9.9.9.${i}`, day), "ok");
    assert.equal(await limits.takeGeminiCall("9.9.8.1", day), "site");
  } finally {
    delete process.env.GEMINI_DAILY_LIMIT;
    delete process.env.GEMINI_RESERVE_PERCENT;
  }
  // Next Pacific day: allowed again
  limits.resetBudget();
  assert.equal(await limits.geminiAllowed("1.2.3.4", new Date("2026-12-05T09:00:00Z")), "ok");
});

test("GEMINI_VISITOR_DAILY_LIMIT setting changes the cap", async () => {
  process.env.GEMINI_VISITOR_DAILY_LIMIT = "2";
  try {
    assert.equal(await limits.takeGeminiCall("1.2.3.4"), "ok");
    assert.equal(await limits.takeGeminiCall("1.2.3.4"), "ok");
    assert.equal(await limits.takeGeminiCall("1.2.3.4"), "visitor");
  } finally {
    delete process.env.GEMINI_VISITOR_DAILY_LIMIT;
  }
});

test("visitorId: IPv4 as is, IPv6 grouped by /64", () => {
  const id = limits.visitorId;
  assert.equal(id("1.2.3.4"), "1.2.3.4");
  assert.equal(id(""), "unknown");
  assert.equal(id("unknown"), "unknown");
  const net = "2001:db8:1:2::/64";
  for (const ip of [
    "2001:db8:1:2::1",
    "2001:db8:1:2:aaaa:bbbb:cccc:dddd",
    "2001:0DB8:0001:0002:0000:0000:0000:0001",
    "2001:db8:1:2:ffff::",
    "2001:db8:1:2::1%eth0",
    "2001:db8:1:2::5.6.7.8",
  ])
    assert.equal(id(ip), net, ip);
  assert.equal(id("2001:db8:1:3::1"), "2001:db8:1:3::/64");
  assert.equal(id("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(id("::1"), "0:0:0:0::/64");
  assert.equal(id("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(id("0:0:0:0:0:ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(id("1:2:3:4:5:6:7:8:9"), "1:2:3:4:5:6:7:8:9"); // not an address: counted as written
});

test("IPv6: addresses in one /64 share a rate limit and a daily cap", async () => {
  process.env.RECAP_RATE_LIMIT = "1";
  process.env.GEMINI_VISITOR_DAILY_LIMIT = "1";
  try {
    const v6 = ip => ({ headers: { "x-real-ip": ip } });
    assert.equal((await call(meat, "/api/get-meat?junk=1", v6("2001:db8:1:2::1"))).statusCode, 400);
    assert.equal((await call(meat, "/api/get-meat?junk=1", v6("2001:db8:1:2::99"))).statusCode, 429);
    assert.equal((await call(meat, "/api/get-meat?junk=1", v6("2001:db8:1:3::1"))).statusCode, 400);

    assert.equal(await limits.takeGeminiCall("2001:db8:5:6::a"), "ok");
    assert.equal(await limits.takeGeminiCall("2001:db8:5:6::b"), "visitor");
    assert.equal(await limits.takeGeminiCall("2001:db8:5:7::a"), "ok");
  } finally {
    delete process.env.RECAP_RATE_LIMIT;
    delete process.env.GEMINI_VISITOR_DAILY_LIMIT;
  }
});

test("production without Redis: no Gemini call, one loud log; previews keep working", async t => {
  const logged = [];
  t.mock.method(console, "error", (...a) => logged.push(a.join(" ")));
  t.mock.method(console, "warn", () => {});
  process.env.VERCEL_ENV = "production";
  try {
    assert.equal(await limits.geminiAllowed("1.2.3.4"), "redis");
    assert.equal(await limits.takeGeminiCall("1.2.3.4"), "redis");
    assert.equal(await limits.geminiAllowed("5.6.7.8"), "redis");
    assert.equal(logged.length, 1);
    assert.match(logged[0], /REDIS UNAVAILABLE IN PRODUCTION/);

    process.env.VERCEL_ENV = "preview";
    assert.equal(await limits.geminiAllowed("1.2.3.4"), "ok");
    assert.equal(await limits.takeGeminiCall("1.2.3.4"), "ok");
  } finally {
    delete process.env.VERCEL_ENV;
  }
});

test("budget day follows Pacific time", () => {
  assert.equal(limits.budgetDay(new Date("2026-12-05T07:59:00Z")), "2026-12-04");
  assert.equal(limits.budgetDay(new Date("2026-12-05T08:01:00Z")), "2026-12-05");
});

test("seconds until the next budget day (midnight Pacific)", () => {
  assert.equal(limits.secondsUntilNextDay(new Date("2026-12-05T07:00:00Z")), 3600); // 11pm Pacific
  assert.equal(limits.secondsUntilNextDay(new Date("2026-12-05T08:00:00Z")), 86400); // midnight exactly
  assert.equal(limits.secondsUntilNextDay(new Date("2026-12-05T07:59:30Z")), 60); // at least a minute
});

test("get-meat: budget used up → 429 'recaps resume tomorrow', no ESPN or Gemini calls", async () => {
  process.env.GEMINI_DAILY_LIMIT = "1";
  const hadKey = "GEMINI_API_KEY" in process.env,
    oldKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-not-real";
  try {
    await limits.takeGeminiCall("8.8.8.8");
    await limits.takeGeminiCall("8.8.4.4"); // over the limit now
    espnCalls.length = 0;
    const res = await call(meat, "/api/get-meat?teamId=21&sport=NFL");
    assert.equal(res.statusCode, 429);
    assert.deepEqual(res.body, { error: "Daily recap limit reached. Recaps resume tomorrow.", limit: "daily" });
    assert.equal(res.headers["cache-control"], "no-store");
    assert.ok(Number(res.headers["retry-after"]) >= 60);
    assert.equal(espnCalls.length, 0);
  } finally {
    delete process.env.GEMINI_DAILY_LIMIT;
    if (hadKey) process.env.GEMINI_API_KEY = oldKey;
    else delete process.env.GEMINI_API_KEY;
  }
});

// ── Refresh button ───────────────────────────────────────────────────────────
test("Refresh: allowed first time and after the minimum gap, ignored in between", () => {
  const t = 5_000_000;
  assert.equal(refreshAllowed(null, t), true);
  assert.equal(refreshAllowed(t, t + 1000), false);
  assert.equal(refreshAllowed(t, t + REFRESH_MIN_MS - 1), false);
  assert.equal(refreshAllowed(t, t + REFRESH_MIN_MS), true);
  assert.equal(refreshAllowed(t, t - 60_000), true); // clock moved backwards: don't get stuck
});

// @vitest-environment node
// Branch hardening-4, items 3 and 4: per-network caps, the reserve for new visitors, how long recaps are cached,
// and the site-wide Gemini counter shared by previews and production (one Google key).
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  fakeUpstream,
  geminiAnswer,
  NFL_TEAMS,
  EAGLES_SCHEDULE,
  event,
  RECAP,
  PASS,
  call,
  loadApi,
  quietConsole,
  baseEnv,
  fakeRedis,
} from "./fakes.js";

const URL_OK = "/api/get-meat?teamId=21&sport=NFL";
const scheduleWith = events => ({ ...EAGLES_SCHEDULE, events });
const espnWith = events => ({
  "football/nfl/teams?limit=1000": NFL_TEAMS,
  "football/nfl/teams/21/schedule": scheduleWith(events),
  "football/nfl/teams/21": { team: { displayName: "Philadelphia Eagles" } },
});
const answerFor = body => (body.generationConfig.responseSchema.properties.verdict ? PASS : RECAP);
const day = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
const redisOn = () => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake-redis.example");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-token");
};
const loadLimits = async () => {
  vi.resetModules();
  return import("../../api/_limits.js");
};

beforeEach(() => {
  baseEnv();
  quietConsole();
  vi.stubEnv("GEMINI_RESERVE_PERCENT", "0"); // only the reserve tests turn it on
  vi.stubEnv("GEMINI_NETWORK_DAILY_LIMIT", undefined);
  vi.stubEnv("GEMINI_PREVIEW_DAILY_LIMIT", undefined);
});

describe("item 3: per-network daily caps", () => {
  it("addresses in one IPv4 /24 share a cap; another /24 is unaffected", async () => {
    vi.stubEnv("GEMINI_VISITOR_DAILY_LIMIT", "2");
    vi.stubEnv("GEMINI_NETWORK_DAILY_LIMIT", "4");
    const { takeGeminiCall } = await loadLimits();
    for (const ip of ["1.2.3.4", "1.2.3.4", "1.2.3.5", "1.2.3.5"]) expect(await takeGeminiCall(ip)).toBe("ok");
    expect(await takeGeminiCall("1.2.3.99")).toBe("network"); // a third address, same /24
    expect(await takeGeminiCall("1.2.4.4")).toBe("ok"); // a different /24
  });

  it("IPv6 addresses in one /48 share a cap even across different /64s", async () => {
    vi.stubEnv("GEMINI_VISITOR_DAILY_LIMIT", "2");
    vi.stubEnv("GEMINI_NETWORK_DAILY_LIMIT", "2");
    const { takeGeminiCall } = await loadLimits();
    expect(await takeGeminiCall("2001:db8:1:1::1")).toBe("ok");
    expect(await takeGeminiCall("2001:db8:1:2::1")).toBe("ok");
    expect(await takeGeminiCall("2001:db8:1:3::1")).toBe("network");
    expect(await takeGeminiCall("2001:db8:2:1::1")).toBe("ok"); // another /48
  });

  it("network ids: /24, /48, IPv4-in-IPv6, and one shared bucket for unknown or malformed addresses", async () => {
    const { networkId } = await loadLimits();
    expect(networkId("1.2.3.4")).toBe("1.2.3.0/24");
    expect(networkId("2001:db8:1:2::9")).toBe("2001:db8:1::/48");
    expect(networkId("::ffff:1.2.3.4")).toBe("1.2.3.0/24");
    expect(networkId("2001:0DB8:0001:ffff:0:0:0:1")).toBe("2001:db8:1::/48");
    for (const bad of ["unknown", "", "not-an-ip", "1:2:3:4:5:6:7:8:9"]) expect(networkId(bad)).toBe("unknown");
  });

  it("counts in the shared store under a per-day, per-network key, and stops asking Redis once over", async () => {
    redisOn();
    vi.stubEnv("GEMINI_NETWORK_DAILY_LIMIT", "2");
    const { store, redis } = fakeRedis();
    const { calls } = fakeUpstream({ redis });
    const { takeGeminiCall, geminiAllowed } = await loadLimits();
    expect(await takeGeminiCall("1.2.3.4")).toBe("ok");
    expect(await takeGeminiCall("1.2.3.5")).toBe("ok");
    expect(store.get(`local:gemini:net:${day()}:1.2.3.0/24`)).toBe(2);
    expect(await takeGeminiCall("1.2.3.6")).toBe("network");
    const asked = calls.redis.length;
    expect(await takeGeminiCall("1.2.3.7")).toBe("network");
    expect(await geminiAllowed("1.2.3.8")).toBe("network");
    expect(calls.redis.length).toBe(asked); // this server already knew: no more Redis commands
    // another server's count in the shared store is honoured by the pre-check too
    store.set(`local:gemini:net:${day()}:9.9.9.0/24`, 2);
    expect(await geminiAllowed("9.9.9.9")).toBe("network");
  });

  it("the handler answers 'recaps resume tomorrow' when the network is over", async () => {
    vi.stubEnv("GEMINI_NETWORK_DAILY_LIMIT", "2");
    const api = await loadApi();
    const { calls } = fakeUpstream({
      espn: espnWith(EAGLES_SCHEDULE.events),
      gemini: (m, body) => geminiAnswer(answerFor(body)),
    });
    expect((await call(api.meat, URL_OK, { ip: "1.2.3.4" })).statusCode).toBe(200); // uses the network's 2 calls
    calls.espn.length = 0;
    const res = await call(api.meat, URL_OK, { ip: "1.2.3.5" });
    expect(res.statusCode).toBe(429);
    expect(res.body.limit).toBe("daily");
    expect(calls.espn).toEqual([]); // stopped before any ESPN work
  });
});

describe("item 3: the reserve for new visitors", () => {
  beforeEach(() => {
    vi.stubEnv("GEMINI_DAILY_LIMIT", "10");
    vi.stubEnv("GEMINI_RESERVE_PERCENT", "30"); // 3 calls reserved, 7 for everyone
    vi.stubEnv("GEMINI_VISITOR_DAILY_LIMIT", "20");
    vi.stubEnv("GEMINI_NETWORK_DAILY_LIMIT", "100");
  });

  it("heavy visitors can't touch the reserve; fresh visitors in fresh networks can, until the whole budget is gone", async () => {
    const { takeGeminiCall, geminiAllowed } = await loadLimits();
    for (let i = 0; i < 7; i++) expect(await takeGeminiCall("1.1.1.1"), `call ${i + 1}`).toBe("ok");
    expect(await takeGeminiCall("1.1.1.1")).toBe("site"); // 8th: would be in the reserve
    expect(await geminiAllowed("1.1.1.1")).toBe("site");
    expect(await geminiAllowed("2.2.2.2")).toBe("ok"); // a fresh visitor may still use the reserve
    expect(await takeGeminiCall("2.2.2.2")).toBe("ok");
    expect(await takeGeminiCall("2.2.2.2")).toBe("ok"); // a recap's second call
    expect(await takeGeminiCall("2.2.2.2")).toBe("site"); // that visitor has now used a recap's worth
    expect(await takeGeminiCall("3.3.3.3")).toBe("ok"); // 10th and last call of the day
    expect(await takeGeminiCall("4.4.4.4")).toBe("site");
    expect(await geminiAllowed("5.5.5.5")).toBe("site");
  });

  it("a visitor in a busy network (more than one recap's worth already) isn't a new visitor either", async () => {
    const { takeGeminiCall } = await loadLimits();
    for (let i = 0; i < 7; i++) await takeGeminiCall(`1.1.1.${i}`); // same /24, 1 call each: pool used up
    expect(await takeGeminiCall("1.1.1.50")).toBe("site"); // the network has made 7 calls
    expect(await takeGeminiCall("8.8.8.8")).toBe("ok");
  });

  it("a refused request leaves the shared site count where it was, so the reserve isn't eaten by refusals", async () => {
    redisOn();
    const { store, redis } = fakeRedis();
    fakeUpstream({ redis });
    const { takeGeminiCall } = await loadLimits();
    for (let i = 0; i < 7; i++) await takeGeminiCall("1.1.1.1");
    for (let i = 0; i < 5; i++) expect(await takeGeminiCall("1.1.1.1")).toBe("site");
    expect(store.get(`gemini:${day()}`)).toBe(7);
    // ...and the three reserved calls are all still there for new visitors
    for (const ip of ["2.2.2.2", "3.3.3.3", "4.4.4.4"]) expect(await takeGeminiCall(ip)).toBe("ok");
    expect(await takeGeminiCall("5.5.5.5")).toBe("site");
  });

  it("previews never use the reserve", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const { takeGeminiCall } = await loadLimits();
    for (let i = 0; i < 7; i++) await takeGeminiCall("1.1.1.1");
    expect(await takeGeminiCall("2.2.2.2")).toBe("site");
  });

  it("the reserve is 25% of the budget unless told otherwise, and nonsense settings fall back to that", async () => {
    for (const setting of [undefined, "", "abc", "-5", "95", "2.5"]) {
      vi.stubEnv("GEMINI_DAILY_LIMIT", "8"); // 25% → 2 reserved, 6 for everyone
      vi.stubEnv("GEMINI_RESERVE_PERCENT", setting);
      const { takeGeminiCall } = await loadLimits();
      for (let i = 0; i < 6; i++) expect(await takeGeminiCall("1.1.1.1"), `${setting}`).toBe("ok");
      expect(await takeGeminiCall("1.1.1.1"), `${setting}`).toBe("site");
      expect(await takeGeminiCall("2.2.2.2"), `${setting}`).toBe("ok");
    }
  });

  it("GEMINI_RESERVE_PERCENT=0 turns the reserve off", async () => {
    vi.stubEnv("GEMINI_RESERVE_PERCENT", "0");
    const { takeGeminiCall } = await loadLimits();
    for (let i = 0; i < 10; i++) expect(await takeGeminiCall("1.1.1.1")).toBe("ok");
    expect(await takeGeminiCall("1.1.1.1")).toBe("site");
  });
});

describe("item 3: how long a recap is cached", () => {
  const HOUR = 3600_000;
  const maxAge = res => Number(res.headers["cache-control"].match(/s-maxage=(\d+)/)[1]);

  it("until the next game is over (3 h after it starts), not a flat hour", async () => {
    const api = await loadApi();
    const events = [
      event("2", { daysAgo: 5, us: 39, them: 38 }),
      event("3", { daysAgo: -10 / 24, done: false, opp: "Arizona Cardinals", oppId: "22" }), // in 10 hours
    ];
    fakeUpstream({ espn: espnWith(events), gemini: (m, body) => geminiAnswer(answerFor(body)) });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(Math.abs(maxAge(res) - 13 * 3600)).toBeLessThan(120); // 10 h + the 3 h the game lasts
    expect(res.headers["cache-control"]).toMatch(/stale-while-revalidate=600$/);
  });

  it("never more than a day, never less than an hour", async () => {
    const { recapMaxAge } = await import("../../api/get-meat.js");
    const now = Date.now();
    const next = ms => [{ completed: false, canceled: false, date: new Date(now + ms).toISOString() }];
    expect(recapMaxAge(next(5 * 24 * HOUR), now)).toBe(86400);
    expect(recapMaxAge(next(10 * 60_000), now)).toBe(Math.round((10 * 60_000 + 3 * HOUR) / 1000)); // just over 3 h
    expect(recapMaxAge(next(-HOUR), now)).toBe(3600); // in progress
    expect(recapMaxAge(next(-30 * 24 * HOUR), now)).toBe(3600); // overdue/unfinished
    expect(recapMaxAge([], now)).toBe(86400); // nothing scheduled: off season
    expect(recapMaxAge([{ completed: false, canceled: true, date: new Date(now + HOUR).toISOString() }], now)).toBe(
      86400,
    );
    expect(recapMaxAge(undefined, now)).toBe(86400);
  });

  it("a game in progress right now → the one-hour minimum", async () => {
    const api = await loadApi();
    const events = [
      event("2", { daysAgo: 5, us: 39, them: 38 }),
      event("3", { daysAgo: 1 / 24, done: false, opp: "Arizona Cardinals", oppId: "22" }), // started an hour ago
    ];
    fakeUpstream({ espn: espnWith(events), gemini: (m, body) => geminiAnswer(answerFor(body)) });
    expect(maxAge(await call(api.meat, URL_OK))).toBe(3600);
  });
});

describe("item 4: one site-wide counter for previews and production", () => {
  it("previews and production spend from the same site-wide count (they share one Google key)", async () => {
    redisOn();
    vi.stubEnv("GEMINI_DAILY_LIMIT", "4");
    const { store, redis } = fakeRedis();
    fakeUpstream({ redis });
    let limits = await loadLimits();
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await limits.takeGeminiCall("1.1.1.1")).toBe("ok");
    expect(await limits.takeGeminiCall("1.1.1.1")).toBe("ok");
    vi.stubEnv("VERCEL_ENV", "production");
    limits = await loadLimits();
    expect(await limits.takeGeminiCall("2.2.2.2")).toBe("ok");
    expect(await limits.takeGeminiCall("2.2.2.2")).toBe("ok");
    expect(await limits.takeGeminiCall("3.3.3.3")).toBe("site"); // the preview's two calls count against it
    expect(store.get(`gemini:${day()}`)).toBeGreaterThanOrEqual(4);
    expect([...store.keys()].some(k => /^(preview|production):gemini:\d/.test(k))).toBe(false);
    // per-visitor counts stay per environment
    expect(store.get(`preview:gemini:ip:${day()}:1.1.1.1`)).toBe(2);
    expect(store.get(`production:gemini:ip:${day()}:2.2.2.2`)).toBe(2);
  });

  it("previews have their own small daily cap, so testing can't use up production's budget", async () => {
    redisOn();
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("GEMINI_DAILY_LIMIT", "100");
    vi.stubEnv("GEMINI_PREVIEW_DAILY_LIMIT", "3");
    const { store, redis } = fakeRedis();
    fakeUpstream({ redis });
    const limits = await loadLimits();
    for (const ip of ["1.1.1.1", "2.2.2.2", "3.3.3.3"]) expect(await limits.takeGeminiCall(ip)).toBe("ok");
    expect(await limits.takeGeminiCall("4.4.4.4")).toBe("site");
    expect(await limits.geminiAllowed("5.5.5.5")).toBe("site");
    expect(store.get(`gemini:${day()}`)).toBe(3); // the refused one didn't take any of production's budget
    // production isn't held to the preview cap
    vi.stubEnv("VERCEL_ENV", "production");
    const prod = await loadLimits();
    expect(await prod.takeGeminiCall("6.6.6.6")).toBe("ok");
  });
});

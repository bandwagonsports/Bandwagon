// @vitest-environment node
// Branch hardening-4, items 1 and 2: how many Upstash commands a request costs, and what happens when Upstash is down.
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  fakeUpstream,
  json,
  geminiAnswer,
  NFL_TEAMS,
  EAGLES_SCHEDULE,
  RECAP,
  PASS,
  call,
  loadApi,
  quietConsole,
  baseEnv,
  fakeRedis,
} from "./fakes.js";

const URL_OK = "/api/get-meat?teamId=21&sport=NFL";
const ESPN = {
  "football/nfl/teams?limit=1000": NFL_TEAMS,
  "football/nfl/teams/21/schedule": EAGLES_SCHEDULE,
  "football/nfl/teams/21": { team: { displayName: "Philadelphia Eagles" } },
};
const answerFor = body => (body.generationConfig.responseSchema.properties.verdict ? PASS : RECAP);
const commandCount = calls => calls.redis.reduce((n, batch) => n + batch.length, 0);
const redisOn = () => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake-redis.example");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-token");
};

let api, errors;
beforeEach(async () => {
  baseEnv();
  errors = quietConsole();
  api = await loadApi();
});

describe("item 1: validate before touching Redis", () => {
  const ROUTES = [
    ["meat", "/api/get-meat"],
    ["scores", "/api/scores"],
    ["roster", "/api/roster"],
    ["teams", "/api/teams"],
  ];

  it.each(ROUTES)(
    "%s: malformed, unknown-param and wrong-method requests cost zero Redis commands",
    async (name, path) => {
      redisOn();
      const { calls } = fakeUpstream({ espn: ESPN, redis: fakeRedis().redis });
      const bad = [
        [`${path}?junk=1`, "GET"],
        [`${path}?teamId=zzz&sport=NFL&sport=NHL`, "GET"],
        [`${path}?sport=NFL&teamId=21`, "GET"], // valid values but not the canonical order â†’ 308
        [`${path}?teamId=21&sport=NFL`, "POST"],
      ];
      for (const [url, method] of bad) await call(api[name], url, { method });
      expect(calls.redis).toEqual([]);
    },
  );

  it.each([
    ["scores", "/api/scores?teamId=21&sport=NFL"],
    ["roster", "/api/roster?teamId=21&sport=NFL"],
    ["teams", "/api/teams?sport=NFL"],
    ["check", "/api/check"],
  ])("%s: a HEAD does the same work as a GET, so it is counted in the shared limit like one", async (name, url) => {
    redisOn();
    const { calls } = fakeUpstream({ espn: ESPN, redis: fakeRedis().redis });
    await call(api[name], url, { method: "HEAD" });
    expect(calls.redis.map(b => b.map(c => c[0]))).toEqual([["INCR", "EXPIRE", "TTL"]]);
  });

  it("check: a request with a stray query string costs zero Redis commands", async () => {
    redisOn();
    const { calls } = fakeUpstream({ espn: ESPN, redis: fakeRedis().redis });
    await call(api.check, "/api/check?x=1");
    expect(calls.redis).toEqual([]);
  });

  it("junk requests are still counted in memory, so a looping visitor is cut off without Redis", async () => {
    redisOn();
    vi.stubEnv("RECAP_RATE_LIMIT", "2");
    api = await loadApi();
    const { calls } = fakeUpstream({ espn: ESPN, redis: fakeRedis().redis });
    for (let i = 0; i < 2; i++) expect((await call(api.meat, `${URL_OK}&junk=${i}`)).statusCode).toBe(400);
    const res = await call(api.meat, URL_OK); // a valid request from the same visitor
    expect(res.statusCode).toBe(429);
    expect(calls.redis).toEqual([]);
  });

  it("a valid request costs exactly the 3 rate-limit commands (INCR, EXPIRE NX, TTL)", async () => {
    redisOn();
    const { calls } = fakeUpstream({ espn: ESPN, redis: fakeRedis().redis, gemini: [] });
    vi.stubEnv("GEMINI_API_KEY", "");
    await call(api.meat, URL_OK); // no Gemini key: stops right after the rate limit
    expect(calls.redis).toHaveLength(1);
    expect(calls.redis[0].map(c => c[0])).toEqual(["INCR", "EXPIRE", "TTL"]);
  });

  it("once Redis says a visitor is over the limit, later requests skip Redis entirely", async () => {
    redisOn();
    const { calls } = fakeUpstream({ espn: ESPN, redis: () => json([{ result: 31 }, { result: 0 }, { result: 250 }]) });
    const first = await call(api.meat, URL_OK);
    expect(first.statusCode).toBe(429);
    expect(first.headers["retry-after"]).toBe("250");
    for (let i = 0; i < 5; i++) {
      const again = await call(api.meat, URL_OK);
      expect(again.statusCode).toBe(429);
      expect(Number(again.headers["retry-after"])).toBeGreaterThan(0);
      expect(Number(again.headers["retry-after"])).toBeLessThanOrEqual(250);
    }
    expect(calls.redis).toHaveLength(1); // only the first request asked Redis
  });

  it("the memory 'over the limit' note ends when the window does", async () => {
    redisOn();
    const { redis } = fakeRedis();
    const { calls } = fakeUpstream({ espn: ESPN, redis: () => json([{ result: 31 }, { result: 0 }, { result: 250 }]) });
    void redis;
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    await call(api.meat, URL_OK);
    await call(api.meat, URL_OK);
    expect(calls.redis).toHaveLength(1);
    clock.mockReturnValue(start + 251_000);
    await call(api.meat, URL_OK);
    expect(calls.redis).toHaveLength(2); // asks again once the window is over
  });

  it("a looping client's Redis cost stops growing with its request rate", async () => {
    redisOn();
    const { store, redis } = fakeRedis();
    const { calls } = fakeUpstream({ espn: ESPN, redis });
    vi.stubEnv("GEMINI_API_KEY", "");
    for (let i = 0; i < 300; i++) await call(api.meat, URL_OK);
    // The first 30 pass the limit (3 commands each); the other 270 are refused from memory
    expect(commandCount(calls)).toBe(30 * 3);
    expect(store.get("local:rl:meat:1.2.3.4")).toBe(30);
  });

  it("the Gemini pre-check skips Redis once this server knows the visitor is over their daily cap", async () => {
    redisOn();
    const { store, redis } = fakeRedis();
    const { calls } = fakeUpstream({ espn: ESPN, redis });
    const { geminiAllowed } = await import("../../api/_limits.js");
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
    store.set(`local:gemini:ip:${day}:1.2.3.4`, 20);
    expect(await geminiAllowed("1.2.3.4")).toBe("visitor");
    const asked = commandCount(calls);
    expect(asked).toBeGreaterThan(0);
    for (let i = 0; i < 4; i++) expect(await geminiAllowed("1.2.3.4")).toBe("visitor");
    expect(commandCount(calls)).toBe(asked);
  });
});

describe("item 2: Redis down", () => {
  const prod = () => {
    vi.stubEnv("VERCEL_ENV", "production");
    redisOn();
  };
  const down = () => json({}, 500);

  it("rate limits keep working from memory and new Gemini calls are refused (fail closed)", async () => {
    prod();
    vi.stubEnv("RECAP_RATE_LIMIT", "2");
    api = await loadApi();
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP), redis: down });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(502);
    expect((await call(api.meat, URL_OK)).statusCode).toBe(502);
    expect((await call(api.meat, URL_OK)).statusCode).toBe(429); // the in-memory limit still applies
    expect(calls.gemini).toEqual([]);
  });

  it("after a failure Redis isn't asked again for a while, so each request doesn't wait out the timeout", async () => {
    prod();
    const { calls } = fakeUpstream({ espn: ESPN, redis: down });
    for (let i = 0; i < 5; i++) await call(api.meat, URL_OK, { ip: `7.7.7.${i}` });
    expect(calls.redis).toHaveLength(1);
  });

  it("Redis is tried again once the pause is over", async () => {
    prod();
    const { calls } = fakeUpstream({ espn: ESPN, redis: down });
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    await call(api.meat, URL_OK);
    clock.mockReturnValue(start + 31_000);
    await call(api.meat, URL_OK, { ip: "7.7.7.7" });
    expect(calls.redis).toHaveLength(2);
  });

  it("a recap this server already made is still served, with no Gemini call", async () => {
    prod();
    const good = fakeRedis();
    let up = true;
    const { calls } = fakeUpstream({
      espn: ESPN,
      gemini: (model, body) => geminiAnswer(answerFor(body)),
      redis: cmds => (up ? good.redis(cmds) : down()),
    });
    const first = await call(api.meat, URL_OK);
    expect(first.statusCode).toBe(200);
    expect(calls.gemini).toHaveLength(2);

    up = false;
    const outage = await call(api.meat, URL_OK, { ip: "8.8.8.8" });
    expect(outage.statusCode).toBe(200);
    expect(outage.body).toEqual(first.body);
    expect(outage.headers["x-bandwagon-partial"]).toBeUndefined();
    expect(outage.headers["cache-control"]).toMatch(/^s-maxage=\d+/);
    expect(calls.gemini).toHaveLength(2); // nothing new was written
    expect(errors.join("\n")).toMatch(/REDIS UNAVAILABLE IN PRODUCTION/);
  });

  it("a team with no saved recap gets the usual 'unavailable' answer, never a new Gemini call", async () => {
    prod();
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP), redis: down });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(calls.gemini).toEqual([]);
  });

  it("Redis failing partway through a recap (budget check passed, counting fails) still serves a saved copy", async () => {
    prod();
    const good = fakeRedis();
    let failCounting = false;
    fakeUpstream({
      espn: ESPN,
      gemini: (model, body) => geminiAnswer(answerFor(body)),
      redis: cmds =>
        failCounting && cmds[0][0] === "INCR" && cmds[0][1].includes(":gemini:") ? down() : good.redis(cmds),
    });
    const first = await call(api.meat, URL_OK);
    expect(first.statusCode).toBe(200);
    failCounting = true;
    const res = await call(api.meat, URL_OK, { ip: "8.8.4.4" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(first.body);
  });

  it("scores, teams and roster don't each wait on a dead Redis", async () => {
    prod();
    const { calls } = fakeUpstream({ espn: ESPN, redis: down });
    await call(api.teams, "/api/teams?sport=NFL", { ip: "1.1.1.1" });
    await call(api.teams, "/api/teams?sport=NFL", { ip: "2.2.2.2" });
    await call(api.scores, "/api/scores?teamId=21&sport=NFL", { ip: "3.3.3.3" });
    expect(calls.redis).toHaveLength(1);
  });
});

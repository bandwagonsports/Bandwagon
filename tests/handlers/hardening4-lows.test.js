// @vitest-environment node
// Branch hardening-4, item 5 (the smaller fixes): site counters that never evict, Redis error entries, Gemini 5xx,
// the short cache for unchecked recaps, HEAD on get-meat, a rate limit on check, and the stale ESPN team list.
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  fakeUpstream,
  json,
  geminiAnswer,
  NFL_TEAMS,
  teamList,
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
const gErr = (status, message) => json({ error: { code: status, message } }, status);
const answerFor = body => (body.generationConfig.responseSchema.properties.verdict ? PASS : RECAP);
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

describe("site-wide counters never evict", () => {
  it("a flood of made-up visitors can't push the site's count out of memory", async () => {
    vi.stubEnv("GEMINI_DAILY_LIMIT", "5200");
    vi.stubEnv("GEMINI_RESERVE_PERCENT", "0");
    vi.stubEnv("GEMINI_NETWORK_DAILY_LIMIT", "100000");
    vi.stubEnv("GEMINI_PREVIEW_DAILY_LIMIT", "100000"); // (local runs are capped like previews)
    vi.resetModules();
    const limits = await import("../../api/_limits.js");
    // 5,100 visitors fill the per-visitor memory (5,000 keys) and evict its oldest entries...
    for (let i = 0; i < 5100; i++) expect(await limits.takeGeminiCall(`10.${i >> 8}.${i & 255}.1`)).toBe("ok");
    // ...but the site's own count survives: 100 more calls reach the 5,200 budget exactly
    for (let i = 0; i < 100; i++) expect(await limits.takeGeminiCall(`11.0.${i}.1`)).toBe("ok");
    expect(await limits.takeGeminiCall("12.0.0.1")).toBe("site");
  });
});

describe("a Redis answer with an error entry is a failure", () => {
  it("one bad entry in the batch → this server's own count is used, not the other numbers in the answer", async () => {
    redisOn();
    vi.stubEnv("RECAP_RATE_LIMIT", "5");
    vi.stubEnv("GEMINI_API_KEY", "");
    const { calls } = fakeUpstream({
      espn: ESPN,
      // INCR says "99 requests" but EXPIRE came back as an error: the whole answer can't be trusted
      redis: () => json([{ result: 99 }, { error: "ERR syntax error" }, { result: 600 }]),
    });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502); // not 429: Redis's count was ignored
    expect(calls.redis).toHaveLength(1);
  });

  it("in production an error entry on the budget count means no Gemini call (fail closed)", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    redisOn();
    const good = fakeRedis();
    const { calls } = fakeUpstream({
      espn: ESPN,
      gemini: () => geminiAnswer(RECAP),
      redis: cmds =>
        cmds[0][0] === "INCR" && cmds[0][1].includes(":gemini:")
          ? json([{ result: 1 }, { error: "ERR oops" }])
          : good.redis(cmds),
    });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(calls.gemini).toEqual([]);
  });
});

describe("Gemini 5xx is treated like 503", () => {
  it.each([500, 502, 504])(
    "a %i from the primary model → one retry, then the fallback model writes the recap",
    async status => {
      vi.useFakeTimers(); // the retry pauses 2 s
      const { calls } = fakeUpstream({
        espn: ESPN,
        gemini: (model, body) =>
          model === "gemini-3.5-flash-lite" ? gErr(status, "Internal") : geminiAnswer(answerFor(body), model),
      });
      const pending = call(api.meat, URL_OK);
      await vi.advanceTimersByTimeAsync(10_000);
      const res = await pending;
      vi.useRealTimers();
      expect(res.statusCode).toBe(200);
      expect(res.body.whatYouMissed).toBe(RECAP.whatYouMissed);
      expect(calls.gemini.map(c => c.model).slice(0, 3)).toEqual([
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-2.5-flash-lite",
      ]);
    },
  );

  it("a 400 is still a real error, with no fallback", async () => {
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => gErr(400, "Bad request") });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(502);
    expect(calls.gemini).toHaveLength(1);
  });
});

describe("a recap whose fact check was skipped is cached only briefly", () => {
  it("unreadable checker answer → 200 with s-maxage=300", async () => {
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(RECAP), geminiAnswer("not json at all")] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("s-maxage=300, stale-while-revalidate=600");
    expect(errors.join("\n")).toMatch(/fact check skipped/);
  });

  it("a recap that was checked keeps the long cache", async () => {
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(RECAP), geminiAnswer(PASS)] });
    const res = await call(api.meat, URL_OK);
    expect(res.headers["cache-control"]).toMatch(/^s-maxage=(?!300,)\d+/);
  });
});

describe("HEAD on get-meat", () => {
  it("answers 200 without running the pipeline: no ESPN, Gemini or Redis, and it is never cached", async () => {
    redisOn();
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP), redis: fakeRedis().redis });
    const res = await call(api.meat, URL_OK, { method: "HEAD" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toBeUndefined();
    expect(calls.espn).toEqual([]);
    expect(calls.gemini).toEqual([]);
    expect(calls.redis).toEqual([]);
  });

  it("a HEAD with a bad query is still refused", async () => {
    fakeUpstream({ espn: ESPN });
    expect((await call(api.meat, "/api/get-meat?junk=1", { method: "HEAD" })).statusCode).toBe(400);
  });

  it("a HEAD never leaves a cached empty answer that a later GET would be served", async () => {
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(RECAP), geminiAnswer(PASS)] });
    const head = await call(api.meat, URL_OK, { method: "HEAD" });
    expect(head.headers["cache-control"]).not.toMatch(/s-maxage|max-age=[1-9]/);
    const get = await call(api.meat, URL_OK);
    expect(get.statusCode).toBe(200);
    expect(get.body.whatYouMissed).toBe(RECAP.whatYouMissed);
  });
});

describe("check has a small rate limit", () => {
  it("the 11th request from one visitor in 10 minutes is refused; others are fine", async () => {
    fakeUpstream({ espn: {} });
    for (let i = 0; i < 10; i++) expect((await call(api.check, "/api/check")).statusCode).toBe(200);
    const blocked = await call(api.check, "/api/check");
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect(blocked.headers["cache-control"]).toBe("no-store");
    expect((await call(api.check, "/api/check", { ip: "9.9.9.9" })).statusCode).toBe(200);
  });

  it("a stray query string is refused without counting in Redis", async () => {
    redisOn();
    const { calls } = fakeUpstream({ espn: {}, redis: fakeRedis().redis });
    expect((await call(api.check, "/api/check?x=1")).statusCode).toBe(400);
    expect(calls.redis).toEqual([]);
  });
});

describe("the ESPN team list when ESPN fails", () => {
  const HOUR = 3600_000;
  const BIG = teamList(
    Array.from({ length: 32 }, (_, i) => ({ id: String(100 + i), name: `T${i}`, displayName: `Team ${i}` })),
  );
  const slow = body => () => new Promise(resolve => setTimeout(() => resolve(json(body)), 20));

  it("an expired list is still served when ESPN is down, cached only briefly", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    let down = false;
    const { calls } = fakeUpstream({
      espn: { "football/nfl/teams?limit=1000": () => (down ? json({}, 500) : json(NFL_TEAMS)) },
    });
    const fresh = await call(api.teams, "/api/teams?sport=NFL");
    expect(fresh.statusCode).toBe(200);
    expect(fresh.headers["cache-control"]).toBe("s-maxage=86400, stale-while-revalidate=86400");

    down = true;
    clock.mockReturnValue(start + 7 * HOUR); // past the 6 hour life of the saved list
    const stale = await call(api.teams, "/api/teams?sport=NFL");
    expect(stale.statusCode).toBe(200);
    expect(stale.body.teams.map(t => t.id).sort()).toEqual(["21", "6"]);
    expect(stale.headers["cache-control"]).toBe("s-maxage=300"); // not a day: ESPN will be asked again soon
    const asked = calls.espn.length;

    // ...and ESPN isn't hammered: within the next minute the saved list is served without asking
    clock.mockReturnValue(start + 7 * HOUR + 30_000);
    expect((await call(api.teams, "/api/teams?sport=NFL")).statusCode).toBe(200);
    expect(calls.espn.length).toBe(asked);
    // after that minute it tries again
    clock.mockReturnValue(start + 7 * HOUR + 61_000);
    await call(api.teams, "/api/teams?sport=NFL");
    expect(calls.espn.length).toBe(asked + 1);
  });

  it("a team on the expired list can still be recapped, scored or rostered (validTeam works)", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    const espn = { ...ESPN };
    fakeUpstream({ espn });
    await call(api.teams, "/api/teams?sport=NFL");
    clock.mockReturnValue(start + 7 * HOUR);
    espn["football/nfl/teams?limit=1000"] = () => json({}, 500);
    const res = await call(api.scores, "/api/scores?teamId=21&sport=NFL");
    expect(res.statusCode).toBe(200);
  });

  it("no saved list at all: the failure is still an error, and a later request tries again", async () => {
    let down = true;
    const { calls } = fakeUpstream({
      espn: { "football/nfl/teams?limit=1000": () => (down ? json({}, 500) : json(NFL_TEAMS)) },
    });
    expect((await call(api.teams, "/api/teams?sport=NFL")).statusCode).toBe(502);
    down = false;
    expect((await call(api.teams, "/api/teams?sport=NFL")).statusCode).toBe(200); // the failed attempt isn't kept
    expect(calls.espn).toHaveLength(2);
  });

  it("requests at the same moment share one ESPN call for the list", async () => {
    const { calls } = fakeUpstream({ espn: { "football/nfl/teams?limit=1000": slow(NFL_TEAMS) } });
    const all = await Promise.all(
      Array.from({ length: 6 }, (_, i) => call(api.teams, "/api/teams?sport=NFL", { ip: `5.5.5.${i}` })),
    );
    expect(all.map(r => r.statusCode)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(calls.espn).toHaveLength(1);
  });

  it("check says a league whose list is only the expired copy is not OK, and that it is stale", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    let down = false;
    fakeUpstream({
      espn: Object.fromEntries(
        [
          "football/nfl",
          "basketball/nba",
          "baseball/mlb",
          "hockey/nhl",
          "soccer/fifa.world",
          "soccer/eng.1",
          "soccer/esp.1",
          "soccer/ger.1",
          "soccer/ita.1",
          "soccer/fra.1",
          "soccer/usa.1",
          "soccer/mex.1",
          "soccer/eng.2",
          "soccer/eng.3",
          "soccer/eng.4",
        ].map(p => [`${p}/teams?limit=1000`, () => (down ? json({}, 500) : json(BIG))]),
      ),
    });
    const healthy = (await call(api.check, "/api/check")).body.all.find(r => r.sport === "NFL");
    expect(healthy.ok).toBe(true);
    expect(healthy.stale).toBeUndefined();
    down = true;
    clock.mockReturnValue(start + 7 * HOUR);
    const res = await call(api.check, "/api/check", { ip: "9.9.9.9" });
    const nfl = res.body.all.find(r => r.sport === "NFL");
    expect(nfl.ok).toBe(false);
    expect(nfl.stale).toBe(true);
    expect(res.body.badCount).toBeGreaterThan(0);
  });
});

// @vitest-environment node
// /api/get-meat end to end: fake ESPN + fake Gemini (+ fake Upstash for the shared rate limit).
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  fakeUpstream,
  json,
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
} from "./fakes.js";

const URL_OK = "/api/get-meat?teamId=21&sport=NFL";
const ESPN = {
  "football/nfl/teams?limit=1000": NFL_TEAMS,
  "football/nfl/teams/21/schedule": EAGLES_SCHEDULE,
  "football/nfl/teams/21": { team: { displayName: "Philadelphia Eagles" } },
};
const gErr = (status, message) => json({ error: { code: status, message } }, status);

let api, errors;
beforeEach(async () => {
  baseEnv();
  errors = quietConsole();
  api = await loadApi();
});

const reload = async () => (api = await loadApi()); // after changing env vars the modules read at load time

describe("success", () => {
  it("writes the recap from ESPN facts, fact-checks it, and caches it for an hour", async () => {
    const { calls } = fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(RECAP), geminiAnswer(PASS)] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("s-maxage=3600, stale-while-revalidate=600");
    expect(res.body).toEqual({
      whatYouMissed: RECAP.whatYouMissed,
      hotTakes: RECAP.hotTakes,
      waterCooler: "- One-point win in Dallas.\n- Arizona is next.",
    });

    // Two Gemini calls: the writer, then the fact checker, each sent the real facts and the key from settings
    expect(calls.gemini.map(c => c.model)).toEqual(["gemini-3.5-flash-lite", "gemini-3.5-flash-lite"]);
    const [writer, checker] = calls.gemini;
    expect(writer.headers["x-goog-api-key"]).toBe("test-key-not-real");
    const facts = writer.body.contents[0].parts[0].text;
    expect(facts).toMatch(/^Team: Philadelphia Eagles$/m);
    expect(facts).toMatch(/W 39-38 at Dallas Cowboys/);
    expect(facts).toMatch(/L 11-19 vs New York Giants/);
    expect(facts).toMatch(/^Next game: at Arizona Cardinals/m);
    expect(writer.body.generationConfig.responseMimeType).toBe("application/json");
    expect(checker.body.contents[0].parts[0].text).toContain(`WHAT_YOU_MISSED: ${RECAP.whatYouMissed}`);
  });

  it("applies the fact checker's fixes line by line", async () => {
    const fix = {
      verdict: "FIX",
      fixes: [
        { field: "WHAT_YOU_MISSED", problem: "made-up comeback", corrected: "The Eagles beat Dallas 39-38." },
        { field: "WATER_COOLER_2", problem: "wrong opponent", corrected: "- Arizona is up next, on the road." },
      ],
    };
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(RECAP), geminiAnswer(fix)] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.body.whatYouMissed).toBe("The Eagles beat Dallas 39-38.");
    expect(res.body.waterCooler).toBe("- One-point win in Dallas.\n- Arizona is up next, on the road.");
  });

  it("no completed games: a short placeholder without asking Gemini", async () => {
    const { calls } = fakeUpstream({
      espn: { ...ESPN, "football/nfl/teams/21/schedule": { events: [event("9", { daysAgo: -3, done: false })] } },
    });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      whatYouMissed: "No recent games to recap yet.",
      hotTakes: null,
      waterCooler: "Check back after the next game.",
    });
    expect(res.headers["cache-control"]).toBe("s-maxage=600");
    expect(calls.gemini).toEqual([]);
  });
});

describe("malformed Gemini answers", () => {
  it.each([
    ["unreadable JSON", () => geminiAnswer("Sure! Here's your recap:")],
    ["no candidates", () => json({ candidates: [] })],
    ["only 'thought' parts", () => json({ candidates: [{ content: { parts: [{ text: "{}", thought: true }] } }] })],
    ["not JSON at all", () => new Response("<html>502 Bad Gateway</html>", { status: 200 })],
  ])("writer gives %s → 'Recap unavailable', never cached", async (_, answer) => {
    fakeUpstream({ espn: ESPN, gemini: [answer] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({ error: "Recap unavailable." });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("writer's JSON in the wrong shape: unusable parts are dropped, all-unusable is an error", async () => {
    const junk = {
      whatYouMissed: 42,
      hotTakes: [{ label: "VIBES", rating: "A", take: "x" }],
      waterCooler: "not a list",
    };
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(junk), geminiAnswer(PASS)] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(errors.join("\n")).toMatch(/Gemini recap was empty/);
  });

  it("partly usable: keeps what's valid and fills the rest with friendly defaults", async () => {
    const partial = {
      whatYouMissed: "WHAT YOU MISSED: The Eagles won by one.", // leaked title is stripped
      hotTakes: [
        { label: "overall", rating: "c+", take: "Still 4-7." },
        { label: "OFFENSE", rating: "Z", take: "bad grade, dropped" },
      ],
      waterCooler: [],
    };
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(partial), geminiAnswer(PASS)] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      whatYouMissed: "The Eagles won by one.",
      hotTakes: [{ label: "OVERALL", rating: "C+", take: "Still 4-7." }],
      waterCooler: "Check back after the next game.",
    });
  });

  it("fact checker returning junk keeps the writer's text", async () => {
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(RECAP), geminiAnswer("```json\nnope\n```")] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.body.whatYouMissed).toBe(RECAP.whatYouMissed);
    expect(errors.join("\n")).toMatch(/fact check skipped/);
  });
});

describe("Gemini failures", () => {
  it("fact checker down (500): the unchecked recap is still served", async () => {
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(RECAP), gErr(500, "Internal error")] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.body.whatYouMissed).toBe(RECAP.whatYouMissed);
  });

  it("primary rate limited (429): the fallback model writes it", async () => {
    const { calls } = fakeUpstream({
      espn: ESPN,
      gemini: (model, body) =>
        model === "gemini-3.5-flash-lite"
          ? gErr(429, "Quota exceeded")
          : geminiAnswer(body.generationConfig.responseSchema.properties.verdict ? PASS : RECAP, model),
    });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(calls.gemini.map(c => c.model)).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-2.5-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-2.5-flash-lite",
    ]);
  });

  it("both models rate limited → 502, no-store", async () => {
    fakeUpstream({ espn: ESPN, gemini: () => gErr(429, "Quota exceeded") });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("fallback turned off (GEMINI_FALLBACK_MODEL empty): only the primary is tried", async () => {
    vi.stubEnv("GEMINI_FALLBACK_MODEL", "");
    await reload();
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => gErr(429, "Quota exceeded") });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(502);
    expect(calls.gemini.map(c => c.model)).toEqual(["gemini-3.5-flash-lite"]);
  });

  it("network error reaching Google → 502", async () => {
    fakeUpstream({ espn: ESPN, gemini: () => Promise.reject(new TypeError("fetch failed")) });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({ error: "Recap unavailable." });
  });

  it("GEMINI_MODEL setting picks the model; Gemini 3 gets 'minimal' thinking, 2.5 gets temperature", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-2.5-flash-lite");
    await reload();
    const { calls } = fakeUpstream({
      espn: ESPN,
      gemini: [geminiAnswer(RECAP, "gemini-2.5-flash-lite"), geminiAnswer(PASS, "gemini-2.5-flash-lite")],
    });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
    expect(calls.gemini[0].model).toBe("gemini-2.5-flash-lite");
    expect(calls.gemini[0].body.generationConfig).toMatchObject({
      temperature: 0.7,
      thinkingConfig: { thinkingBudget: 0 },
    });

    vi.stubEnv("GEMINI_MODEL", undefined);
    await reload();
    const second = fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(RECAP), geminiAnswer(PASS)] });
    await call(api.meat, URL_OK);
    expect(second.calls.gemini[0].body.generationConfig).toMatchObject({
      thinkingConfig: { thinkingLevel: "minimal" },
    });
    expect(second.calls.gemini[0].body.generationConfig.temperature).toBeUndefined();
  });

  it("missing GEMINI_API_KEY → 500 before any ESPN or Gemini call", async () => {
    vi.stubEnv("GEMINI_API_KEY", undefined);
    const { calls } = fakeUpstream({ espn: ESPN });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(500);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(calls.espn).toEqual([]);
  });

  it("ESPN down: 502 and Gemini is never asked", async () => {
    const { calls } = fakeUpstream({ espn: { ...ESPN, "football/nfl/teams/21/schedule": () => json({}, 503) } });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(calls.gemini).toEqual([]);
  });
});

describe("invalid params", () => {
  it.each([
    "/api/get-meat?teamId=21&sport=NFL&nocache=1",
    "/api/get-meat?teamId=21",
    "/api/get-meat?teamId=1e3&sport=NFL",
    "/api/get-meat?teamId=21&sport=constructor",
  ])("%s → 400 with no ESPN or Gemini call", async url => {
    const { calls } = fakeUpstream({ espn: ESPN });
    const res = await call(api.meat, url);
    expect(res.statusCode).toBe(400);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(calls.espn).toEqual([]);
    expect(calls.gemini).toEqual([]);
  });

  it("an id that isn't a real team never reaches Gemini", async () => {
    const { calls } = fakeUpstream({ espn: ESPN });
    const res = await call(api.meat, "/api/get-meat?teamId=4242&sport=NFL");
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "Unknown team." });
    expect(calls.gemini).toEqual([]);
  });

  it("POST is refused", async () => {
    fakeUpstream({ espn: ESPN });
    expect((await call(api.meat, URL_OK, { method: "POST" })).statusCode).toBe(405);
  });
});

describe("rate limit", () => {
  it("per visitor: over the limit → 429 with Retry-After, before any ESPN or Gemini work; others unaffected", async () => {
    vi.stubEnv("RECAP_RATE_LIMIT", "2");
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP) });
    for (let i = 0; i < 2; i++) expect((await call(api.meat, URL_OK)).statusCode).not.toBe(429);
    calls.espn.length = 0;
    calls.gemini.length = 0;

    const blocked = await call(api.meat, URL_OK);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.body).toEqual({ error: "Too many requests. Try again in a few minutes." });
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect(Number(blocked.headers["retry-after"])).toBeLessThanOrEqual(600);
    expect(blocked.headers["cache-control"]).toBe("no-store");
    expect(calls.espn).toEqual([]);
    expect(calls.gemini).toEqual([]);

    // Junk requests count too (the limit is checked first), and another visitor is fine
    expect((await call(api.meat, "/api/get-meat?junk=1")).statusCode).toBe(429);
    expect((await call(api.meat, URL_OK, { ip: "9.9.9.9" })).statusCode).toBe(200);
  });

  it("the limit window resets after 10 minutes", async () => {
    vi.stubEnv("RECAP_RATE_LIMIT", "1");
    fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP) });
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    await call(api.meat, URL_OK);
    expect((await call(api.meat, URL_OK)).statusCode).toBe(429);
    clock.mockReturnValue(start + 601_000);
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
  });

  it("uses the shared Upstash count when it's set up", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake-redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-token");
    const { calls } = fakeUpstream({
      espn: ESPN,
      // Redis says this visitor has already made 31 requests, with 250 s left in the window
      redis: () => json([{ result: 31 }, { result: 0 }, { result: 250 }]),
    });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(429);
    expect(res.headers["retry-after"]).toBe("250");
    expect(calls.redis[0]).toEqual([
      ["INCR", "rl:meat:1.2.3.4"],
      ["EXPIRE", "rl:meat:1.2.3.4", "600", "NX"],
      ["TTL", "rl:meat:1.2.3.4"],
    ]);
  });

  it("Upstash down or answering garbage: falls back to the in-memory count instead of failing", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake-redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-token");
    vi.stubEnv("RECAP_RATE_LIMIT", "1");
    fakeUpstream({
      espn: ESPN,
      gemini: () => geminiAnswer(RECAP),
      redis: cmds => (cmds[0][1].startsWith("rl:") ? json({ nonsense: true }) : json({}, 500)),
    });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
    expect((await call(api.meat, URL_OK)).statusCode).toBe(429);
  });

  it("daily Gemini budget: once used up, recaps fail fast without touching ESPN", async () => {
    vi.stubEnv("GEMINI_DAILY_LIMIT", "1");
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP) });
    // First recap: the writer uses the only call; the fact check is skipped for budget
    const first = await call(api.meat, URL_OK);
    expect(first.statusCode).toBe(200);
    expect(calls.gemini).toHaveLength(1);
    expect(errors.join("\n")).toMatch(/fact check skipped: Gemini daily budget used up/);

    calls.espn.length = 0;
    const second = await call(api.meat, URL_OK);
    expect(second.statusCode).toBe(502);
    expect(second.body).toEqual({ error: "Recap unavailable." });
    expect(calls.espn).toEqual([]);
    expect(calls.gemini).toHaveLength(1);
  });
});

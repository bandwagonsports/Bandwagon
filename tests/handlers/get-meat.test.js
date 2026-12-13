// @vitest-environment node
// /api/get-meat end to end: fake ESPN + fake Gemini (+ fake Upstash for the shared rate limit).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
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
  fakeRedis,
} from "./fakes.js";

const URL_OK = "/api/get-meat?teamId=21&sport=NFL";
const ESPN = {
  "football/nfl/teams?limit=1000": NFL_TEAMS,
  "football/nfl/teams/21/schedule": EAGLES_SCHEDULE,
  "football/nfl/teams/21": { team: { displayName: "Philadelphia Eagles" } },
};
const gErr = (status, message) => json({ error: { code: status, message } }, status);
// The right answer for whichever job Gemini was given: the fact checker's schema has a "verdict"
const answerFor = body => (body.generationConfig.responseSchema.properties.verdict ? PASS : RECAP);

let api, errors;
beforeEach(async () => {
  baseEnv();
  errors = quietConsole();
  api = await loadApi();
});

const reload = async () => (api = await loadApi()); // after changing env vars the modules read at load time

describe("success", () => {
  it("writes the recap from ESPN facts, fact-checks it, and caches it until the next game is over (here: the 1 day cap)", async () => {
    const { calls } = fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(RECAP), geminiAnswer(PASS)] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    // The fixture's next game is 2 days away, so the cache runs to its 1 day maximum (it used to be a flat hour)
    expect(res.headers["cache-control"]).toBe("s-maxage=86400, stale-while-revalidate=600");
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

  it("missing GEMINI_API_KEY → the usual 'unavailable' answer (the setting is named only in the logs)", async () => {
    vi.stubEnv("GEMINI_API_KEY", undefined);
    const { calls } = fakeUpstream({ espn: ESPN });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({ error: "Recap unavailable." });
    expect(JSON.stringify(res.body)).not.toMatch(/GEMINI|key/i);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(calls.espn).toEqual([]);
    expect(console.error.mock.calls.flat().join(" ")).toMatch(/GEMINI_API_KEY is not set/);
  });

  it("ESPN down: 502 and Gemini is never asked", async () => {
    const { calls } = fakeUpstream({ espn: { ...ESPN, "football/nfl/teams/21/schedule": () => json({}, 503) } });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(calls.gemini).toEqual([]);
  });
});

describe("time limits (15 s per Gemini request, 45 s per recap)", () => {
  const aborted = () => new DOMException("This operation was aborted", "AbortError");
  // Never answers; gives up only when the request is cut off
  const hang = (model, body, init) =>
    new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(aborted())));
  // Answers with `make()` after `ms`, unless cut off first
  const after = (ms, make) => (model, body, init) =>
    new Promise((resolve, reject) => {
      const t = setTimeout(() => resolve(make(model, body)), ms);
      init.signal.addEventListener("abort", () => {
        clearTimeout(t);
        reject(aborted());
      });
    });
  // Starts answering at once, then never finishes sending the body
  const stall = (model, body, init) =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('{"candidates":'));
          init.signal.addEventListener("abort", () => c.error(aborted()));
        },
      }),
      { status: 200 },
    );

  /** Runs the handler on a fake clock, 100 ms at a time; returns the answer and how long it took. */
  async function timed(url = URL_OK) {
    const start = Date.now();
    let done = false;
    const p = call(api.meat, url).finally(() => (done = true));
    for (let t = 0; t < 120_000 && !done; t += 100) await vi.advanceTimersByTimeAsync(100);
    return { res: await p, ms: Date.now() - start };
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("a Gemini request that never answers is cut off after 15 s, then the fallback gets its 15 s", async () => {
    const { calls } = fakeUpstream({ espn: ESPN, gemini: hang });
    const { res, ms } = await timed();
    expect(res.statusCode).toBe(502);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(calls.gemini.map(c => c.model)).toEqual(["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"]);
    expect(calls.gemini.every(c => c.signal.aborted)).toBe(true);
    expect(ms).toBeGreaterThanOrEqual(30_000);
    expect(ms).toBeLessThan(31_000);
    expect(errors.join("\n")).toMatch(/fallback|timeout/);
  });

  it("an answer that starts but never finishes is cut off too, and the fallback writes the recap", async () => {
    const { calls } = fakeUpstream({
      espn: ESPN,
      gemini: (model, body, init) =>
        model === "gemini-3.5-flash-lite" ? stall(model, body, init) : geminiAnswer(answerFor(body), model),
    });
    const { res, ms } = await timed();
    expect(res.statusCode).toBe(200);
    expect(res.body.whatYouMissed).toBe(RECAP.whatYouMissed);
    expect(calls.gemini[0].signal.aborted).toBe(true);
    expect(ms).toBeGreaterThanOrEqual(15_000);
    expect(ms).toBeLessThan(45_000);
  });

  it("a fact checker that never answers: the unchecked recap is served", async () => {
    let n = 0;
    fakeUpstream({
      espn: ESPN,
      gemini: (model, body, init) => (n++ === 0 ? geminiAnswer(RECAP) : hang(model, body, init)),
    });
    const { res } = await timed();
    expect(res.statusCode).toBe(200);
    expect(res.body.whatYouMissed).toBe(RECAP.whatYouMissed);
    expect(errors.join("\n")).toMatch(/fact check skipped/);
  });

  it("slow 'overloaded' answers, retries and pauses all fit inside the 45 s deadline", async () => {
    // Each answer takes 14 s and says 503. Without the deadline: 4 requests + 2 pauses = 60 s for the writer alone.
    const { calls } = fakeUpstream({ espn: ESPN, gemini: after(14_000, () => gErr(503, "Overloaded")) });
    const { res, ms } = await timed();
    expect(res.statusCode).toBe(502);
    expect(ms).toBeLessThanOrEqual(45_000);
    // primary, its retry after a pause, then the fallback (no time left for its retry)
    expect(calls.gemini.map(c => c.model)).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-2.5-flash-lite",
    ]);
  });

  it("no Gemini call is started (or counted) without enough time left", async () => {
    // The writer finishes at 41 s (primary 503 at 14 s, pause, 503 again at 30 s, fallback answers at 41 s),
    // leaving 4 s: too little for the fact checker, which is skipped without a call
    const { calls } = fakeUpstream({
      espn: ESPN,
      gemini: (model, body, init) =>
        model === "gemini-3.5-flash-lite"
          ? after(14_000, () => gErr(503, "Overloaded"))(model, body, init)
          : after(11_000, () => geminiAnswer(RECAP, model))(model, body, init),
    });
    const { res, ms } = await timed();
    expect(res.statusCode).toBe(200);
    expect(res.body.whatYouMissed).toBe(RECAP.whatYouMissed);
    expect(ms).toBeGreaterThanOrEqual(41_000);
    expect(ms).toBeLessThanOrEqual(45_000);
    expect(calls.gemini).toHaveLength(3);
    expect(errors.join("\n")).toMatch(/fact check skipped: out of time/);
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
    expect(res.headers["cache-control"]).toBe("no-store");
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
      ["INCR", "local:rl:meat:1.2.3.4"],
      ["EXPIRE", "local:rl:meat:1.2.3.4", "600", "NX"],
      ["TTL", "local:rl:meat:1.2.3.4"],
    ]);
  });

  it("a shared counter with no expiry (TTL -1) is given one, so the visitor isn't blocked forever", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake-redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-token");
    const { calls } = fakeUpstream({
      espn: ESPN,
      // Over the limit, and Redis says the key never expires
      redis: cmds => json(cmds[0][0] === "INCR" ? [{ result: 31 }, { result: 0 }, { result: -1 }] : [{ result: 1 }]),
    });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(429);
    expect(res.headers["retry-after"]).toBe("600"); // a full window from now, not "forever"
    expect(calls.redis[1]).toEqual([["EXPIRE", "local:rl:meat:1.2.3.4", "600"]]);
  });

  it("a normal TTL is left alone (no extra Redis call)", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake-redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-token");
    const { calls } = fakeUpstream({ espn: ESPN, redis: () => json([{ result: 31 }, { result: 0 }, { result: 250 }]) });
    await call(api.meat, URL_OK);
    expect(calls.redis).toHaveLength(1);
  });

  it("Upstash down or answering garbage: falls back to the in-memory count instead of failing", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake-redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-token");
    vi.stubEnv("RECAP_RATE_LIMIT", "1");
    fakeUpstream({
      espn: ESPN,
      gemini: () => geminiAnswer(RECAP),
      redis: cmds => (cmds[0][1].startsWith("local:rl:") ? json({ nonsense: true }) : json({}, 500)),
    });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
    expect((await call(api.meat, URL_OK)).statusCode).toBe(429);
  });

  it("daily Gemini budget: once used up, recaps fail fast with 'resume tomorrow', without touching ESPN", async () => {
    vi.stubEnv("GEMINI_DAILY_LIMIT", "1");
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP) });
    // First recap: the writer uses the only call; the fact check is skipped for budget
    const first = await call(api.meat, URL_OK);
    expect(first.statusCode).toBe(200);
    expect(calls.gemini).toHaveLength(1);
    expect(errors.join("\n")).toMatch(/fact check skipped: Gemini daily budget used up/);

    calls.espn.length = 0;
    const second = await call(api.meat, URL_OK, { ip: "9.9.9.9" }); // anyone: the whole site's budget is gone
    expect(second.statusCode).toBe(429);
    expect(second.body).toEqual({ error: "Daily recap limit reached. Recaps resume tomorrow.", limit: "daily" });
    expect(second.headers["cache-control"]).toBe("no-store");
    expect(calls.espn).toEqual([]);
    expect(calls.gemini).toHaveLength(1);
  });
});

describe("per-visitor daily Gemini cap", () => {
  it("one visitor's recaps stop at the cap with 'resume tomorrow'; other visitors carry on", async () => {
    vi.stubEnv("GEMINI_VISITOR_DAILY_LIMIT", "4"); // two recaps
    const { calls } = fakeUpstream({ espn: ESPN, gemini: (model, body) => geminiAnswer(answerFor(body)) });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
    expect(calls.gemini).toHaveLength(4);
    calls.espn.length = 0;

    const blocked = await call(api.meat, URL_OK);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.body).toEqual({ error: "Daily recap limit reached. Recaps resume tomorrow.", limit: "daily" });
    expect(blocked.headers["cache-control"]).toBe("no-store");
    const retry = Number(blocked.headers["retry-after"]);
    expect(retry).toBeGreaterThanOrEqual(60);
    expect(retry).toBeLessThanOrEqual(86400);
    expect(calls.espn).toEqual([]); // stopped before any ESPN work
    expect(calls.gemini).toHaveLength(4);

    expect((await call(api.meat, URL_OK, { ip: "9.9.9.9" })).statusCode).toBe(200);
  });

  it("an IPv6 visitor can't get round it by changing address within their /64", async () => {
    vi.stubEnv("GEMINI_VISITOR_DAILY_LIMIT", "2");
    const { calls } = fakeUpstream({ espn: ESPN, gemini: (model, body) => geminiAnswer(answerFor(body)) });
    expect((await call(api.meat, URL_OK, { ip: "2001:db8:1:2::1" })).statusCode).toBe(200);
    expect((await call(api.meat, URL_OK, { ip: "2001:db8:1:2::2" })).statusCode).toBe(429);
    expect((await call(api.meat, URL_OK, { ip: "2001:db8:1:2:abcd::9" })).statusCode).toBe(429);
    expect((await call(api.meat, URL_OK, { ip: "2001:db8:1:3::1" })).statusCode).toBe(200);
    expect(calls.gemini).toHaveLength(4);
  });

  it("hitting the cap halfway through a recap still serves the writer's text, unchecked", async () => {
    vi.stubEnv("GEMINI_VISITOR_DAILY_LIMIT", "1");
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP) });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(calls.gemini).toHaveLength(1);
    expect(errors.join("\n")).toMatch(/fact check skipped: Gemini daily limit for this visitor used up/);
  });

  it("cap reached during the writer → 429 'resume tomorrow', not cached", async () => {
    // The visitor passes the up-front check with 1 call left; the primary model is rate limited, so the
    // writer needs a second call (the fallback model), which is over the cap
    vi.stubEnv("GEMINI_VISITOR_DAILY_LIMIT", "1");
    const { calls } = fakeUpstream({
      espn: ESPN,
      gemini: model => (model === "gemini-3.5-flash-lite" ? gErr(429, "Quota exceeded") : geminiAnswer(RECAP, model)),
    });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(429);
    expect(res.body.limit).toBe("daily");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(calls.gemini.map(c => c.model)).toEqual(["gemini-3.5-flash-lite"]);
  });

  it("counts in the shared Upstash store under a per-day, per-visitor key", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake-redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-token");
    const { store, redis } = fakeRedis();
    fakeUpstream({ espn: ESPN, gemini: (model, body) => geminiAnswer(answerFor(body)), redis });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
    expect(store.get(`local:gemini:ip:${day}:1.2.3.4`)).toBe(2);
    expect(store.get(`gemini:${day}`)).toBe(2); // the site-wide count has no environment prefix (see item 4)

    // Another server already counted 20 calls for this visitor today: blocked here too
    store.set(`local:gemini:ip:${day}:5.5.5.5`, 20);
    expect((await call(api.meat, URL_OK, { ip: "5.5.5.5" })).statusCode).toBe(429);
  });

  it("previews and production keep separate counts in the one shared database", async () => {
    vi.stubEnv("KV_REST_API_URL", "https://fake-redis.example");
    vi.stubEnv("KV_REST_API_TOKEN", "fake-token");
    vi.stubEnv("GEMINI_VISITOR_DAILY_LIMIT", "2");
    const { store, redis } = fakeRedis();
    fakeUpstream({ espn: ESPN, gemini: (model, body) => geminiAnswer(answerFor(body)), redis });
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

    // A preview uses up this visitor's allowance...
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
    expect((await call(api.meat, URL_OK)).statusCode).toBe(429);
    // ...which leaves production's untouched
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);

    expect(store.get(`preview:gemini:ip:${day}:1.2.3.4`)).toBe(2);
    expect(store.get(`production:gemini:ip:${day}:1.2.3.4`)).toBe(2);
    // The site-wide count is the one thing shared: previews and production use the same Google key (item 4)
    expect(store.get(`gemini:${day}`)).toBe(4);
    expect(store.get(`preview:rl:meat:1.2.3.4`)).toBe(2);
    expect(store.get(`production:rl:meat:1.2.3.4`)).toBe(1);
    expect([...store.keys()].filter(k => !/^(preview|production):/.test(k))).toEqual([`gemini:${day}`]);
  });
});

describe("production needs the shared counter", () => {
  it("no Redis set up → the usual 'Recap unavailable', no ESPN or Gemini call, one loud log", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP) });
    for (const ip of ["1.2.3.4", "5.6.7.8"]) {
      const res = await call(api.meat, URL_OK, { ip });
      expect(res.statusCode).toBe(502);
      expect(res.body).toEqual({ error: "Recap unavailable." });
      expect(res.headers["cache-control"]).toBe("no-store");
    }
    expect(calls.espn).toEqual([]);
    expect(calls.gemini).toEqual([]);
    expect(errors.filter(e => /REDIS UNAVAILABLE IN PRODUCTION/.test(e))).toHaveLength(1);
  });

  it("Redis set up but failing → no Gemini call", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("KV_REST_API_URL", "https://fake-redis.example");
    vi.stubEnv("KV_REST_API_TOKEN", "fake-token");
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP), redis: () => json({}, 500) });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(calls.gemini).toEqual([]);
    expect(errors.join("\n")).toMatch(/REDIS UNAVAILABLE IN PRODUCTION \(status 500\)/);
  });

  it("Redis failing only once the recap has started → still no Gemini call", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("KV_REST_API_URL", "https://fake-redis.example");
    vi.stubEnv("KV_REST_API_TOKEN", "fake-token");
    const good = fakeRedis();
    // The rate limit and the up-front check work; counting the Gemini call fails
    const redis = cmds =>
      cmds[0][0] === "INCR" && cmds[0][1].startsWith("production:gemini:") ? json({}, 500) : good.redis(cmds);
    const { calls } = fakeUpstream({ espn: ESPN, gemini: () => geminiAnswer(RECAP), redis });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(502);
    expect(calls.gemini).toEqual([]);
  });

  it("Redis working (Vercel's KV_ names) → recaps work in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("KV_REST_API_URL", "https://fake-redis.example");
    vi.stubEnv("KV_REST_API_TOKEN", "fake-token");
    const { redis } = fakeRedis();
    fakeUpstream({ espn: ESPN, gemini: (model, body) => geminiAnswer(answerFor(body)), redis });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
  });

  it("previews without Redis keep working on in-memory counts", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    fakeUpstream({ espn: ESPN, gemini: (model, body) => geminiAnswer(answerFor(body)) });
    expect((await call(api.meat, URL_OK)).statusCode).toBe(200);
  });
});

describe("score check on the recap (no extra Gemini call)", () => {
  // EAGLES_SCHEDULE's latest result is a win; the writer gets the score written backwards, and the checker passes it
  it("drops a sentence whose score doesn't match the real result, even when the fact checker says PASS", async () => {
    const wrong = {
      ...RECAP,
      whatYouMissed: "The Eagles lost 38-39 to Dallas. They are happy.",
      waterCooler: ["Dallas lost 99-1 to them, wow.", "After that win they are 4-7."],
    };
    const { calls } = fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(wrong), geminiAnswer(PASS)] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.body.whatYouMissed).toBe("They are happy.");
    expect(res.body.waterCooler).toBe("- After that win they are 4-7."); // kept only because 4-7 is the team record
    expect(res.headers["cache-control"]).toBe("s-maxage=300, stale-while-revalidate=600"); // lines were dropped: short cache
    expect(calls.gemini).toHaveLength(2); // writer + checker only: the score check is plain code
  });

  it("drops a hot take with a wrong score", async () => {
    const takes = RECAP.hotTakes.map((t, i) => (i === 0 ? { ...t, take: "They lost 38-39 to Dallas." } : t));
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer({ ...RECAP, hotTakes: takes }), geminiAnswer(PASS)] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.body.hotTakes.map(t => t.label)).toEqual(["DEFENSE", "COACHING", "MOMENTUM", "OVERALL"]);
  });

  it("every water-cooler point dropped: the placeholder gets the short cache, not a day", async () => {
    const wrong = { ...RECAP, waterCooler: ["Dallas lost 99-1 to them, wow."] };
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(wrong), geminiAnswer(PASS)] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.body.waterCooler).toBe("Check back after the next game.");
    expect(res.headers["cache-control"]).toBe("s-maxage=300, stale-while-revalidate=600");
  });

  it("no recap text and everything else dropped: serves the plain latest-result sentence, not an error", async () => {
    const wrong = { whatYouMissed: "", hotTakes: [], waterCooler: ["Dallas lost 99-1 to them, wow."] };
    fakeUpstream({ espn: ESPN, gemini: [geminiAnswer(wrong), geminiAnswer(PASS)] });
    const res = await call(api.meat, URL_OK);
    expect(res.statusCode).toBe(200);
    expect(res.body.whatYouMissed).toBe("The Philadelphia Eagles won 39-38 at Dallas Cowboys.");
    expect(res.headers["cache-control"]).toBe("s-maxage=300, stale-while-revalidate=600");
  });
});

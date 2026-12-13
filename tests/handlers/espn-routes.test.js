// @vitest-environment node
// /api/scores, /api/teams, /api/roster and /api/check end to end, with a fake ESPN.
import { describe, it, expect, beforeEach } from "vitest";
import {
  fakeUpstream,
  json,
  teamList,
  NFL_TEAMS,
  EAGLES_SCHEDULE,
  event,
  call,
  loadApi,
  quietConsole,
  baseEnv,
} from "./fakes.js";

let api;
beforeEach(async () => {
  baseEnv();
  quietConsole();
  api = await loadApi();
});

const NFL = {
  "football/nfl/teams?limit=1000": NFL_TEAMS,
  "football/nfl/teams/21/schedule": EAGLES_SCHEDULE,
  "football/nfl/teams/21": {
    team: {
      displayName: "Philadelphia Eagles",
      record: { items: [{ summary: "4-7" }] },
      standingSummary: "3rd in NFC East",
    },
  },
};

describe("/api/scores", () => {
  it("returns record, last game, next game and the schedule, cached 5 minutes", async () => {
    fakeUpstream({ espn: NFL });
    const res = await call(api.scores, "/api/scores?teamId=21&sport=NFL");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("s-maxage=300, stale-while-revalidate=300");
    expect(res.body).toMatchObject({
      teamName: "Philadelphia Eagles",
      season: "2026 NFL",
      record: "4-7",
      standing: "3rd in NFC East",
      lastGame: { id: "2", result: "W", teamScore: 39, oppScore: 38, homeAway: "away", opponent: "Dallas Cowboys" },
      nextGame: { id: "3", completed: false, opponent: "Arizona Cardinals" },
    });
    expect(res.body.games.map(g => g.id)).toEqual(["1", "2", "3"]);
  });

  it("team info failing is optional: falls back to the schedule's record", async () => {
    fakeUpstream({ espn: { ...NFL, "football/nfl/teams/21": () => json({}, 500) } });
    const res = await call(api.scores, "/api/scores?teamId=21&sport=NFL");
    expect(res.statusCode).toBe(200);
    expect(res.body.record).toBe("4-7");
    expect(res.body.standing).toBeNull();
  });

  it("soccer: a failed upcoming-matches request is marked incomplete and cached only briefly", async () => {
    const MLS = {
      "soccer/usa.1/teams?limit=1000": teamList([{ id: "187", displayName: "LA Galaxy", shortDisplayName: "Galaxy" }]),
      "soccer/usa.1/teams/187/schedule": { events: [] },
    };
    fakeUpstream({ espn: MLS }); // no ?fixture=true answer: it 404s
    const bad = await call(api.scores, "/api/scores?teamId=187&sport=USA1");
    expect(bad.statusCode).toBe(200);
    expect(bad.body.scheduleIncomplete).toBe(true);
    expect(bad.headers["x-bandwagon-partial"]).toBe("1");
    expect(bad.headers["cache-control"]).toBe("s-maxage=60");

    fakeUpstream({ espn: { ...MLS, "soccer/usa.1/teams/187/schedule?fixture=true": {} } }); // no list of matches
    const empty = await call(api.scores, "/api/scores?teamId=187&sport=USA1");
    expect(empty.body.scheduleIncomplete).toBe(true);

    fakeUpstream({ espn: { ...MLS, "soccer/usa.1/teams/187/schedule?fixture=true": { events: [] } } });
    const good = await call(api.scores, "/api/scores?teamId=187&sport=USA1");
    expect(good.body.scheduleIncomplete).toBe(false);
    expect(good.headers["x-bandwagon-partial"]).toBeUndefined();
    expect(good.headers["cache-control"]).toBe("s-maxage=300, stale-while-revalidate=300");
  });

  describe("soccer: Champions League requests", () => {
    const UCL = "soccer/uefa.champions/teams/359";
    const LEAGUE = {
      "soccer/eng.1/teams?limit=1000": teamList([{ id: "359", displayName: "Arsenal", shortDisplayName: "Arsenal" }]),
      "soccer/eng.1/teams/359/schedule": { events: [] },
      "soccer/eng.1/teams/359/schedule?fixture=true": { events: [] },
    };
    const get = async extra => {
      fakeUpstream({ espn: { ...LEAGUE, ...extra } });
      return call(api.scores, "/api/scores?teamId=359&sport=ENG1");
    };

    it.each([
      ["a 500 on the finished games", { [`${UCL}/schedule`]: () => json({}, 500) }],
      ["a 503 on the upcoming games", { [`${UCL}/schedule?fixture=true`]: () => json({}, 503) }],
      ["a 429 (rate limited)", { [`${UCL}/schedule`]: () => json({}, 429) }],
      ["a 403 (blocked)", { [`${UCL}/schedule?fixture=true`]: () => json({}, 403) }],
      [
        "a timeout",
        {
          [`${UCL}/schedule`]: () => {
            throw new DOMException("The operation was aborted.", "AbortError");
          },
        },
      ],
      ["a 200 that isn't JSON", { [`${UCL}/schedule`]: () => new Response("<html>Oops</html>", { status: 200 }) }],
      [
        "a network error",
        {
          [`${UCL}/schedule`]: () => {
            throw new TypeError("fetch failed");
          },
        },
      ],
    ])("%s marks the schedule incomplete and cached only briefly", async (_, extra) => {
      const res = await get(extra);
      expect(res.statusCode).toBe(200);
      expect(res.body.scheduleIncomplete).toBe(true);
      expect(res.headers["x-bandwagon-partial"]).toBe("1");
      expect(res.headers["cache-control"]).toBe("s-maxage=60");
    });

    it.each([
      ["a 404 (club not in the competition)", { [`${UCL}/schedule`]: () => json({}, 404) }],
      ["an empty list", { [`${UCL}/schedule`]: { events: [] }, [`${UCL}/schedule?fixture=true`]: { events: [] } }],
    ])("%s does not", async (_, extra) => {
      const res = await get(extra);
      expect(res.body.scheduleIncomplete).toBe(false);
      expect(res.headers["x-bandwagon-partial"]).toBeUndefined();
    });
  });

  describe("malformed ESPN data", () => {
    it("skips broken events and keeps the good ones", async () => {
      const junk = [
        null,
        {},
        { id: "x1", competitions: [] },
        { id: "x2", competitions: [{ competitors: [{ team: { id: "999" } }] }] }, // Eagles not in it
        {
          ...event("x4", { daysAgo: 1 }),
          date: undefined,
          competitions: [{ ...event("x4").competitions[0], date: undefined }],
        }, // no date
        {
          ...event("x5", { daysAgo: 3 }),
          competitions: [
            {
              ...event("x5").competitions[0],
              competitors: [
                { team: { id: "21" }, score: "abc" },
                { team: { id: "6" }, score: { value: "NaN" } },
              ],
            },
          ],
        },
      ];
      fakeUpstream({
        espn: {
          ...NFL,
          "football/nfl/teams/21/schedule": { ...EAGLES_SCHEDULE, events: [...junk, ...EAGLES_SCHEDULE.events] },
        },
      });
      const res = await call(api.scores, "/api/scores?teamId=21&sport=NFL");
      expect(res.statusCode).toBe(200);
      // x5 has unreadable scores: kept as a game, but with no score or result rather than NaN
      expect(res.body.games.map(g => g.id)).toEqual(["1", "2", "x5", "3"]); // date order
      const x5 = res.body.games.find(g => g.id === "x5");
      expect(x5).toMatchObject({ teamScore: null, oppScore: null, result: null });
    });

    // Found by this suite (Dec 2026): one such event used to make the whole schedule (and the recap) a 502
    it("one event with unreadable competitors doesn't sink the whole schedule", async () => {
      const bad = [
        { id: "x3", competitions: [{ competitors: "nope" }] },
        { id: "x6", competitions: [{ competitors: [null, { team: { id: "21" } }] }] },
      ];
      fakeUpstream({
        espn: {
          ...NFL,
          "football/nfl/teams/21/schedule": { ...EAGLES_SCHEDULE, events: [...bad, ...EAGLES_SCHEDULE.events] },
        },
      });
      const res = await call(api.scores, "/api/scores?teamId=21&sport=NFL");
      expect(res.statusCode).toBe(200);
      expect(res.body.games.map(g => g.id)).toEqual(["1", "2", "3"]);
    });

    it("a schedule that isn't JSON is a 502, never cached", async () => {
      fakeUpstream({
        espn: { ...NFL, "football/nfl/teams/21/schedule": () => new Response("<html>Oops</html>", { status: 200 }) },
      });
      const res = await call(api.scores, "/api/scores?teamId=21&sport=NFL");
      expect(res.statusCode).toBe(502);
      expect(res.body).toEqual({ error: "Schedule unavailable." });
      expect(res.headers["cache-control"]).toBe("no-store");
    });

    it("events in the wrong shape is a 502, not a crash", async () => {
      fakeUpstream({ espn: { ...NFL, "football/nfl/teams/21/schedule": { events: "not a list" } } });
      const res = await call(api.scores, "/api/scores?teamId=21&sport=NFL");
      expect(res.statusCode).toBe(502);
      expect(res.headers["cache-control"]).toBe("no-store");
    });

    it("an unreadable team list means 'try again' (502), not 'unknown team' (400)", async () => {
      fakeUpstream({ espn: { ...NFL, "football/nfl/teams?limit=1000": { sports: null } } });
      const res = await call(api.scores, "/api/scores?teamId=21&sport=NFL");
      expect(res.statusCode).toBe(502);
      expect(res.body.error).toBe("Schedule unavailable.");
    });

    it("ESPN down (500) is a 502", async () => {
      fakeUpstream({ espn: { ...NFL, "football/nfl/teams/21/schedule": () => json({}, 500) } });
      expect((await call(api.scores, "/api/scores?teamId=21&sport=NFL")).statusCode).toBe(502);
    });
  });

  describe("invalid params", () => {
    it.each([
      ["/api/scores?teamId=21&sport=NFL&x=1", 'Unknown parameter "x".'],
      ["/api/scores?teamId=21", "Missing sport."],
      ["/api/scores?teamId=abc&sport=NFL", "Invalid teamId."],
      ["/api/scores?teamId=21&sport=nfl", "Invalid sport."],
      ["/api/scores?teamId=21&sport=SOCCER", "Invalid sport."],
      ["/api/scores?teamId=21&teamId=6&sport=NFL", 'Repeated parameter "teamId".'],
    ])("%s → 400 %s, with no ESPN call", async (url, error) => {
      const { calls } = fakeUpstream({ espn: NFL });
      const res = await call(api.scores, url);
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({ error });
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(calls.espn).toEqual([]);
    });

    it("a well-formed id that isn't on ESPN's list is 'Unknown team.'", async () => {
      const { calls } = fakeUpstream({ espn: NFL });
      const res = await call(api.scores, "/api/scores?teamId=9999&sport=NFL");
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({ error: "Unknown team." });
      expect(res.headers["cache-control"]).toBe("no-store"); // a team ESPN adds later mustn't stay "unknown"
      expect(calls.espn).toEqual(["football/nfl/teams?limit=1000"]); // no schedule fetched
    });

    it("roster: an unknown team is a 400 that keeps the roster shape and is never cached", async () => {
      fakeUpstream({ espn: NFL });
      const res = await call(api.roster, "/api/roster?teamId=9999&sport=NFL");
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({ error: "Unknown team.", roster: [] });
      expect(res.headers["cache-control"]).toBe("no-store");
    });

    it("POST → 405; swapped params → 308 to the canonical URL", async () => {
      fakeUpstream({ espn: NFL });
      const post = await call(api.scores, "/api/scores?teamId=21&sport=NFL", { method: "POST" });
      expect(post.statusCode).toBe(405);
      expect(post.headers.allow).toBe("GET, HEAD");
      const swapped = await call(api.scores, "/api/scores?sport=NFL&teamId=21");
      expect(swapped.statusCode).toBe(308);
      expect(swapped.headers.location).toBe("/api/scores?teamId=21&sport=NFL");
    });
  });
});

describe("/api/teams", () => {
  it("returns ESPN's teams in the app's shape, sorted, with safe colors", async () => {
    fakeUpstream({
      espn: {
        "football/nfl/teams?limit=1000": teamList([
          {
            id: "21",
            name: "Eagles",
            displayName: "Philadelphia Eagles",
            abbreviation: "PHI",
            location: "Philadelphia",
            color: "004C54",
          },
          {
            id: "6",
            name: "Cowboys",
            displayName: "Dallas Cowboys",
            abbreviation: "DAL",
            color: "red;background:url(x)",
          },
          { name: "No id, skipped" },
        ]),
      },
    });
    const res = await call(api.teams, "/api/teams?sport=NFL");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toMatch(/s-maxage=86400/);
    expect(res.body.failed).toEqual([]);
    expect(res.body.teams).toEqual([
      {
        sport: "NFL",
        id: "6",
        name: "Cowboys",
        full: "Dallas Cowboys",
        city: "",
        abbr: "DAL",
        color: "#3a4450",
        accent: "#ffffff",
      },
      {
        sport: "NFL",
        id: "21",
        name: "Eagles",
        full: "Philadelphia Eagles",
        city: "Philadelphia",
        abbr: "PHI",
        color: "#004c54",
        accent: "#ffffff",
      },
    ]);
  });

  it("SOCCER: some leagues failing still returns the rest, briefly cached and listing what failed", async () => {
    const espn = {};
    for (const code of ["eng.1", "esp.1", "ger.1", "ita.1", "fra.1", "usa.1", "mex.1", "eng.2", "eng.3", "eng.4"])
      espn[`soccer/${code}/teams?limit=1000`] = teamList([
        { id: String(code.length + code.charCodeAt(4)), displayName: `Club ${code}`, shortDisplayName: code },
      ]);
    espn["soccer/esp.1/teams?limit=1000"] = () => json({}, 503);
    espn["soccer/ita.1/teams?limit=1000"] = { sports: [] }; // empty list counts as a failure
    fakeUpstream({ espn });
    const res = await call(api.teams, "/api/teams?sport=SOCCER");
    expect(res.statusCode).toBe(200);
    expect(res.body.failed).toEqual(["ESP1", "ITA1"]);
    expect(res.body.teams).toHaveLength(8);
    expect(res.headers["cache-control"]).toBe("s-maxage=300");
  });

  it("every league failing is a 502 with an empty list", async () => {
    fakeUpstream({ espn: { "football/nfl/teams?limit=1000": () => new Response("garbage") } });
    const res = await call(api.teams, "/api/teams?sport=NFL");
    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({ error: "Team list unavailable.", teams: [], failed: ["NFL"] });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("bad params keep the { teams: [] } shape", async () => {
    const { calls } = fakeUpstream();
    for (const url of ["/api/teams", "/api/teams?sport=soccer", "/api/teams?sport=__proto__"]) {
      const res = await call(api.teams, url);
      expect(res.statusCode).toBe(400);
      expect(res.body.teams).toEqual([]);
    }
    expect(calls.espn).toEqual([]);
  });
});

describe("/api/roster", () => {
  const roster = {
    athletes: [
      {
        position: "offense",
        items: [
          { id: "1", fullName: "Backup QB", jersey: "2", position: { abbreviation: "QB", displayName: "Quarterback" } },
          {
            id: "2",
            fullName: "Starting QB",
            jersey: "1",
            position: { abbreviation: "QB", displayName: "Quarterback" },
          },
          { id: "3", fullName: "Odd Job", position: { abbreviation: "LS", displayName: "Long Snapper" } },
          { id: "4" }, // no name: skipped
        ],
      },
      null,
    ],
  };
  const depth = { depthchart: [{ name: "Offense", positions: { qb: { athletes: [{ id: "2" }, { id: "1" }] } } }] };

  it("groups players by position in depth order", async () => {
    fakeUpstream({
      espn: { ...NFL, "football/nfl/teams/21/roster": roster, "football/nfl/teams/21/depthcharts": depth },
    });
    const res = await call(api.roster, "/api/roster?teamId=21&sport=NFL");
    expect(res.statusCode).toBe(200);
    expect(res.body.roster.map(g => g.pos)).toEqual(["Quarterback", "Other Positions"]);
    expect(res.body.roster[0].players.map(p => p.name)).toEqual(["Starting QB", "Backup QB"]);
    expect(res.body.roster[1].players[0]).toMatchObject({ name: "Odd Job", position: "Long Snapper" });
  });

  it("a broken depth chart just keeps ESPN's order", async () => {
    fakeUpstream({
      espn: {
        ...NFL,
        "football/nfl/teams/21/roster": roster,
        "football/nfl/teams/21/depthcharts": () => new Response("{"),
      },
    });
    const res = await call(api.roster, "/api/roster?teamId=21&sport=NFL");
    expect(res.statusCode).toBe(200);
    expect(res.body.roster[0].players.map(p => p.name)).toEqual(["Backup QB", "Starting QB"]);
  });

  it("no athletes at all: an empty roster, cached only briefly", async () => {
    fakeUpstream({ espn: { ...NFL, "football/nfl/teams/21/roster": { athletes: null } } });
    const res = await call(api.roster, "/api/roster?teamId=21&sport=NFL");
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ roster: [] });
    expect(res.headers["cache-control"]).toBe("s-maxage=300");
  });

  it("ESPN failing: 502 with an empty roster", async () => {
    fakeUpstream({ espn: NFL });
    const res = await call(api.roster, "/api/roster?teamId=21&sport=NFL");
    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({ error: "Roster unavailable.", roster: [] });
  });
});

describe("/api/check", () => {
  it("reports leagues ESPN couldn't load, and caches a bad result only briefly", async () => {
    fakeUpstream({ espn: { "football/nfl/teams?limit=1000": NFL_TEAMS } }); // everything else 404s
    const res = await call(api.check, "/api/check");
    expect(res.statusCode).toBe(200);
    expect(res.body.checked).toBe(15);
    expect(res.body.badCount).toBe(15); // NFL answered, but with 2 teams instead of 32
    expect(res.body.bad.find(b => b.sport === "NFL")).toMatchObject({ teams: 2, ok: false });
    expect(res.headers["cache-control"]).toBe("s-maxage=60");
  });

  it("a league that fails says only 'Team list unavailable.' (the details go to the logs)", async () => {
    fakeUpstream({ espn: { "football/nfl/teams?limit=1000": NFL_TEAMS } });
    const res = await call(api.check, "/api/check");
    const failed = res.body.bad.filter(b => b.teams === 0);
    expect(failed.length).toBeGreaterThan(0);
    for (const b of failed) expect(b.error).toBe("Team list unavailable.");
    expect(JSON.stringify(res.body)).not.toMatch(/espn|status|404|https?:/i);
    expect(console.error.mock.calls.flat().join(" ")).toMatch(/\[check\]/);
  });
});

describe("per-visitor rate limits on the ESPN routes", () => {
  const ROUTES = [
    ["scores", "/api/scores?teamId=21&sport=NFL", 120, {}],
    ["roster", "/api/roster?teamId=21&sport=NFL", 60, { roster: [] }],
    ["teams", "/api/teams?sport=NFL", 60, { teams: [] }],
  ];

  it.each(ROUTES)(
    "%s: over its limit per 10 minutes → 429 with Retry-After, before any ESPN work",
    async (name, url, limit, shape) => {
      const { calls } = fakeUpstream({ espn: NFL });
      for (let i = 0; i < limit; i++) expect((await call(api[name], url + "&junk=1")).statusCode).toBe(400);
      calls.espn.length = 0;

      const blocked = await call(api[name], url);
      expect(blocked.statusCode).toBe(429);
      expect(blocked.body).toEqual({ error: "Too many requests. Try again in a few minutes.", ...shape });
      expect(blocked.headers["cache-control"]).toBe("no-store");
      const retry = Number(blocked.headers["retry-after"]);
      expect(retry).toBeGreaterThan(0);
      expect(retry).toBeLessThanOrEqual(600);
      expect(calls.espn).toEqual([]);

      // Another visitor is fine, and so is this visitor on the other routes
      expect((await call(api[name], url + "&junk=1", { ip: "9.9.9.9" })).statusCode).toBe(400);
      for (const [other, otherUrl] of ROUTES)
        if (other !== name) expect((await call(api[other], otherUrl + "&junk=1")).statusCode).toBe(400);
    },
  );

  it("addresses in one IPv6 /64 share the limit", async () => {
    fakeUpstream({ espn: NFL });
    for (let i = 0; i < 60; i++)
      await call(api.teams, "/api/teams?junk=1", { ip: `2001:db8:1:2::${(i + 1).toString(16)}` });
    expect((await call(api.teams, "/api/teams?sport=NFL", { ip: "2001:db8:1:2::ffff" })).statusCode).toBe(429);
    expect((await call(api.teams, "/api/teams?sport=NFL", { ip: "2001:db8:1:3::1" })).statusCode).toBe(200);
  });
});

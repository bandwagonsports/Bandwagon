// Tests for api/_espn.js — run with: npm run test:api
// Uses sample data shaped like ESPN's schedule responses (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEvent, recordFromGames, validTeam, mergeSchedules, toTeam } from "../api/_espn.js";

const TEAM = "21"; // Philadelphia Eagles

// Builds an ESPN-shaped event. `me` and `opp` are partial competitor objects.
function event({
  id = "1",
  date = "2026-11-29T18:00Z",
  completed = true,
  state = "post",
  statusName = "STATUS_FINAL",
  seasonType,
  me = {},
  opp = {},
} = {}) {
  return {
    id,
    date,
    seasonType,
    competitions: [
      {
        status: { type: { completed, state, name: statusName } },
        competitors: [
          { team: { id: TEAM, displayName: "Philadelphia Eagles", abbreviation: "PHI" }, homeAway: "away", ...me },
          { team: { id: "6", displayName: "Dallas Cowboys", abbreviation: "DAL" }, homeAway: "home", ...opp },
        ],
      },
    ],
  };
}

test("final game: win with scores as strings", () => {
  const g = parseEvent(event({ me: { score: "39" }, opp: { score: "38" } }), TEAM);
  assert.equal(g.result, "W");
  assert.equal(g.teamScore, 39);
  assert.equal(g.oppScore, 38);
  assert.equal(g.completed, true);
  assert.equal(g.homeAway, "away");
  assert.equal(g.opponent, "Dallas Cowboys");
  assert.equal(g.oppAbbr, "DAL");
  assert.equal(g.canceled, false);
});

test("final game: loss with scores as ESPN score objects", () => {
  const g = parseEvent(
    event({ me: { score: { value: 11, displayValue: "11" } }, opp: { score: { value: 19, displayValue: "19" } } }),
    TEAM,
  );
  assert.equal(g.result, "L");
  assert.equal(g.teamScore, 11);
  assert.equal(g.oppScore, 19);
});

test("upcoming game: no scores, no result", () => {
  const g = parseEvent(
    event({ completed: false, state: "pre", statusName: "STATUS_SCHEDULED", me: { score: "0" }, opp: { score: "0" } }),
    TEAM,
  );
  assert.equal(g.completed, false);
  assert.equal(g.result, null);
  assert.equal(g.teamScore, null);
  assert.equal(g.oppScore, null);
});

test("preseason and spring training games are marked, regular and postseason games are not", () => {
  const mark = seasonType => parseEvent(event({ seasonType, me: { score: "1" }, opp: { score: "0" } }), TEAM).preseason;
  assert.equal(mark({ type: 1, name: "Preseason", abbreviation: "pre" }), true);
  assert.equal(mark({ type: 1, name: "Spring Training", abbreviation: "pre" }), true);
  assert.equal(mark({ name: "Preseason" }), true); // even if only the name is sent
  assert.equal(mark({ type: 2, name: "Regular Season", abbreviation: "reg" }), false);
  assert.equal(mark({ type: 3, name: "Postseason", abbreviation: "post" }), false);
  assert.equal(mark({ type: 14308, name: "2026-27 English Premier League" }), false); // soccer: the season itself
  assert.equal(mark({ type: 1, name: "Group Stage" }), false); // a small type number alone proves nothing
  assert.equal(mark(undefined), false);
});

test("tied game (soccer draw) gives T", () => {
  const g = parseEvent(event({ me: { score: "1" }, opp: { score: "1" } }), TEAM);
  assert.equal(g.result, "T");
});

test("level score decided on penalties uses ESPN's winner flag", () => {
  const g = parseEvent(event({ me: { score: "1", winner: true }, opp: { score: "1", winner: false } }), TEAM);
  assert.equal(g.result, "W");
});

test("postponed game is marked canceled", () => {
  const g = parseEvent(event({ completed: false, state: "pre", statusName: "STATUS_POSTPONED" }), TEAM);
  assert.equal(g.canceled, true);
  assert.equal(g.result, null);
});

test("completed game with missing scores falls back to winner flag, else no result", () => {
  const withFlag = parseEvent(event({ me: { winner: false }, opp: { winner: true } }), TEAM);
  assert.equal(withFlag.result, "L");
  assert.equal(withFlag.teamScore, null);
  const noInfo = parseEvent(event({}), TEAM);
  assert.equal(noInfo.result, null);
});

test("event without this team, or without competitions, is skipped", () => {
  assert.equal(parseEvent(event(), "999"), null);
  assert.equal(parseEvent({ id: "x", date: "2026-01-01" }, TEAM), null);
  assert.equal(parseEvent(null, TEAM), null);
});

test("tournament round is kept; regular season and missing stage give null", () => {
  assert.equal(parseEvent(event({ seasonType: { name: "Round of 16" } }), TEAM).stage, "Round of 16");
  assert.equal(parseEvent(event({ seasonType: { name: "Wild Card" } }), TEAM).stage, "Wild Card");
  assert.equal(parseEvent(event({ seasonType: { name: "Regular Season" } }), TEAM).stage, null);
  assert.equal(parseEvent(event(), TEAM).stage, null);
});

test("recordFromGames: soccer is wins-draws-losses, others wins-losses", () => {
  const games = [
    { completed: true, result: "W" },
    { completed: true, result: "W" },
    { completed: true, result: "L" },
    { completed: true, result: "L" },
    { completed: true, result: "L" },
    { completed: false, result: null },
  ];
  assert.equal(recordFromGames(games, { soccer: true }), "2-0-3"); // the US at the 2026 World Cup
  assert.equal(recordFromGames(games), "2-3");
  assert.equal(recordFromGames([...games, { completed: true, result: "T" }]), "2-3-1");
  assert.equal(recordFromGames([]), null);
  assert.equal(recordFromGames([{ completed: false }]), null);
});

test("soccer league games aren't treated as rounds; cup rounds are", () => {
  const season = "2026-27 English Premier League";
  assert.equal(parseEvent(event({ seasonType: { name: season } }), TEAM, { seasonName: season }).stage, null);
  assert.equal(
    parseEvent(event({ seasonType: { name: "League Phase" } }), TEAM, { seasonName: "2026-27 UEFA Champions League" })
      .stage,
    "League Phase",
  );
});

test("mergeSchedules: combines league + Champions League, drops repeats, sorts by date, labels cup games", () => {
  const league = {
    season: { displayName: "EPL" },
    events: [
      event({ id: "a", date: "2026-11-29T15:00Z", seasonType: { name: "EPL" } }),
      event({ id: "b", date: "2026-12-06T15:00Z", seasonType: { name: "EPL" } }),
    ],
  };
  const fixtures = {
    season: { displayName: "EPL" },
    events: [event({ id: "b", date: "2026-12-06T15:00Z", seasonType: { name: "EPL" } })],
  };
  const ucl = {
    season: { displayName: "UCL" },
    events: [event({ id: "c", date: "2026-12-02T20:00Z", seasonType: { name: "League Phase" } })],
  };
  const games = mergeSchedules(TEAM, [
    { data: league },
    { data: fixtures },
    { data: ucl, competition: "Champions League" },
    { data: null },
  ]);
  assert.deepEqual(
    games.map(g => g.id),
    ["a", "c", "b"],
  );
  assert.equal(games[0].stage, null);
  assert.equal(games[1].competition, "Champions League");
  assert.equal(games[1].stage, "Champions League, League Phase");
});

test("toTeam: nickname for US teams, short name for soccer, colors get a #", () => {
  const eagles = toTeam("NFL", {
    id: 21,
    name: "Eagles",
    shortDisplayName: "Eagles",
    displayName: "Philadelphia Eagles",
    location: "Philadelphia",
    abbreviation: "PHI",
    color: "06424D",
    alternateColor: "000000",
  });
  assert.deepEqual(eagles, {
    sport: "NFL",
    id: "21",
    name: "Eagles",
    full: "Philadelphia Eagles",
    city: "Philadelphia",
    abbr: "PHI",
    color: "#06424d",
    accent: "#000000",
  });
  const mu = toTeam("ENG1", {
    id: "360",
    name: "Manchester United",
    shortDisplayName: "Man United",
    displayName: "Manchester United",
    abbreviation: "MAN",
    color: "bad",
  });
  assert.equal(mu.name, "Man United");
  assert.equal(mu.city, "Premier League");
  assert.equal(mu.color, "#3a4450"); // invalid color → neutral fallback
  assert.equal(
    toTeam("FIFA", { id: "660", shortDisplayName: "USA", displayName: "United States" }).city,
    "National team",
  );
});

test("validTeam checks ESPN's team list (fake fetch, no network)", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async url => {
    calls++;
    assert.match(String(url), /football\/nfl\/teams\?limit=1000$/);
    return {
      ok: true,
      json: async () => ({
        sports: [
          { leagues: [{ teams: [{ team: { id: "21", name: "Eagles", displayName: "Philadelphia Eagles" } }] }] },
        ],
      }),
    };
  };
  try {
    assert.equal(await validTeam("NFL", "21"), true);
    assert.equal(await validTeam("NFL", 21), true);
    assert.equal(await validTeam("NFL", "9999"), false);
    assert.equal(calls, 1); // the list is fetched once and remembered
    assert.equal(await validTeam("CRICKET", "21"), false);
    assert.equal(await validTeam("NFL", "21; drop"), false);
    assert.equal(await validTeam(undefined, undefined), false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

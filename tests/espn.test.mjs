// Tests for api/_espn.js — run with: npm run test:api
// Uses sample data shaped like ESPN's schedule responses (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEvent, recordFromGames, validTeam } from "../api/_espn.js";

const TEAM = "21"; // Philadelphia Eagles

// Builds an ESPN-shaped event. `me` and `opp` are partial competitor objects.
function event({ id = "1", date = "2026-11-29T18:00Z", completed = true, state = "post", statusName = "STATUS_FINAL", seasonType, me = {}, opp = {} } = {}) {
  return {
    id,
    date,
    seasonType,
    competitions: [{
      status: { type: { completed, state, name: statusName } },
      competitors: [
        { team: { id: TEAM, displayName: "Philadelphia Eagles", abbreviation: "PHI" }, homeAway: "away", ...me },
        { team: { id: "6", displayName: "Dallas Cowboys", abbreviation: "DAL" }, homeAway: "home", ...opp },
      ],
    }],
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
  const g = parseEvent(event({ me: { score: { value: 11, displayValue: "11" } }, opp: { score: { value: 19, displayValue: "19" } } }), TEAM);
  assert.equal(g.result, "L");
  assert.equal(g.teamScore, 11);
  assert.equal(g.oppScore, 19);
});

test("upcoming game: no scores, no result", () => {
  const g = parseEvent(event({ completed: false, state: "pre", statusName: "STATUS_SCHEDULED", me: { score: "0" }, opp: { score: "0" } }), TEAM);
  assert.equal(g.completed, false);
  assert.equal(g.result, null);
  assert.equal(g.teamScore, null);
  assert.equal(g.oppScore, null);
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
    { completed: true, result: "W" }, { completed: true, result: "W" },
    { completed: true, result: "L" }, { completed: true, result: "L" }, { completed: true, result: "L" },
    { completed: false, result: null },
  ];
  assert.equal(recordFromGames(games, { soccer: true }), "2-0-3"); // the US at the 2026 World Cup
  assert.equal(recordFromGames(games), "2-3");
  assert.equal(recordFromGames([...games, { completed: true, result: "T" }]), "2-3-1");
  assert.equal(recordFromGames([]), null);
  assert.equal(recordFromGames([{ completed: false }]), null);
});

test("validTeam only accepts known sport + team ID pairs", () => {
  assert.equal(validTeam("NFL", "21"), true);
  assert.equal(validTeam("NFL", 21), true);
  assert.equal(validTeam("NFL", "9999"), false);
  assert.equal(validTeam("CRICKET", "21"), false);
  assert.equal(validTeam(undefined, undefined), false);
});

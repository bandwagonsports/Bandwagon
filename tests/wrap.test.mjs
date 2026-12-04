// Tests for src/wrap.js (Weekly Wrap) — run with: npm run test:api
import { test } from "node:test";
import assert from "node:assert/strict";
import { weeklyWrap, summaryLine, wrapShare } from "../src/wrap.js";

const NOW = new Date(2026, 11, 4, 18, 0); // Fri Dec 4, 6 PM local
const day = (offset, h = 13) => new Date(2026, 11, 4 + offset, h).toISOString();
const done = (offset, result, us, them, extra = {}) => ({
  id: `${offset}${us}`,
  date: day(offset),
  completed: true,
  result,
  teamScore: us,
  oppScore: them,
  homeAway: "home",
  oppAbbr: "OPP",
  opponent: "Opponent",
  ...extra,
});
const soon = (offset, extra = {}) => ({
  id: `n${offset}`,
  date: day(offset),
  completed: false,
  homeAway: "away",
  opponent: "Next Opp",
  oppAbbr: "NXT",
  ...extra,
});

const eagles = { key: "NFL:21", sp: "NFL", t: { name: "Eagles" } };
const arsenal = { key: "ENG1:359", sp: "ENG1", t: { name: "Arsenal" } };
const galaxy = { key: "USA1:187", sp: "USA1", t: { name: "Galaxy" } };

const scores = {
  "NFL:21": {
    data: { games: [done(-10, "L", 10, 20), done(-8, "W", 39, 38), done(-3, "W", 30, 10), soon(2), soon(9)] },
  },
  "ENG1:359": { data: { games: [done(-6, "T", 1, 1), done(0, "L", 0, 2), soon(1)] } },
  "USA1:187": { data: { games: [] } },
};

test("counts only the last 7 days, with soccer draws as D", () => {
  const w = weeklyWrap([eagles, arsenal, galaxy], scores, NOW);
  assert.equal(w.range, "Nov 28 – Dec 4");
  assert.deepEqual(
    w.rows.map(r => r.results.map(e => e.letter)),
    [["W"], ["D", "L"], []],
  );
  assert.deepEqual(w.totals, { games: 3, W: 1, L: 1, D: 1, T: 0 });
  assert.equal(w.summary, "1 win, 1 loss, 1 draw");
  assert.equal(w.played, 2);
});

test("best win is the biggest margin this week; coming up counts the next 7 days", () => {
  const w = weeklyWrap([eagles, arsenal, galaxy], scores, NOW);
  assert.equal(w.best.x.key, "NFL:21");
  assert.equal(w.best.line, "W 30–10 vs OPP"); // the 39–38 win was 8 days ago
  assert.equal(w.upcoming, 2); // day +9 is too far out
  assert.equal(w.next.x.key, "ENG1:359"); // tomorrow, before the Eagles' game
});

test("quiet week and loading states", () => {
  const w = weeklyWrap([galaxy], scores, NOW);
  assert.equal(w.totals.games, 0);
  assert.equal(w.summary, "");
  assert.equal(w.best, null);
  assert.equal(weeklyWrap([eagles], {}, NOW).loading, true);
});

test("summary wording", () => {
  assert.equal(summaryLine({ W: 2, L: 0, D: 0, T: 1 }), "2 wins, 1 tie");
  assert.equal(summaryLine({ W: 0, L: 3, D: 2, T: 0 }), "3 losses, 2 draws");
});

test("share text lists each team's results, no AI text, plain wording", () => {
  const { title, text } = wrapShare(weeklyWrap([eagles, arsenal, galaxy], scores, NOW));
  assert.equal(title, "My week in sports");
  assert.equal(
    text,
    "My week in sports (Nov 28 – Dec 4)\n1 win, 1 loss, 1 draw\nEagles: W 30–10 vs OPP\nArsenal: D 1–1 vs OPP, L 0–2 vs OPP\nGalaxy: no games\n\nCaught up on Bandwagon",
  );
});

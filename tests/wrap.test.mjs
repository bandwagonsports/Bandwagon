// Tests for src/wrap.js (Weekly Wrap) — run with: npm run test:api
import { test } from "node:test";
import assert from "node:assert/strict";
import { weeklyWrap, wrapWindow, wrapHeadline, summaryLine, wrapShare } from "../src/wrap.js";

// December 2026: Tue 1 ... Mon 7 is one week
const at = (d, h = 13) => new Date(2026, 11, d, h);
const NOW = at(4, 18); // Fri Dec 4, 6 PM local

const done = (d, result, us, them, extra = {}) => ({
  id: `d${d}-${us}-${them}`,
  date: at(d).toISOString(),
  completed: true,
  result,
  teamScore: us,
  oppScore: them,
  homeAway: "home",
  oppAbbr: "OPP",
  opponent: "Opponent",
  ...extra,
});
const soon = (d, extra = {}) => ({
  id: `n${d}`,
  date: at(d).toISOString(),
  completed: false,
  homeAway: "away",
  opponent: "Next Opp",
  oppAbbr: "NXT",
  ...extra,
});

const eagles = { key: "NFL:21", sp: "NFL", t: { name: "Eagles" } };
const arsenal = { key: "ENG1:359", sp: "ENG1", t: { name: "Arsenal" } };
const galaxy = { key: "USA1:187", sp: "USA1", t: { name: "Galaxy" } };
const has = (...games) => ({ data: { games } });

const scores = {
  "NFL:21": has(done(-1, "W", 39, 38), done(3, "W", 30, 10), soon(7), soon(10), soon(20)),
  "ENG1:359": has(done(1, "T", 1, 1), done(2, "L", 0, 2), soon(9)),
  "USA1:187": has(),
};

test("the week runs Tuesday through Monday, whatever day it is", () => {
  for (const d of [1, 3, 6, 7]) {
    const w = wrapWindow(at(d, 23));
    assert.deepEqual([w.start, w.last, w.end], [at(1, 0), at(7, 0), at(8, 0)]);
  }
  assert.deepEqual(wrapWindow(at(8, 0)).start, at(8, 0)); // Tuesday starts the next one
  assert.deepEqual(wrapWindow(at(0, 12)).start, at(-6, 0)); // Mon Nov 30 belongs to the week before
});

test("counts only this week's games, with soccer draws as D", () => {
  const w = weeklyWrap([eagles, arsenal, galaxy], scores, NOW);
  assert.equal(w.range, "Dec 1 – Dec 7");
  assert.deepEqual(
    w.rows.map(r => r.results.map(e => e.letter)),
    [["W"], ["D", "L"], []], // Sun Nov 29's win belongs to last week
  );
  assert.deepEqual(w.totals, { games: 3, W: 1, L: 1, D: 1, T: 0 });
  assert.equal(w.summary, "1 win, 1 loss, 1 draw");
  assert.equal(w.played, 2);
  assert.equal(w.best.line, "W 30–10 vs OPP");
});

test("games still to play: in progress with the count, not a verdict", () => {
  const w = weeklyWrap([eagles, arsenal, galaxy], scores, NOW);
  assert.equal(w.status, "progress");
  assert.equal(w.remaining, 1); // Monday night
  assert.equal(wrapHeadline(w, true), "1 win, 1 loss, 1 draw so far. 1 game left.");
});

test("coming up is only after this Monday, within 7 days", () => {
  const w = weeklyWrap([eagles, arsenal, galaxy], scores, NOW);
  assert.equal(w.upcoming, 2); // Dec 9 and 10; Dec 7 is still this week, Dec 20 too far
  assert.equal(w.next.x.key, "ENG1:359");
});

test("before the first game it is 'week starting', not quiet", () => {
  const w = weeklyWrap([eagles], { "NFL:21": has(done(-1, "W", 20, 3), soon(3), soon(7)) }, at(1, 9));
  assert.equal(w.status, "starting");
  assert.equal(wrapHeadline(w, false), "Week starting. 2 games to play.");
});

test("final as soon as nothing is left, even before Monday", () => {
  const w = weeklyWrap([eagles], { "NFL:21": has(done(6, "W", 20, 3), soon(13)) }, at(6, 20));
  assert.equal(w.status, "final");
  assert.equal(wrapHeadline(w, false), "1 win");
});

test("Monday night still belongs to the week; a live game counts as left", () => {
  const s = { "NFL:21": has(soon(7, { date: at(7, 20).toISOString(), live: true })) };
  const w = weeklyWrap([eagles], s, at(7, 21));
  assert.equal(w.status, "progress");
  assert.equal(wrapHeadline(w, false), "Week underway. 1 game left.");
});

test("a start time that has passed means underway, even if the saved copy doesn't say live", () => {
  assert.equal(weeklyWrap([eagles], { "NFL:21": has(soon(3)) }, NOW).status, "progress");
});

test("a finished game with no result: no verdict, and not 'no games'", () => {
  const s = { "NFL:21": has(done(3, null, null, null)) };
  const w = weeklyWrap([eagles], s, NOW);
  assert.equal(w.status, "unknown");
  assert.equal(w.rows[0].missing, true);
  assert.match(wrapShare(w).text, /Eagles: awaiting result/);
});

test("share: a live game is 'playing now', an unfinished earlier one 'awaiting result'", () => {
  const s = { "NFL:21": has(soon(4, { live: true })), "ENG1:359": has(soon(2)), "USA1:187": has(soon(2), soon(6)) };
  const { text } = wrapShare(weeklyWrap([eagles, arsenal, galaxy], s, NOW));
  assert.match(text, /Eagles: playing now\nArsenal: awaiting result\nGalaxy: yet to play/);
});

test("share: a team with results says what else is missing", () => {
  const s = {
    "NFL:21": { data: { games: [done(3, "W", 2, 1)], scheduleIncomplete: true } },
    "ENG1:359": has(done(2, "L", 0, 1), done(3, null, null, null)),
    "USA1:187": has(done(1, "W", 3, 0), soon(2)),
  };
  const { text } = wrapShare(weeklyWrap([eagles, arsenal, galaxy], s, NOW));
  assert.match(text, /Eagles: W 2–1 vs OPP \(schedule unavailable\)\n/);
  assert.match(text, /Arsenal: L 0–1 vs OPP \(awaiting result\)\n/);
  assert.match(text, /Galaxy: W 3–0 vs OPP \(awaiting result\)\n/);
});

test("'next' puts a game with no set time on its own day", () => {
  // By raw date the untimed game (midnight Eastern) comes first, but it is shown at noon on Dec 10
  const tbd = soon(10, { id: "tbd", date: "2026-12-10T05:00:00.000Z", timeTbd: true });
  const late = soon(9, { id: "late", date: "2026-12-10T05:30:00.000Z" });
  const w = weeklyWrap([eagles], { "NFL:21": has(tbd, late) }, NOW);
  assert.equal(w.next.g.id, "late");
});

test("quiet only when nothing is scheduled; a bye is quiet for that team alone", () => {
  const bye = { "NFL:21": has(done(-1, "W", 20, 3), soon(13)) };
  const alone = weeklyWrap([eagles], bye, at(2));
  assert.equal(alone.status, "quiet");
  assert.equal(wrapHeadline(alone, false), "Quiet week. No games scheduled.");
  const both = weeklyWrap([eagles, arsenal], { ...bye, "ENG1:359": has(soon(5)) }, at(2));
  assert.equal(both.status, "starting");
});

test("canceled (including postponed) games don't count as scheduled", () => {
  const w = weeklyWrap([eagles], { "NFL:21": has(soon(5, { canceled: true })) }, NOW);
  assert.equal(w.status, "quiet");
});

test("a game with no set time stays on its US Eastern date", () => {
  // ESPN stamps these midnight Eastern, which is still Monday evening in Los Angeles. A Tuesday Dec 8 game
  // must not slip into the week ending Monday Dec 7.
  const zone = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    const tbd = soon(8, { date: "2026-12-08T05:00:00.000Z", timeTbd: true });
    assert.equal(new Date(tbd.date).getDate(), 7); // the zone took effect
    assert.equal(weeklyWrap([eagles], { "NFL:21": has(tbd) }, at(4)).status, "quiet");
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test("a schedule that didn't load, or loaded in part, is never quiet or final", () => {
  assert.equal(weeklyWrap([eagles], { "NFL:21": { error: true } }, NOW).status, "unknown");
  const part = weeklyWrap([galaxy], { "USA1:187": { data: { games: [], scheduleIncomplete: true } } }, NOW);
  assert.equal(part.status, "unknown");
  assert.equal(wrapHeadline(part, false), "This week isn't clear yet.");
  const mixed = weeklyWrap([eagles, galaxy], { "NFL:21": has(done(3, "W", 2, 1)), "USA1:187": { error: true } }, NOW);
  assert.equal(mixed.status, "unknown");
  assert.equal(wrapHeadline(mixed, true), "1 win so far.");
});

test("waits for every team before saying anything", () => {
  assert.equal(weeklyWrap([eagles], {}, NOW).status, "loading");
  assert.equal(weeklyWrap([eagles, galaxy], { "NFL:21": has(done(3, "W", 2, 1)) }, NOW).status, "loading");
});

test("summary wording", () => {
  assert.equal(summaryLine({ W: 2, L: 0, D: 0, T: 1 }), "2 wins, 1 tie");
  assert.equal(summaryLine({ W: 0, L: 3, D: 2, T: 0 }), "3 losses, 2 draws");
});

test("mid-week share text says 'so far' and doesn't claim a team has no games", () => {
  const s = { ...scores, "USA1:187": has(soon(6)) };
  const { title, text } = wrapShare(weeklyWrap([eagles, arsenal, galaxy], s, NOW));
  assert.equal(title, "My week in sports");
  assert.equal(
    text,
    "My week in sports so far (Dec 1 – Dec 7)\n1 win, 1 loss, 1 draw\nEagles: W 30–10 vs OPP\nArsenal: D 1–1 vs OPP, L 0–2 vs OPP\nGalaxy: yet to play\n\nCaught up on Bandwagon",
  );
});

test("final share text drops 'so far'", () => {
  const { text } = wrapShare(weeklyWrap([arsenal, galaxy], scores, NOW));
  assert.equal(
    text,
    "My week in sports (Dec 1 – Dec 7)\n1 loss, 1 draw\nArsenal: D 1–1 vs OPP, L 0–2 vs OPP\nGalaxy: no games\n\nCaught up on Bandwagon",
  );
});

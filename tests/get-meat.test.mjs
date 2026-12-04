// Tests for the pure helpers in api/get-meat.js — run with: npm run test:api
// No network and no API key: Gemini is never called here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFacts, parseModelJson, cleanText, cleanPoints, cleanTakes, applyFixes } from "../api/get-meat.js";

const NOW = new Date("2026-12-04T17:00:00Z");

const eagles = {
  teamName: "Philadelphia Eagles",
  season: "2026 NFL",
  record: "4-7",
  recordLabel: "This season",
  games: [
    {
      date: "2026-11-15T18:00Z",
      completed: true,
      result: "L",
      teamScore: 11,
      oppScore: 19,
      homeAway: "home",
      opponent: "New York Giants",
    },
    {
      date: "2026-11-22T18:00Z",
      completed: true,
      result: "W",
      teamScore: 19,
      oppScore: 16,
      homeAway: "home",
      opponent: "Pittsburgh Steelers",
    },
    {
      date: "2026-11-29T18:00Z",
      completed: true,
      result: "W",
      teamScore: 39,
      oppScore: 38,
      homeAway: "away",
      opponent: "Dallas Cowboys",
    },
    { date: "2026-12-06T21:00Z", completed: false, canceled: false, homeAway: "away", opponent: "Arizona Cardinals" },
  ],
};

// ── Fact sheet ───────────────────────────────────────────────────────────────
test("buildFacts lists today, team, record, last 3 results, days since and next game", () => {
  const { text, hasGames } = buildFacts(eagles, NOW);
  assert.equal(hasGames, true);
  assert.match(text, /^Today: Dec 4, 2026$/m);
  assert.match(text, /^Team: Philadelphia Eagles$/m);
  assert.match(text, /^This season: 4-7 \(4 wins, 7 losses\)$/m);
  assert.match(text, /^Nov 29, 2026: W 39-38 at Dallas Cowboys$/m);
  assert.match(text, /^Nov 15, 2026: L 11-19 vs New York Giants$/m);
  assert.match(text, /^Most recent game was 5 days ago\.$/m);
  assert.match(text, /^Next game: at Arizona Cardinals on Dec 6, 2026$/m);
});

test("buildFacts: World Cup record label and an old finished tournament", () => {
  const usa = {
    teamName: "United States",
    season: "2026 FIFA World Cup",
    record: "2-0-3",
    recordLabel: "World Cup results",
    games: [
      {
        date: "2026-07-02T20:00Z",
        completed: true,
        result: "W",
        teamScore: 2,
        oppScore: 0,
        homeAway: "home",
        opponent: "Bosnia-Herzegovina",
      },
      {
        date: "2026-07-07T20:00Z",
        completed: true,
        result: "L",
        teamScore: 1,
        oppScore: 4,
        homeAway: "home",
        opponent: "Belgium",
      },
    ],
  };
  const { text } = buildFacts(usa, NOW);
  assert.match(text, /^Season: 2026 FIFA World Cup$/m);
  assert.match(text, /^World Cup results: 2-0-3$/m); // not marked as a tournament here, so no W-D-L spelling
  assert.match(
    buildFacts({ ...usa, tournament: true, record: "3-0-2" }, NOW).text,
    /^World Cup results: 3-0-2 \(3 wins, 0 draws, 2 losses\)$/m,
  );
  assert.match(buildFacts({ teamName: "B", record: "13-10-3", games: [] }, NOW).text, /^Season record: 13-10-3$/m); // NHL: left alone
  assert.match(buildFacts({ teamName: "C", record: "1-1", games: [] }, NOW).text, /\(1 win, 1 loss\)/);
  // Soccer league: W-D-L spelled out, plus the table position
  const arsenal = buildFacts(
    {
      teamName: "Arsenal",
      soccer: true,
      record: "9-3-1",
      recordLabel: "Premier League record",
      standing: "1st in English Premier League",
      games: [],
    },
    NOW,
  ).text;
  assert.match(arsenal, /^Premier League record: 9-3-1 \(9 wins, 3 draws, 1 loss\)$/m);
  assert.match(arsenal, /^Standing: 1st in English Premier League$/m);
  assert.match(text, /^Most recent game was 150 days ago\.$/m);
  assert.match(text, /^Next game: none scheduled$/m);
});

test("buildFacts: tournaments list every match with its round, so elimination stage is knowable", () => {
  const rounds = ["Group Stage", "Group Stage", "Group Stage", "Round of 32", "Round of 16"];
  const usa = {
    teamName: "United States",
    tournament: true,
    record: "3-0-2",
    recordLabel: "World Cup results",
    games: rounds.map((stage, i) => ({
      date: `2026-0${i < 3 ? 6 : 7}-${10 + i}T20:00Z`,
      stage,
      completed: true,
      result: i === 2 || i === 4 ? "L" : "W",
      teamScore: 2,
      oppScore: 1,
      homeAway: "home",
      opponent: `Opp ${i}`,
    })),
  };
  const { text } = buildFacts(usa, NOW);
  assert.equal((text.match(/\(Group Stage\)/g) || []).length, 3); // all 5 matches, not just the last 3
  assert.match(text, /^Jul 13, 2026 \(Round of 32\): W 2-1 vs Opp 3$/m);
  assert.match(text, /^Jul 14, 2026 \(Round of 16\): L 2-1 vs Opp 4$/m);
});

test("buildFacts: draws are written as D/T and only the last 3 results are kept", () => {
  const d = {
    teamName: "X",
    games: [1, 2, 3, 4].map(i => ({
      date: `2026-11-0${i}T12:00Z`,
      completed: true,
      result: i === 4 ? "T" : "W",
      teamScore: 1,
      oppScore: 1,
      homeAway: "home",
      opponent: `Opp ${i}`,
    })),
  };
  const { text } = buildFacts(d, NOW);
  assert.doesNotMatch(text, /Opp 1/);
  assert.match(text, /D\/T 1-1 vs Opp 4/);
  assert.doesNotMatch(text, /Season record/); // no record given → no record line
});

test("buildFacts: no completed games means hasGames is false", () => {
  const { hasGames, text } = buildFacts({ teamName: "X", games: [{ date: "2027-01-01", completed: false }] }, NOW);
  assert.equal(hasGames, false);
  assert.doesNotMatch(text, /days ago/);
});

// ── Gemini response parsing ─────────────────────────────────────────────────
const geminiReply = (...parts) => ({ candidates: [{ content: { parts } }] });

test("parseModelJson reads the JSON answer", () => {
  assert.deepEqual(parseModelJson(geminiReply({ text: '{"verdict":"PASS","fixes":[]}' })), {
    verdict: "PASS",
    fixes: [],
  });
});

test("parseModelJson skips thought parts and joins split text", () => {
  const data = geminiReply({ text: "thinking...", thought: true }, { text: '{"a":' }, { text: "1}" });
  assert.deepEqual(parseModelJson(data), { a: 1 });
});

test("parseModelJson tolerates ```json code fences", () => {
  assert.deepEqual(parseModelJson(geminiReply({ text: '```json\n{"a":2}\n```' })), { a: 2 });
});

test("parseModelJson throws clear errors for empty or unreadable answers", () => {
  assert.throws(() => parseModelJson(geminiReply()), /empty text/);
  assert.throws(() => parseModelJson({}), /empty text/);
  assert.throws(() => parseModelJson(geminiReply({ text: "Sure! Here's your recap" })), /unreadable JSON/);
});

// ── Cleanup helpers ──────────────────────────────────────────────────────────
test("cleanText strips leaked section titles", () => {
  assert.equal(cleanText("WHAT YOU MISSED: The Eagles won."), "The Eagles won.");
  assert.equal(cleanText("**Water Cooler**: Big win."), "Big win.");
  assert.equal(cleanText(42), "");
});

test("cleanText strips field labels the fact checker copies back", () => {
  assert.equal(cleanText("DEFENSE (grade C+): They're giving up points."), "They're giving up points.");
  assert.equal(cleanText("OVERALL: Still 4-7."), "Still 4-7.");
  assert.equal(cleanText("WATER_COOLER_2: Arizona is next."), "Arizona is next.");
  assert.equal(cleanText("WHAT_YOU_MISSED: The Eagles won."), "The Eagles won.");
  assert.equal(cleanText("Defense wins championships, they say."), "Defense wins championships, they say."); // normal sentence untouched
});

test("cleanPoints removes bullets, blanks and repeats", () => {
  assert.deepEqual(cleanPoints(["- Beat Dallas!", "* beat dallas!", "", "• Arizona next."]), [
    "Beat Dallas!",
    "Arizona next.",
  ]);
  assert.deepEqual(cleanPoints(null), []);
});

test("cleanTakes keeps valid grades once each, in a fixed order", () => {
  const takes = cleanTakes([
    { label: "overall", rating: "c+", take: "Still 4-7." },
    { label: "OFFENSE", rating: "B+", take: "39 points." },
    { label: "OFFENSE", rating: "A", take: "duplicate" },
    { label: "VIBES", rating: "A", take: "not a real label" },
    { label: "DEFENSE", rating: "Z", take: "bad grade" },
  ]);
  assert.deepEqual(
    takes.map(t => `${t.label} ${t.rating}`),
    ["OFFENSE B+", "OVERALL C+"],
  );
});

// ── Fact-check fixes ─────────────────────────────────────────────────────────
const recap = {
  missed: "The Eagles stunned Dallas with a late comeback.",
  points: ["Beat Dallas by one.", "Arizona is next."],
  hotTakes: [{ label: "COACHING", rating: "B", take: "Clutch calls in the final minutes." }],
};

test("applyFixes: PASS keeps everything exactly", () => {
  assert.deepEqual(applyFixes({ verdict: "PASS", fixes: [] }, recap), recap);
  assert.deepEqual(applyFixes(null, recap), recap);
});

test("applyFixes: FIX replaces only flagged lines and keeps grades", () => {
  const out = applyFixes(
    {
      verdict: "FIX",
      fixes: [
        { field: "WHAT_YOU_MISSED", problem: "comeback", corrected: "The Eagles edged Dallas 39-38." },
        {
          field: "COACHING",
          problem: "final minutes",
          corrected: "COACHING (grade B): Two straight wins for the staff.",
        },
        { field: "WATER_COOLER_3", problem: "no such line", corrected: "ghost" },
        { field: "WATER_COOLER_1", problem: "blank", corrected: "   " },
      ],
    },
    recap,
  );
  assert.equal(out.missed, "The Eagles edged Dallas 39-38.");
  assert.equal(out.hotTakes[0].take, "Two straight wins for the staff.");
  assert.equal(out.hotTakes[0].rating, "B");
  assert.deepEqual(out.points, recap.points);
});

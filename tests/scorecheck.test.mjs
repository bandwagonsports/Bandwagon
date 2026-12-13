// The code check that keeps wrong scores out of recaps (api/_scorecheck.js) and the part of api/get-meat.js that uses it.
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { sentenceScoresOk, recapScoresOk, dropBadScoreSentences } from "../api/_scorecheck.js";
import { checkScores } from "../api/get-meat.js";

// The live Eagles case: a 39-38 win over Dallas and a 38-39 loss at Arizona (team score always first)
const GAMES = [
  {
    completed: true,
    result: "W",
    teamScore: 39,
    oppScore: 38,
    homeAway: "home",
    opponent: "Dallas Cowboys",
    oppAbbr: "DAL",
  },
  {
    completed: true,
    result: "L",
    teamScore: 38,
    oppScore: 39,
    homeAway: "away",
    opponent: "Arizona Cardinals",
    oppAbbr: "ARI",
  },
];
const KNOWN = ["4-8"];
// The recap as it appeared on the live site, plus the record sentence
const LIVE =
  "The Eagles had a wild 39-38 win against the Dallas Cowboys recently, but then dropped a tight 39-38 heartbreaker to the Arizona Cardinals. They sit at 4-8 season overall.";

test("the live Eagles recap: the backwards loss goes, the win and the record stay", () => {
  assert.equal(recapScoresOk(LIVE, GAMES, KNOWN), false);
  assert.equal(
    dropBadScoreSentences(LIVE, GAMES, KNOWN),
    "The Eagles had a wild 39-38 win against the Dallas Cowboys recently. They sit at 4-8 season overall.",
  );
});

test("a loss in its own sentence is dropped, and the record sentence is kept", () => {
  const text =
    "They won 39-38 against Dallas. They dropped a tight 39-38 heartbreaker to Arizona. They are 4-8 season overall.";
  assert.equal(
    dropBadScoreSentences(text, GAMES, KNOWN),
    "They won 39-38 against Dallas. They are 4-8 season overall.",
  );
});

test("the same loss written team-first passes", () => {
  assert.equal(sentenceScoresOk("They lost 38-39 at Arizona.", GAMES, KNOWN), true);
  assert.equal(sentenceScoresOk("Arizona won it 39-38.", GAMES, KNOWN), false); // winner-first is not accepted
});

test("a record or other value from the facts is never a game score, even next to a result word", () => {
  assert.equal(sentenceScoresOk("After that loss they are 4-8.", GAMES, KNOWN), true);
  assert.equal(sentenceScoresOk("They are 4-8 this season.", GAMES, []), true); // no opponent, no result word
  assert.equal(sentenceScoresOk("They are 3-1-2 after the loss.", GAMES, []), true); // 3-number records are not pairs
});

test("right numbers but wrong opponent, or wrong result word, fail", () => {
  assert.equal(sentenceScoresOk("They beat Arizona 39-38.", GAMES, KNOWN), false);
  assert.equal(sentenceScoresOk("They lost 39-38 to Dallas.", GAMES, KNOWN), false);
  assert.equal(sentenceScoresOk("They beat Dallas 39-38.", GAMES, KNOWN), true);
  assert.equal(sentenceScoresOk("They won 50-3 against Dallas.", GAMES, KNOWN), false);
});

test("no finished games to compare with: nothing is judged", () => {
  assert.equal(sentenceScoresOk("They lost 39-38 to Arizona.", [], KNOWN), true);
});

test("checkScores: drops bad lines, and says the latest result itself if nothing is left", () => {
  const d = { teamName: "Philadelphia Eagles", record: "4-8", games: GAMES };
  // "After that loss they are 4-8." has a result word, so it only passes because 4-8 is the team's record
  const out = checkScores(d, {
    missed: LIVE,
    points: ["Lost 39-38 at Arizona, ouch.", "After that loss they are 4-8."],
  });
  assert.equal(
    out.missed,
    "The Eagles had a wild 39-38 win against the Dallas Cowboys recently. They sit at 4-8 season overall.",
  );
  assert.deepEqual(out.points, ["After that loss they are 4-8."]);
  assert.equal(out.dropped, true);
  const all = checkScores(d, { missed: "They dropped a tight 39-38 heartbreaker to Arizona.", points: [] });
  assert.equal(all.missed, "The Philadelphia Eagles lost 38-39 at Arizona Cardinals.");
});

test("the file has no regex lookbehind: Safari before 16.4 throws on one when the module loads", () => {
  const src = readFileSync(new URL("../api/_scorecheck.js", import.meta.url), "utf8");
  assert.equal(/\(\?<[=!]/.test(src), false);
});

// Opponents with names that are also ordinary words or short abbreviations
const game = (opponent, oppAbbr, teamScore, oppScore, result = "W") => ({
  completed: true,
  result,
  teamScore,
  oppScore,
  homeAway: "home",
  opponent,
  oppAbbr,
});
const WORDY = [
  ...GAMES,
  game("Minnesota Wild", "MIN", 2, 1),
  game("New Orleans Saints", "NO", 10, 3),
  game("Tennessee Titans", "TEN", 20, 17),
  game("Carolina Panthers", "CAR", 24, 21),
  game("Miami Heat", "MIA", 100, 99),
];

test("ordinary words are not opponents: wild, no, ten, car, heat", () => {
  assert.equal(sentenceScoresOk("They had a wild 39-38 win over the Cowboys.", WORDY, KNOWN), true);
  assert.equal(sentenceScoresOk("They won 39-38, and no one saw it coming.", WORDY, KNOWN), true);
  assert.equal(sentenceScoresOk("They won 39-38 with ten seconds of chaos.", WORDY, KNOWN), true);
  assert.equal(sentenceScoresOk("They won 39-38 and the car ride home was loud.", WORDY, KNOWN), true);
  assert.equal(sentenceScoresOk("They won 39-38 and the heat was on.", WORDY, KNOWN), true);
  // No result word here, so only a name can tie the score to a game: lowercase words must not
  assert.equal(sentenceScoresOk("It was a wild 27-24 night.", WORDY, KNOWN), true);
  assert.equal(sentenceScoresOk("There was no 27-24 rematch.", WORDY, KNOWN), true);
  assert.equal(sentenceScoresOk("With ten minutes gone it was 27-24.", WORDY, KNOWN), true);
  assert.equal(sentenceScoresOk("They sat in the car after the 27-24 game.", WORDY, KNOWN), true);
  assert.equal(sentenceScoresOk("In the heat of it, 27-24.", WORDY, KNOWN), true);
  // The same words, capitalized or uppercase, are opponents
  assert.equal(sentenceScoresOk("Wild fans saw a 50-3 score.", WORDY, KNOWN), false);
  assert.equal(sentenceScoresOk("NO fans saw a 50-3 score.", WORDY, KNOWN), false);
  assert.equal(sentenceScoresOk("Heat fans saw a 50-3 score.", WORDY, KNOWN), false);
});

test("a nickname needs a capital letter and an abbreviation must be uppercase and a whole token", () => {
  assert.equal(sentenceScoresOk("A 39-38 win over DAL.", WORDY, KNOWN), true);
  assert.equal(sentenceScoresOk("A 50-3 win over DAL.", WORDY, KNOWN), false);
  assert.equal(sentenceScoresOk("A 50-3 win over the Cowboys.", WORDY, KNOWN), false);
  assert.equal(sentenceScoresOk("They won 50-3 and the car ride was quiet.", WORDY, KNOWN), false); // still a win word
  assert.equal(sentenceScoresOk("They won 39-38 over DALLAS.", WORDY, KNOWN), true); // not an abbreviation, but a result word
});

test("other dashes count: the minus sign (U+2212) and the non-breaking hyphen (U+2011)", () => {
  assert.equal(sentenceScoresOk("They lost 39\u221238 to Arizona.", GAMES, KNOWN), false);
  assert.equal(sentenceScoresOk("They lost 39\u201138 to Arizona.", GAMES, KNOWN), false);
  assert.equal(sentenceScoresOk("They lost 38\u221239 to Arizona.", GAMES, KNOWN), true);
  assert.equal(sentenceScoresOk("They lost 38\u201139 to Arizona.", GAMES, KNOWN), true);
  assert.equal(sentenceScoresOk("They are 3\u22111\u22112 after the loss.", GAMES, []), true);
});

test("a record the facts give is exempt, but only because of the record", () => {
  assert.equal(sentenceScoresOk("After that loss they are 4-8.", GAMES, ["4-8"]), true);
  assert.equal(sentenceScoresOk("After that loss they are 4-8.", GAMES, []), false); // no record to match: a bad score
});

// The fallback sentence says only what the data is sure of
const wrongRecap = opp => ({ missed: `They lost 99-1 to ${opp}.`, points: [], hotTakes: [] });
const fallback = (d, g, opp) => checkScores({ ...d, games: [g] }, wrongRecap(opp)).missed;

test("fallback sentence: a normal game uses the game's own result and no 'the' or 'at home'", () => {
  const d = { teamName: "Philadelphia Eagles" };
  assert.equal(fallback(d, GAMES[1], "Arizona"), "The Philadelphia Eagles lost 38-39 at Arizona Cardinals.");
  assert.equal(fallback(d, GAMES[0], "Dallas"), "The Philadelphia Eagles won 39-38 vs Dallas Cowboys.");
  const stage = { ...GAMES[1], stage: "Wild Card" }; // could be a neutral site
  assert.equal(fallback(d, stage, "Arizona"), "The Philadelphia Eagles finished 38-39 against Arizona Cardinals.");
});

test("fallback sentence: soccer draws, shootouts and tournaments say 'finished ... against'", () => {
  const draw = { ...game("Arsenal", "ARS", 1, 1, "T"), homeAway: "away" };
  assert.equal(
    fallback({ teamName: "Chelsea", soccer: true }, draw, "Arsenal"),
    "The Chelsea finished 1-1 against Arsenal.",
  );
  const shootout = { ...draw, result: "W" }; // level after extra time, won on penalties
  assert.equal(
    fallback({ teamName: "Chelsea", soccer: true }, shootout, "Arsenal"),
    "The Chelsea finished 1-1 against Arsenal.",
  );
  const cup = { ...game("Brazil", "BRA", 2, 1), homeAway: "away" };
  assert.equal(
    fallback({ teamName: "France", soccer: true, tournament: true }, cup, "Brazil"),
    "The France finished 2-1 against Brazil.",
  );
});

test("checkScores: hot takes are checked too, and 'dropped' says when anything went", () => {
  const d = { teamName: "Philadelphia Eagles", record: "4-8", games: GAMES };
  const takes = [
    { label: "OFFENSE", rating: "A", take: "They beat Dallas 39-38." },
    { label: "DEFENSE", rating: "D", take: "They lost 39-38 to Arizona." },
  ];
  const out = checkScores(d, { missed: "They beat Dallas 39-38.", points: [], hotTakes: takes });
  assert.deepEqual(out.hotTakes, [takes[0]]);
  assert.equal(out.dropped, true);
  const clean = checkScores(d, { missed: "They beat Dallas 39-38.", points: [], hotTakes: [takes[0]] });
  assert.equal(clean.dropped, false);
});

test("checkScores: no recap text and every point dropped gives the fallback sentence, not an empty recap", () => {
  const d = { teamName: "Philadelphia Eagles", record: "4-8", games: GAMES };
  const out = checkScores(d, { missed: "", points: ["Lost 39-38 at Arizona."], hotTakes: [] });
  assert.equal(out.missed, "The Philadelphia Eagles lost 38-39 at Arizona Cardinals.");
  assert.deepEqual(out.points, []);
  // Nothing was dropped: an empty recap stays empty (the handler treats it as an error)
  const none = checkScores(d, { missed: "", points: [], hotTakes: [] });
  assert.equal(none.missed, "");
  assert.equal(none.dropped, false);
});

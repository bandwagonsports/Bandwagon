// The code check that keeps wrong scores out of recaps (api/_scorecheck.js) and the part of api/get-meat.js that uses it.
import { test } from "node:test";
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
  const out = checkScores(d, { missed: LIVE, points: ["Lost 39-38 at Arizona, ouch.", "Still 4-8 overall."] });
  assert.equal(
    out.missed,
    "The Eagles had a wild 39-38 win against the Dallas Cowboys recently. They sit at 4-8 season overall.",
  );
  assert.deepEqual(out.points, ["Still 4-8 overall."]);
  const all = checkScores(d, { missed: "They dropped a tight 39-38 heartbreaker to Arizona.", points: [] });
  assert.equal(all.missed, "The Philadelphia Eagles lost 38-39 at the Arizona Cardinals.");
});

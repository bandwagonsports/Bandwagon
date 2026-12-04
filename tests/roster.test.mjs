// Tests for the player-card details in api/roster.js — run with: npm run test:api (no network)
import { test } from "node:test";
import assert from "node:assert/strict";
import { playerDetails } from "../api/roster.js";

test("NFL player: height, weight, college, years, birthplace, injury", () => {
  const d = playerDetails(
    {
      displayHeight: `6' 0"`,
      displayWeight: "233 lbs",
      college: { name: "Penn State" },
      experience: { years: 9 },
      birthPlace: { city: "Coplay", state: "PA", country: "USA" },
      injuries: [{ status: "Questionable" }],
    },
    "Running Back",
  );
  assert.deepEqual(d, {
    positionName: "Running Back",
    height: `6' 0"`,
    weight: "233 lbs",
    born: "Coplay, PA",
    college: "Penn State",
    experience: "9 years",
    injury: "Questionable",
  });
});

test("rookies, MLB bats/throws, NHL shooting hand", () => {
  assert.equal(playerDetails({ experience: { years: 0 } }).experience, "Rookie");
  assert.equal(playerDetails({ experience: { years: 1 } }).experience, "1 year");
  const mlb = playerDetails({
    bats: { displayValue: "Left" },
    throws: { displayValue: "Right" },
    birthPlace: { displayText: "New Waverly, TX" },
  });
  assert.equal(mlb.bats, "Left");
  assert.equal(mlb.throws, "Right");
  assert.equal(mlb.born, "New Waverly, TX");
  assert.equal(playerDetails({ hand: { displayValue: "Right" } }).shoots, "Right");
});

test("handedness only for the sport it belongs to", () => {
  const a = { hand: { displayValue: "Left" }, bats: { displayValue: "Right" }, throws: { displayValue: "Right" } };
  assert.deepEqual(playerDetails(a, "Quarterback", "NFL"), { positionName: "Quarterback" });
  assert.deepEqual(playerDetails(a, "Center", "NHL"), { positionName: "Center", shoots: "Left" });
  assert.deepEqual(playerDetails(a, "Pitcher", "MLB"), { positionName: "Pitcher", bats: "Right", throws: "Right" });
});

test("soccer player: nationality; empty birthplace and missing facts are left out", () => {
  const d = playerDetails({ citizenship: "Spain", birthPlace: {}, injuries: [] }, "Goalkeeper");
  assert.deepEqual(d, { positionName: "Goalkeeper", nationality: "Spain" });
  assert.deepEqual(playerDetails({}), {});
  assert.equal(playerDetails({ injuries: [{ status: "Active" }] }).injury, undefined);
});

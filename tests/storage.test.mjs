// Tests for src/storage.js — saved picks from the old app version carry over. Run with: npm run test:api
import { test } from "node:test";
import assert from "node:assert/strict";

// A tiny stand-in for the browser's localStorage
const store = new Map();
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

const { loadSaved, saveState, migrateV1, clearSaved } = await import("../src/storage.js");

test("Clear my data removes saved picks and offline score copies, but keeps the app's own files", async () => {
  store.set("bandwagon_v1", "{}");
  const caches = new Set(["bw-api-v1", "bw-pages-v1", "bw-static-v1", "someone-else"]);
  globalThis.caches = { keys: async () => [...caches], delete: async k => caches.delete(k) };
  await clearSaved();
  delete globalThis.caches;
  assert.equal(store.has("bandwagon_v1"), false);
  assert.deepEqual([...caches], ["bw-pages-v1", "bw-static-v1", "someone-else"]);
});
const { resultLetter } = await import("../src/utils.js");

test("version 1 picks become full team records; unknown IDs are dropped", () => {
  const { groups, picks } = migrateV1({ selSports: ["NFL", "FIFA", "CRICKET"], selTeams: { NFL: ["21", "999"], FIFA: ["660"] } });
  assert.deepEqual(groups, ["NFL", "FIFA"]);
  assert.equal(picks.length, 2);
  assert.deepEqual(picks[0], { sport: "NFL", id: "21", name: "Eagles", full: "Philadelphia Eagles", city: "Philadelphia", abbr: "EAG", color: "#004C54", accent: "#A5ACAF" });
  assert.equal(picks[1].city, "National team");
});

test("loadSaved reads old saves, and saving writes version 2", () => {
  store.set("bandwagon_v1", JSON.stringify({ selSports: ["NBA"], selTeams: { NBA: ["13"] }, streak: 3, lastCheckIn: null }));
  const s = loadSaved();
  assert.equal(s.screen, "app");
  assert.equal(s.picks[0].name, "Lakers");
  assert.equal(s.streak, 3);
  saveState(s);
  const raw = JSON.parse(store.get("bandwagon_v1"));
  assert.equal(raw.v, 2);
  assert.equal(loadSaved().picks[0].full, "Los Angeles Lakers");
});

test("version 2: bad entries and repeats are ignored; soccer leagues are kept", () => {
  store.set("bandwagon_v1", JSON.stringify({ v: 2, groups: ["SOCCER", "BOGUS"], picks: [
    { sport: "ENG1", id: "359", name: "Arsenal", abbr: "ARS", color: "#e20520", accent: "#003399" },
    { sport: "ENG1", id: "359", name: "Arsenal again" },
    { sport: "XYZ", id: "1", name: "Nope" },
    { sport: "NFL", id: "<script>", name: "Bad id" },
    { sport: "NFL", id: "21", name: "Eagles", color: "red" },
  ] }));
  const s = loadSaved();
  assert.deepEqual(s.groups, ["SOCCER"]);
  assert.deepEqual(s.picks.map(p => p.name), ["Arsenal", "Eagles"]);
  assert.equal(s.picks[1].color, "#3a4450"); // invalid color replaced
});

test("clearing everything leaves nothing saved", () => {
  saveState({ groups: [], picks: [], streak: 0, lastCheckIn: null });
  assert.equal(store.has("bandwagon_v1"), false);
});

test("resultLetter: soccer ties are draws", () => {
  assert.equal(resultLetter("T", "ENG1"), "D");
  assert.equal(resultLetter("T", "FIFA"), "D");
  assert.equal(resultLetter("T", "NFL"), "T");
  assert.equal(resultLetter("W", "ENG1"), "W");
});

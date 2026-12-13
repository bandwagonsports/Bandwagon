// Tests for src/storage.js — saved picks from the old app version carry over. Run with: npm run test:api
import { test } from "node:test";
import assert from "node:assert/strict";

// A tiny stand-in for the browser's localStorage
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};

const { loadSaved, saveState, migrateV1, clearSaved, DEFAULT_INSTALL } = await import("../src/storage.js");

test("Clear my data removes saved picks and offline score copies, but keeps the app's own files", async () => {
  store.set("bandwagon_v1", "{}");
  const caches = new Set(["bw-api-v1", "bw-api-v3", "bw-pages-v1", "bw-static-v1", "someone-else"]);
  globalThis.caches = { keys: async () => [...caches], delete: async k => caches.delete(k) };
  await clearSaved();
  delete globalThis.caches;
  assert.equal(store.has("bandwagon_v1"), false);
  assert.deepEqual([...caches], ["bw-pages-v1", "bw-static-v1", "someone-else"]);
});
const { resultLetter } = await import("../src/utils.js");

test("version 1 picks become full team records; unknown IDs are dropped", () => {
  const { groups, picks } = migrateV1({
    selSports: ["NFL", "FIFA", "CRICKET"],
    selTeams: { NFL: ["21", "999"], FIFA: ["660"] },
  });
  assert.deepEqual(groups, ["NFL", "FIFA"]);
  assert.equal(picks.length, 2);
  assert.deepEqual(picks[0], {
    sport: "NFL",
    id: "21",
    name: "Eagles",
    full: "Philadelphia Eagles",
    city: "Philadelphia",
    abbr: "EAG",
    color: "#004C54",
    accent: "#A5ACAF",
  });
  assert.equal(picks[1].city, "National team");
});

test("loadSaved reads old saves, and saving writes version 2", () => {
  store.set(
    "bandwagon_v1",
    JSON.stringify({ selSports: ["NBA"], selTeams: { NBA: ["13"] }, streak: 3, lastCheckIn: null }),
  );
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
  store.set(
    "bandwagon_v1",
    JSON.stringify({
      v: 2,
      groups: ["SOCCER", "BOGUS"],
      picks: [
        { sport: "ENG1", id: "359", name: "Arsenal", abbr: "ARS", color: "#e20520", accent: "#003399" },
        { sport: "ENG1", id: "359", name: "Arsenal again" },
        { sport: "XYZ", id: "1", name: "Nope" },
        { sport: "NFL", id: "<script>", name: "Bad id" },
        { sport: "NFL", id: "21", name: "Eagles", color: "red" },
      ],
    }),
  );
  const s = loadSaved();
  assert.deepEqual(s.groups, ["SOCCER"]);
  assert.deepEqual(
    s.picks.map(p => p.name),
    ["Arsenal", "Eagles"],
  );
  assert.equal(s.picks[1].color, "#3a4450"); // invalid color replaced
});

test("corrupt or tampered saves never throw; the app starts fresh or keeps what's still valid", () => {
  const fresh = {
    groups: [],
    picks: [],
    streak: 0,
    lastCheckIn: null,
    checkedIn: false,
    screen: "sports",
    install: DEFAULT_INSTALL,
  };
  for (const bad of [
    "{not json",
    "",
    "null",
    "5",
    '"text"',
    "[1,2,3]",
    "true",
    JSON.stringify({ v: 2, groups: "NFL", picks: "Eagles" }),
    JSON.stringify({ v: 2, groups: [{}], picks: [null, 7, "x", [], { sport: {}, id: {} }] }),
    JSON.stringify({ selSports: "NFL", selTeams: [] }),
    JSON.stringify({ selSports: ["constructor", "__proto__"], selTeams: { constructor: ["1"] } }),
    JSON.stringify({
      v: 2,
      picks: [
        { sport: "constructor", id: "1" },
        { sport: "toString", id: "2" },
      ],
    }),
  ]) {
    store.set("bandwagon_v1", bad);
    assert.deepEqual(loadSaved(), fresh, bad);
  }
  // Valid parts survive: the sport stays chosen even though its team list was garbage
  store.set("bandwagon_v1", JSON.stringify({ selSports: ["NFL"], selTeams: { NFL: "21" } }));
  assert.deepEqual(loadSaved(), { ...fresh, groups: ["NFL"] });
});

test("tampered fields are cleaned one by one", () => {
  store.set(
    "bandwagon_v1",
    JSON.stringify({
      v: 2,
      groups: ["NFL", "NFL", 5],
      streak: "lots",
      lastCheckIn: { evil: 1 },
      picks: [{ sport: "NFL", id: 21, name: { x: 1 }, full: ["a"], abbr: 12345, city: null }],
    }),
  );
  const s = loadSaved();
  assert.deepEqual(s.groups, ["NFL"]);
  assert.equal(s.streak, 0);
  assert.equal(s.lastCheckIn, null);
  assert.deepEqual(s.picks, [
    { sport: "NFL", id: "21", name: "Team", full: "Team", city: "", abbr: "1234", color: "#3a4450", accent: "#ffffff" },
  ]);

  store.set("bandwagon_v1", JSON.stringify({ v: 2, streak: -4, lastCheckIn: "2026-13-99 <b>" }));
  assert.equal(loadSaved().streak, 0);
  store.set("bandwagon_v1", JSON.stringify({ v: 2, streak: 1e300 }));
  assert.equal(loadSaved().streak, 100000); // absurd numbers are capped
  store.set(
    "bandwagon_v1",
    JSON.stringify({ v: 2, picks: Array.from({ length: 500 }, (_, i) => ({ sport: "NFL", id: String(i + 1) })) }),
  );
  assert.equal(loadSaved().picks.length, 100);
});

test("localStorage itself failing (blocked or private mode) starts fresh", () => {
  const real = globalThis.localStorage;
  globalThis.localStorage = {
    getItem() {
      throw new Error("SecurityError");
    },
  };
  try {
    assert.equal(loadSaved().screen, "sports");
  } finally {
    globalThis.localStorage = real;
  }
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

// ── Streak worked out for "now" (hardening-2): right even when the app is left open past midnight
const { streakToday, streakAfterCheckIn } = await import("../src/storage.js");
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h);

test("streak: checked in today counts as done; yesterday or never keeps it alive; older resets it", () => {
  const now = at(2026, 12, 5);
  assert.deepEqual(streakToday(4, "2026-12-05", now), { streak: 4, checkedIn: true });
  assert.deepEqual(streakToday(4, "2026-12-04", now), { streak: 4, checkedIn: false });
  assert.deepEqual(streakToday(4, null, now), { streak: 4, checkedIn: false });
  assert.deepEqual(streakToday(4, "2026-12-03", now), { streak: 0, checkedIn: false });
});

test("streak: an app left open overnight can check in again the next day", () => {
  const evening = at(2026, 12, 5, 23);
  assert.equal(streakToday(4, "2026-12-05", evening).checkedIn, true);
  const nextMorning = at(2026, 12, 6, 7);
  assert.equal(streakToday(4, "2026-12-05", nextMorning).checkedIn, false, "a new day, so not checked in yet");
  assert.equal(streakAfterCheckIn(4, "2026-12-05", nextMorning), 5);
});

test("streak: checking in after a missed day starts again at 1, and twice in one day adds nothing", () => {
  const now = at(2026, 12, 5);
  assert.equal(streakAfterCheckIn(9, "2026-12-01", now), 1);
  assert.equal(streakAfterCheckIn(9, "2026-12-05", now), 9);
  assert.equal(streakAfterCheckIn(0, null, now), 1);
});

test("streak: month and year ends count as consecutive days", () => {
  assert.equal(streakAfterCheckIn(2, "2026-11-30", at(2026, 12, 1)), 3);
  assert.equal(streakAfterCheckIn(2, "2026-12-31", at(2027, 1, 1)), 3);
});

// ── The install card's note (release-polish-5): `install` inside the same bandwagon_v1 entry
const eagles = {
  sport: "NFL",
  id: "21",
  name: "Eagles",
  full: "Philadelphia Eagles",
  city: "Philadelphia",
  abbr: "PHI",
  color: "#004c54",
  accent: "#a5acaf",
};

test("install: a save from before it existed (no install field) loads with defaults and keeps picks and streak", () => {
  store.set(
    "bandwagon_v1",
    JSON.stringify({ v: 2, groups: ["NFL"], picks: [eagles], streak: 4, lastCheckIn: "2026-12-10" }),
  );
  const s = loadSaved();
  assert.deepEqual(s.install, DEFAULT_INSTALL);
  assert.equal(s.picks.length, 1);
  assert.equal(s.picks[0].id, "21");
  assert.equal(s.streak, 0); // the 4 was from 2 days before "today": the streak rule, not this change
  store.set("bandwagon_v1", JSON.stringify({ v: 2, groups: ["NFL"], picks: [eagles], streak: 4, lastCheckIn: null }));
  assert.equal(loadSaved().streak, 4);
});

test("install: tampered or invalid values fall back to defaults without touching anything else", () => {
  const base = { v: 2, groups: ["NFL"], picks: [eagles], streak: 7, lastCheckIn: null };
  for (const bad of [
    "evil",
    42,
    null,
    [],
    ["since"],
    { since: "yesterday", until: 5, n: "lots", stop: "yes" },
    { since: { x: 1 }, until: ["2026-12-01"], n: -3, stop: 1 },
    { since: "2026-13-99 <b>", n: NaN },
    { since: "2026-13-99" }, // right shape, no such month
    { since: "2026-02-30" }, // no such day
    { until: "9999-99-99" },
  ]) {
    store.set("bandwagon_v1", JSON.stringify({ ...base, install: bad }));
    const s = loadSaved();
    assert.deepEqual(s.install, DEFAULT_INSTALL, JSON.stringify(bad));
    assert.equal(s.picks.length, 1, JSON.stringify(bad));
    assert.equal(s.streak, 7, JSON.stringify(bad));
    assert.deepEqual(s.groups, ["NFL"], JSON.stringify(bad));
    assert.equal(s.screen, "app", JSON.stringify(bad));
  }
  // Good fields survive next to bad ones, and absurd counts are capped
  store.set(
    "bandwagon_v1",
    JSON.stringify({ ...base, install: { since: "2026-12-01", n: 1e9, stop: "yes", extra: "x" } }),
  );
  assert.deepEqual(loadSaved().install, { since: "2026-12-01", until: null, n: 9, stop: false });
});

test("install: round trip keeps every existing field and the install note; unknown fields are not kept", () => {
  const install = { since: "2026-12-01", until: "2027-01-11", n: 1, stop: false };
  const state = { groups: ["NFL"], picks: [eagles], streak: 3, lastCheckIn: "2026-12-12", install };
  saveState(state);
  const raw = JSON.parse(store.get("bandwagon_v1"));
  assert.deepEqual(Object.keys(raw).sort(), ["groups", "install", "lastCheckIn", "picks", "streak", "v"]);
  assert.deepEqual(raw.install, install);
  const back = loadSaved();
  assert.deepEqual(back.install, install);
  assert.deepEqual(back.picks, [eagles]);
  assert.deepEqual(back.groups, ["NFL"]);
  assert.equal(back.lastCheckIn, "2026-12-12");
  // A second save of what was loaded changes nothing
  saveState(back);
  assert.deepEqual(JSON.parse(store.get("bandwagon_v1")), raw);
  // Only dates, a count and a flag: nothing else can be saved through `install`
  saveState({ ...state, install: { ...install, name: "Dan", email: "d@x.com", team: "Eagles" } });
  assert.deepEqual(Object.keys(JSON.parse(store.get("bandwagon_v1")).install).sort(), ["n", "since", "stop", "until"]);
});

test("install: while it is all defaults, the saved entry looks exactly as it did before", () => {
  saveState({ groups: ["NFL"], picks: [eagles], streak: 0, lastCheckIn: null, install: DEFAULT_INSTALL });
  assert.deepEqual(Object.keys(JSON.parse(store.get("bandwagon_v1"))).sort(), [
    "groups",
    "lastCheckIn",
    "picks",
    "streak",
    "v",
  ]);
});

test("install: an install note alone is not worth keeping (nothing saved when there are no teams)", () => {
  saveState({
    groups: [],
    picks: [],
    streak: 0,
    lastCheckIn: null,
    install: { since: "2026-12-01", until: null, n: 0, stop: false },
  });
  assert.equal(store.has("bandwagon_v1"), false);
});

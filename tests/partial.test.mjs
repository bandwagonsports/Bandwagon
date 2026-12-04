// Tests for the X-Bandwagon-Partial header on API answers that are incomplete but still shown.
// The offline helper (public/sw.js) never saves those, so they can't replace a full saved copy.
// Run with: npm run test:api. ESPN is never called: fetch is replaced with a fake.
import { test } from "node:test";
import assert from "node:assert/strict";

let espn = () => new Response("down", { status: 500 });
globalThis.fetch = async url => espn(String(url));

const teamList = (...teams) =>
  new Response(JSON.stringify({ sports: [{ leagues: [{ teams: teams.map(t => ({ team: t })) }] }] }), {
    status: 200,
  });
const EAGLES = { id: "21", name: "Eagles", displayName: "Philadelphia Eagles", abbreviation: "PHI" };

const teams = (await import("../api/teams.js")).default;
const roster = (await import("../api/roster.js")).default;

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
    end() {
      return this;
    },
  };
}
async function call(handler, url) {
  const res = mockRes();
  const realError = console.error;
  console.error = () => {}; // the routes log ESPN failures; keep the test output clean
  try {
    await handler({ method: "GET", url, headers: { "x-real-ip": "1.2.3.4" } }, res);
  } finally {
    console.error = realError;
  }
  return res;
}

test("teams: a soccer list with a league missing is marked partial; a full list isn't", async () => {
  espn = url =>
    url.includes("/soccer/eng.1/")
      ? new Response("down", { status: 500 })
      : teamList({ id: "1", name: "Club", displayName: "Club FC" });
  const partial = await call(teams, "/api/teams?sport=SOCCER");
  assert.equal(partial.statusCode, 200);
  assert.deepEqual(partial.body.failed, ["ENG1"]);
  assert.equal(partial.headers["x-bandwagon-partial"], "1");

  espn = () => teamList(EAGLES);
  const full = await call(teams, "/api/teams?sport=NFL");
  assert.equal(full.statusCode, 200);
  assert.equal(full.headers["x-bandwagon-partial"], undefined);
});

test("roster: an empty roster is marked partial; a real one isn't", async () => {
  let athletes = [];
  espn = url => {
    if (url.endsWith("/teams?limit=1000")) return teamList(EAGLES);
    if (url.endsWith("/roster")) return new Response(JSON.stringify({ athletes }), { status: 200 });
    return new Response("no depth chart", { status: 404 });
  };
  const empty = await call(roster, "/api/roster?teamId=21&sport=NFL");
  assert.equal(empty.statusCode, 200);
  assert.deepEqual(empty.body.roster, []);
  assert.equal(empty.headers["x-bandwagon-partial"], "1");

  athletes = [{ id: "1", fullName: "A Player", position: { abbreviation: "QB", displayName: "Quarterback" } }];
  const real = await call(roster, "/api/roster?teamId=21&sport=NFL");
  assert.equal(real.body.roster.length, 1);
  assert.equal(real.headers["x-bandwagon-partial"], undefined);
});

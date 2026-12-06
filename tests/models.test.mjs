// Tests for Gemini model handling in api/get-meat.js: default models, loud logs when a model is
// missing/retired/rerouted, and falling back so readers still get a recap.
// Run with: npm run test:api. Nothing real is called: fetch is a fake ESPN + fake Google.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

for (const k of [
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "GEMINI_MODEL",
  "GEMINI_FALLBACK_MODEL",
])
  delete process.env[k];
process.env.GEMINI_API_KEY = "test-not-real";

const RECAP = {
  whatYouMissed: "The Eagles beat the Cowboys 39-38.",
  hotTakes: ["OFFENSE", "DEFENSE", "COACHING", "MOMENTUM", "OVERALL"].map(label => ({
    label,
    rating: "B",
    take: "Fine.",
  })),
  waterCooler: ["One-point win over Dallas.", "Next up: the Giants."],
};
const geminiOk = (modelVersion, body = RECAP) =>
  new Response(
    JSON.stringify({
      modelVersion,
      candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }],
    }),
    { status: 200 },
  );
const geminiErr = (status, message) => new Response(JSON.stringify({ error: { code: status, message } }), { status });

// Per test: how fake Google answers each model. Default: every model answers as itself.
let google = {};
const geminiCalls = [];
globalThis.fetch = async url => {
  const u = String(url);
  const m = u.match(/models\/([^:]+):generateContent/);
  if (m) {
    geminiCalls.push(m[1]);
    return (google[m[1]] || (() => geminiOk(m[1])))();
  }
  if (u.endsWith("/football/nfl/teams?limit=1000")) {
    return Response.json({
      sports: [{ leagues: [{ teams: [{ team: { id: "21", name: "Eagles", displayName: "Philadelphia Eagles" } }] }] }],
    });
  }
  if (u.includes("/football/nfl/teams/21/schedule")) {
    return Response.json({
      team: { displayName: "Philadelphia Eagles" },
      events: [
        {
          id: "1",
          date: new Date(Date.now() - 3 * 86400000).toISOString(),
          competitions: [
            {
              status: { type: { completed: true, state: "post" } },
              competitors: [
                { team: { id: "21", displayName: "Philadelphia Eagles" }, homeAway: "away", score: "39" },
                {
                  team: { id: "6", displayName: "Dallas Cowboys", abbreviation: "DAL" },
                  homeAway: "home",
                  score: "38",
                },
              ],
            },
          ],
        },
      ],
    });
  }
  return new Response("{}", { status: 404 });
};

const { classifyModelError, wasRerouted, default: meat } = await import("../api/get-meat.js");
const limits = await import("../api/_limits.js");

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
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
let errors = [];
const realError = console.error,
  realLog = console.log,
  realWarn = console.warn;
async function recap() {
  errors = [];
  console.error = (...a) => errors.push(a.join(" "));
  console.log = console.warn = () => {};
  try {
    const res = mockRes();
    await meat({ method: "GET", url: "/api/get-meat?teamId=21&sport=NFL", headers: { "x-real-ip": "7.7.7.7" } }, res);
    return res;
  } finally {
    console.error = realError;
    console.log = realLog;
    console.warn = realWarn;
  }
}

beforeEach(() => {
  google = {};
  geminiCalls.length = 0;
  limits.resetMemory();
  limits.resetBudget();
});

test("classifyModelError: retired/missing vs no access vs ordinary errors", () => {
  assert.equal(classifyModelError(404, "models/gemini-x is not found for API version v1beta"), "missing");
  assert.equal(classifyModelError(410, ""), "missing");
  assert.equal(classifyModelError(400, "The model gemini-x has been deprecated."), "missing");
  assert.equal(classifyModelError(400, "This model is no longer available to new users."), "missing");
  assert.equal(classifyModelError(403, "Model was shut down"), "missing");
  assert.equal(classifyModelError(403, "Permission denied"), "denied");
  assert.equal(classifyModelError(400, "Invalid JSON payload"), null);
  assert.equal(classifyModelError(500, "Internal error"), null);
  assert.equal(classifyModelError(429, "Quota exceeded"), null);
});

test("wasRerouted: only when a different model answered", () => {
  assert.equal(wasRerouted("gemini-3.5-flash-lite", { modelVersion: "gemini-3.5-flash-lite" }), false);
  assert.equal(wasRerouted("gemini-3.5-flash-lite", { modelVersion: "gemini-3.5-flash-lite-001" }), false);
  assert.equal(wasRerouted("gemini-2.5-flash", { modelVersion: "models/gemini-3.5-flash-lite" }), true);
  assert.equal(wasRerouted("gemini-2.5-flash", {}), false); // Google didn't say: can't tell, stay quiet
});

test("defaults: 3.5-flash-lite first, 2.5-flash-lite only as fallback", async () => {
  const res = await recap();
  assert.equal(res.statusCode, 200);
  assert.deepEqual([...new Set(geminiCalls)], ["gemini-3.5-flash-lite"]);
  assert.deepEqual(errors, []);
});

test("primary returns 404: loud MODEL UNAVAILABLE log, fallback still makes the recap", async () => {
  google["gemini-3.5-flash-lite"] = () =>
    geminiErr(404, "models/gemini-3.5-flash-lite is not found for API version v1beta");
  const res = await recap();
  assert.equal(res.statusCode, 200);
  assert.match(res.body.whatYouMissed, /Eagles/);
  assert.ok(geminiCalls.includes("gemini-2.5-flash-lite"));
  assert.ok(
    errors.some(e => /MODEL UNAVAILABLE: gemini-3\.5-flash-lite returned 404/.test(e) && /GEMINI_MODEL/.test(e)),
    errors.join("\n"),
  );
});

test("primary says deprecated (400): treated as missing, logged loudly", async () => {
  google["gemini-3.5-flash-lite"] = () => geminiErr(400, "This model has been deprecated.");
  const res = await recap();
  assert.equal(res.statusCode, 200);
  assert.ok(errors.some(e => /MODEL UNAVAILABLE.*deprecated/.test(e)));
});

test("403 without a retirement message: MODEL ACCESS DENIED log, then fallback", async () => {
  google["gemini-3.5-flash-lite"] = () => geminiErr(403, "Permission denied on resource.");
  const res = await recap();
  assert.equal(res.statusCode, 200);
  assert.ok(errors.some(e => /MODEL ACCESS DENIED: gemini-3\.5-flash-lite/.test(e)));
});

test("both models gone: logged for each, reader gets the usual 'Recap unavailable'", async () => {
  google["gemini-3.5-flash-lite"] = () => geminiErr(404, "not found");
  google["gemini-2.5-flash-lite"] = () => geminiErr(404, "not found");
  const res = await recap();
  assert.equal(res.statusCode, 502);
  assert.deepEqual(res.body, { error: "Recap unavailable." });
  assert.equal(errors.filter(e => /MODEL UNAVAILABLE/.test(e)).length, 2);
});

test("silent reroute by Google is logged once as MODEL REROUTED", async () => {
  google["gemini-3.5-flash-lite"] = () => geminiOk("gemini-9-something-else");
  const first = await recap();
  assert.equal(first.statusCode, 200);
  assert.equal(errors.filter(e => /MODEL REROUTED: asked for gemini-3\.5-flash-lite/.test(e)).length, 1);
  await recap();
  assert.equal(errors.filter(e => /MODEL REROUTED/.test(e)).length, 0); // not repeated on the same server
});

test("primary still overloaded (503) after its retry: backup model makes the recap, no MODEL alarm", async () => {
  google["gemini-3.5-flash-lite"] = () => geminiErr(503, "This model is currently experiencing high demand.");
  const res = await recap();
  assert.equal(res.statusCode, 200);
  assert.match(res.body.whatYouMissed, /Eagles/);
  // writer: primary, primary retry, backup. Fact check: the same again.
  assert.equal(geminiCalls.filter(m => m === "gemini-3.5-flash-lite").length, 4);
  assert.equal(geminiCalls.filter(m => m === "gemini-2.5-flash-lite").length, 2);
  assert.ok(!errors.some(e => /MODEL (UNAVAILABLE|ACCESS DENIED)/.test(e)));
  assert.ok(!errors.some(e => /fact check skipped/.test(e)));
});

test("a server error (5xx) is treated like 'overloaded' (fallback tried), not reported as a retired model", async () => {
  // Changed in hardening-4: a 500 used to fail the recap at once; now it gets the same retry and fallback as a 503
  google["gemini-3.5-flash-lite"] = () => geminiErr(500, "Internal error");
  await recap();
  assert.ok(geminiCalls.includes("gemini-2.5-flash-lite"));
  assert.ok(!errors.some(e => /MODEL (UNAVAILABLE|ACCESS DENIED)/.test(e)));
});

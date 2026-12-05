/**
 * api/get-meat.js — recap content for one team
 * Cached 1 hour (shared by all users). Failures are never cached.
 *
 * Scout       — plain code: turns real ESPN results into a fact sheet (no LLM, no hallucination, no tokens)
 * Translator  — Gemini: casual "What You Missed", Hot Takes, Water Cooler (structured JSON output)
 * Fact Checker— Gemini: validates What You Missed + Water Cooler only (Hot Takes are opinion)
 * Both calls use Gemini "structured output": Google forces the answer into the exact JSON shape below,
 * so there's no text-splitting that can drift.
 * Calls run sequentially to respect the free-tier rate limit.
 */
import { validTeam, getTeamData } from "./_espn.js";
import { guard, clientIp, PARAMS, unknownTeam } from "./_guard.js";
import { checkRecapRate, geminiAllowed, takeGeminiCall, secondsUntilNextDay } from "./_limits.js";

// Exactly these params, in this order: /api/get-meat?teamId=21&sport=NFL
export const SPEC = [
  ["teamId", PARAMS.teamId],
  ["sport", PARAMS.league],
];

/**
 * Thrown when a Gemini call isn't allowed (see api/_limits.js). `reason` is "visitor" or "site" (a daily
 * budget is used up) or "redis" (production without a working shared counter).
 */
class BudgetError extends Error {
  constructor(reason) {
    super(
      reason === "redis"
        ? "Gemini off: shared counter unavailable"
        : reason === "visitor"
          ? "Gemini daily limit for this visitor used up"
          : "Gemini daily budget used up",
    );
    this.reason = reason;
  }
}

// ── Model settings: change these in Vercel → Settings → Environment Variables, no code edit needed.
//   GEMINI_MODEL           primary model (default gemini-3.5-flash-lite)
//   GEMINI_FALLBACK_MODEL  used when the primary is rate limited (429) or missing/retired (see below).
//                          Set to empty to turn off.
// Checked against Google's docs on Dec 4, 2026 (aistudio.google.com/docs/deprecations):
//   gemini-3.5-flash-lite  stable, no shutdown date announced. Free on the free tier.
//   gemini-2.5-flash-lite  still served "until further notice", no shutdown date. Free on the free tier.
//                          Only works for projects that already used Gemini 2.5, so it's the fallback.
//   gemini-2.5-flash       deprecated Dec 1, 2026: Google now silently answers it with 3.5-flash-lite. Don't use.
// If a model is ever retired, the logs say so loudly ("MODEL UNAVAILABLE"); swap the settings above.
const PRIMARY_MODEL = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
const FALLBACK_MODEL = (process.env.GEMINI_FALLBACK_MODEL ?? "gemini-2.5-flash-lite").trim();

// Per-job settings for 2.5 models. Thinking tokens count against maxOutputTokens, so thinking is off.
// If the fact checker starts missing mistakes, try CHECK = { maxOutputTokens: 1536, thinkingBudget: 256, ... }.
const WRITER = { maxOutputTokens: 1024, thinkingBudget: 0, temperature: 0.7 };
const CHECK = { maxOutputTokens: 1024, thinkingBudget: 0, temperature: 0.2 };

// Gemini 3 and newer use different settings: thinking can't be fully off (lowest is "minimal"),
// temperature is ignored (Google says to remove it), and thinking still uses the output allowance,
// so give them extra room.
const isGen3Plus = model => /^gemini-(\d+)/.test(model) && Number(model.match(/^gemini-(\d+)/)[1]) >= 3;

function generationConfigFor(model, cfg) {
  if (isGen3Plus(model)) {
    return { maxOutputTokens: cfg.maxOutputTokens * 2, thinkingConfig: { thinkingLevel: "minimal" } };
  }
  return {
    maxOutputTokens: cfg.maxOutputTokens,
    temperature: cfg.temperature,
    thinkingConfig: { thinkingBudget: cfg.thinkingBudget },
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── Time limits ──────────────────────────────────────────────────────────────
// Vercel stops this function after maxDuration (60 s, set for api/get-meat.js in vercel.json).
// Each recap has a deadline of RECAP_DEADLINE_MS from the moment the request arrives:
//   - Before Gemini: Redis checks (1 s timeout each) and ESPN (8 s timeout, twice) take at most about 18 s.
//   - Each Gemini request (sending, waiting and reading the answer) is cut off after GEMINI_TIMEOUT_MS,
//     or sooner if the deadline is closer.
//   - No Gemini request, retry or pause starts with less than MIN_CALL_MS left before the deadline.
// So however the retries, pauses and fallbacks add up, Gemini work ends by the deadline: 45 s, leaving 15 s spare.
export const GEMINI_TIMEOUT_MS = 15_000;
export const RECAP_DEADLINE_MS = 45_000;
const MIN_CALL_MS = 5_000;
const RETRY_PAUSE_MS = 2_000;

/**
 * One request to Google. Returns { status, ok, text, timedOut }, with the answer already read.
 * `ctx` is { ip, deadline }: the visitor (for their daily allowance) and when this recap must be done by.
 */
async function requestModel(model, system, prompt, cfg, schema, ctx) {
  if (ctx.deadline - Date.now() < MIN_CALL_MS) throw new Error(`out of time before asking ${model}`);
  // Every request to Google (retries and fallbacks too) counts against the visitor's and the site's daily budgets
  const gate = await takeGeminiCall(ctx.ip);
  if (gate !== "ok") throw new BudgetError(gate);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), Math.max(0, Math.min(GEMINI_TIMEOUT_MS, ctx.deadline - Date.now())));
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      signal: ctl.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          ...generationConfigFor(model, cfg),
          responseMimeType: "application/json",
          responseSchema: schema,
        },
      }),
    });
    // Read the answer inside the time limit too: a reply that starts but never finishes is cut off as well
    return { status: res.status, ok: res.ok, text: await res.text(), timedOut: false };
  } catch (e) {
    if (ctl.signal.aborted) return { status: 0, ok: false, text: "", timedOut: true };
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pulls the JSON answer out of a Gemini generateContent response. Skips "thought" parts,
 * tolerates ```json fences, and throws a clear error for empty or unreadable answers.
 */
export function parseModelJson(data, model = "Gemini") {
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .filter(p => !p.thought)
    .map(p => p.text || "")
    .join("")
    .trim();
  if (!text) throw new Error(`Gemini ${model} returned empty text`);
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw new Error(`Gemini ${model} returned unreadable JSON`);
  }
}

/**
 * Sorts a failed Gemini answer: "missing" (model not found, deprecated or retired),
 * "denied" (403: this project or key may not use the model), or null for anything else.
 * `message` is Google's error text.
 */
export function classifyModelError(status, message = "") {
  const gone =
    /deprecat|no longer (?:available|supported)|not found|not supported|shut ?down|retired|discontinued/i.test(message);
  if (status === 404 || status === 410) return "missing";
  if ((status === 400 || status === 403) && gone) return "missing";
  if (status === 403) return "denied";
  return null;
}

/**
 * Google answers retired models with a different model (gemini-2.5-flash → 3.5-flash-lite) without an error.
 * The answer's modelVersion says which model really replied. True when that isn't the one we asked for.
 */
export function wasRerouted(requested, data) {
  const v = String(data?.modelVersion || "").replace(/^models\//, "");
  return !!v && !v.startsWith(requested);
}

// Google's error text from a failed answer's body
function errorMessage(text) {
  try {
    return String(JSON.parse(text)?.error?.message || text).slice(0, 300);
  } catch {
    return text.slice(0, 300);
  }
}

const reroutedWarned = new Set(); // one warning per model per warm server, so the logs aren't flooded

// Asks Gemini for an answer in the given JSON shape and returns it as an object.
// `ctx` is { ip, deadline } (see requestModel).
async function callGemini(system, prompt, cfg, schema, ctx) {
  const models = [PRIMARY_MODEL];
  if (FALLBACK_MODEL && FALLBACK_MODEL !== PRIMARY_MODEL) models.push(FALLBACK_MODEL);

  const problems = [];
  for (const model of models) {
    let res = await requestModel(model, system, prompt, cfg, schema, ctx);
    if (res.status === 503 && ctx.deadline - Date.now() - RETRY_PAUSE_MS >= MIN_CALL_MS) {
      // temporarily overloaded: one short retry on the same model, if there's time
      await sleep(RETRY_PAUSE_MS);
      res = await requestModel(model, system, prompt, cfg, schema, ctx);
    }
    // Too slow, rate limited (429), or still overloaded (503): this model is busy, so try the fallback
    if (res.timedOut || res.status === 429 || res.status === 503) {
      const why = res.timedOut ? "timed out" : res.status === 429 ? "rate limited" : "overloaded";
      problems.push(`${model}: ${res.timedOut ? "timeout" : res.status}`);
      console.warn(`[get-meat] ${model} ${why}, trying fallback`);
      continue;
    }
    if (!res.ok) {
      const msg = errorMessage(res.text);
      const kind = classifyModelError(res.status, msg);
      if (kind === "missing") {
        console.error(
          `[get-meat] MODEL UNAVAILABLE: ${model} returned ${res.status} (${msg}). ` +
            `It may be retired: set GEMINI_MODEL / GEMINI_FALLBACK_MODEL in Vercel to a current model.`,
        );
      } else if (kind === "denied") {
        console.error(
          `[get-meat] MODEL ACCESS DENIED: ${model} returned 403 (${msg}). ` +
            `This project or API key may not be allowed to use it; check the key, or switch models in Vercel.`,
        );
      }
      if (!kind) throw new Error(`Gemini ${model} error: ${res.status} ${msg}`.trim());
      problems.push(`${model}: ${res.status}`);
      continue; // try the fallback so readers still get a recap
    }
    const data = JSON.parse(res.text);
    if (wasRerouted(model, data) && !reroutedWarned.has(model)) {
      reroutedWarned.add(model);
      console.error(
        `[get-meat] MODEL REROUTED: asked for ${model} but ${data.modelVersion} answered. ` +
          `Google has probably retired ${model}; update GEMINI_MODEL / GEMINI_FALLBACK_MODEL in Vercel.`,
      );
    }
    return parseModelJson(data, model);
  }
  throw new Error(`Gemini failed on all models (${problems.join(", ")})`);
}

// ── The exact shapes Gemini must fill in ─────────────────────────────────────
const LABELS = ["OFFENSE", "DEFENSE", "COACHING", "MOMENTUM", "OVERALL"];
const GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F"];

const RECAP_SCHEMA = {
  type: "OBJECT",
  properties: {
    whatYouMissed: { type: "STRING", description: "2 sentences, past tense, casual, like texting a friend." },
    hotTakes: {
      type: "ARRAY",
      minItems: 5,
      maxItems: 5,
      items: {
        type: "OBJECT",
        properties: {
          label: { type: "STRING", enum: LABELS },
          rating: { type: "STRING", enum: GRADES },
          take: { type: "STRING", description: "One blunt but fair sentence." },
        },
        required: ["label", "rating", "take"],
        propertyOrdering: ["label", "rating", "take"],
      },
    },
    waterCooler: {
      type: "ARRAY",
      minItems: 2,
      maxItems: 3,
      items: { type: "STRING", description: "One conversational talking point, no jargon, no bullet symbol." },
    },
  },
  required: ["whatYouMissed", "hotTakes", "waterCooler"],
  propertyOrdering: ["whatYouMissed", "hotTakes", "waterCooler"],
};

// The checker doesn't rewrite the recap. It says PASS, or lists only the specific lines that need fixing.
const CHECK_FIELDS = ["WHAT_YOU_MISSED", "WATER_COOLER_1", "WATER_COOLER_2", "WATER_COOLER_3", ...LABELS];
const CHECK_SCHEMA = {
  type: "OBJECT",
  properties: {
    verdict: { type: "STRING", enum: ["PASS", "FIX"] },
    fixes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          field: { type: "STRING", enum: CHECK_FIELDS },
          problem: { type: "STRING", description: "Short note on what is unsupported or wrong." },
          corrected: {
            type: "STRING",
            description: "The full line rewritten with only the problem removed or fixed. Same tone and length.",
          },
        },
        required: ["field", "problem", "corrected"],
        propertyOrdering: ["field", "problem", "corrected"],
      },
    },
  },
  required: ["verdict", "fixes"],
  propertyOrdering: ["verdict", "fixes"],
};

const WRITER_RULES = `
You are a casual sports explainer for fans who skip games. Use ONLY the facts you are given. Never invent player names, stats, injuries or events.
Write in the third person about the team by name ("the Eagles beat the Cowboys"). Never use "we", "our" or "us".
If the most recent game was more than 14 days ago, don't call it recent: say when it was (e.g. "back in July") or that the season/tournament is over.
Rounds/stages in parentheses (e.g. "Round of 16") are facts: if a tournament is over, the last stage listed is how far the team got. Never guess a stage that isn't listed. Games marked "Champions League" are cup games, separate from the league record.
You only know final scores, records, opponents, home/away and dates. So never describe how a game unfolded:
no comebacks, leads, "final minutes", "clutch", quarters/periods/innings, or who played well. Never mention playoffs, standings or travel unless they're in the facts.
Fill in:
- whatYouMissed: 2 sentences, past tense, like texting a friend. Have some personality. Mention at least one real opponent and score.
- hotTakes: exactly one grade for each of OFFENSE, DEFENSE, COACHING, MOMENTUM, OVERALL. Blunt but fair, judged only from scores, results and record.
- waterCooler: 2-3 different conversational talking points a fan could say at work. No jargon, no repeats, no plain list of scores.
Never put section titles or labels inside the text.
`.trim();

const CHECK_RULES = `
You are a fact checker for a casual sports recap. You get the facts and the recap's lines, each with a field name.
Flag a line ONLY if it:
- contradicts the facts (wrong score, opponent, win/loss, record, date, home/away), or
- states something the facts can't support: player names, stats, injuries, how a game unfolded (comebacks, leads, final minutes, clutch plays, quarters/periods), playoffs or standings that aren't in the facts, or travel details.
Do NOT flag opinions, grades, jokes, predictions phrased as opinion ("they need to tighten up"), or style.
If no line needs fixing, return verdict PASS with an empty fixes list.
Otherwise return verdict FIX and one entry per flagged line. In "corrected", rewrite that whole line keeping its tone, jokes and length, changing only what's wrong.
`.trim();

// ── Cleanup helpers (a safety net in case a model still slips) ───────────────
const TITLE_PREFIX = /^\s*(?:\*\*)?\s*(?:what you missed|water cooler|hot takes)\s*(?:\*\*)?\s*:\s*/i;
// Field labels the fact checker sometimes copies back from its input, e.g. "DEFENSE (grade C+):", "WATER_COOLER_2:"
const FIELD_PREFIX =
  /^\s*(?:\*\*)?\s*(?:OFFENSE|DEFENSE|COACHING|MOMENTUM|OVERALL|WHAT_YOU_MISSED|WATER_COOLER_\d)\s*(?:\(\s*grade\s*[A-F][+-]?\s*\))?\s*(?:\*\*)?\s*:\s*/;
export const cleanText = s =>
  typeof s === "string" ? s.replace(FIELD_PREFIX, "").replace(TITLE_PREFIX, "").trim() : "";

export function cleanPoints(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .map(p =>
      cleanText(p)
        .replace(/^\s*[-*•]\s*/, "")
        .trim(),
    )
    .filter(p => p && !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()));
}

export function cleanTakes(list) {
  const byLabel = new Map();
  (Array.isArray(list) ? list : []).forEach(t => {
    const label = String(t?.label || "")
      .trim()
      .toUpperCase();
    const rating = String(t?.rating || "")
      .trim()
      .toUpperCase();
    const take = cleanText(t?.take);
    if (LABELS.includes(label) && GRADES.includes(rating) && take && !byLabel.has(label)) {
      byLabel.set(label, { label, rating, take });
    }
  });
  return LABELS.filter(l => byLabel.has(l)).map(l => byLabel.get(l)); // always in the same order
}

// Applies the checker's line-by-line fixes. A PASS (or anything unusable) keeps the original writing untouched.
export function applyFixes(checked, recap) {
  let { missed, points, hotTakes } = recap;
  if (checked?.verdict !== "FIX" || !Array.isArray(checked.fixes)) return recap;
  points = [...points];
  hotTakes = hotTakes.map(t => ({ ...t }));
  checked.fixes.forEach(f => {
    const text = cleanText(f?.corrected).replace(/^\s*[-*•]\s*/, "");
    if (!text) return; // never blank out a line
    let applied = false;
    if (f.field === "WHAT_YOU_MISSED") {
      missed = text;
      applied = true;
    } else if (/^WATER_COOLER_[123]$/.test(f.field)) {
      const i = Number(f.field.slice(-1)) - 1;
      if (i < points.length) {
        points[i] = text;
        applied = true;
      }
    } else {
      const t = hotTakes.find(h => h.label === f.field);
      if (t) {
        t.take = text;
        applied = true;
      } // the grade itself is opinion and stays
    }
    if (applied) console.log(`[get-meat] fact check fixed ${f.field}: ${f.problem || ""}`);
  });
  return { missed, points: cleanPoints(points), hotTakes };
}

export function fmtDate(iso) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  });
}

/**
 * Turns ESPN data into a short plain-text fact sheet: the ONLY thing Gemini sees.
 * Includes today's date and how long ago the last game was, so old games (offseason,
 * a finished tournament) aren't described as "recent". `now` is a parameter for testing.
 */
// Calendar day number in US Eastern time, so "days ago" counts dates, not 24-hour periods.
function etDayNumber(date) {
  const [m, day, y] = new Date(date)
    .toLocaleDateString("en-US", { timeZone: "America/New_York" })
    .split("/")
    .map(Number);
  return Date.UTC(y, m - 1, day) / 86400000;
}

// Spells a record out in words so the writer can't flip the order ("3-0-2" read as 3-2-0) or call 4-7 ".500".
// Only for shapes we know for sure: W-L, and soccer's W-D-L. (NHL's third number is OT losses, so it's left as is.)
function spellRecord(record, soccer) {
  const n = String(record).split("-").map(Number);
  if (n.some(x => !Number.isInteger(x))) return "";
  const p = (k, w) => `${k} ${w}${k === 1 ? "" : w === "loss" ? "es" : "s"}`;
  if (n.length === 2) return ` (${p(n[0], "win")}, ${p(n[1], "loss")})`;
  if (n.length === 3 && soccer) return ` (${p(n[0], "win")}, ${p(n[1], "draw")}, ${p(n[2], "loss")})`;
  return "";
}

export function buildFacts(d, now = new Date()) {
  // Tournaments get every match (so "how far did they get" and goal totals are knowable); leagues get the last 3
  const done = (d.games || []).filter(g => g.completed && g.result).slice(d.tournament ? -8 : -3);
  const next = (d.games || []).find(g => !g.completed && !g.canceled);
  const result = r => (r === "W" ? "W" : r === "L" ? "L" : "D/T");
  const stage = g => (g.stage ? ` (${g.stage})` : "");
  const daysAgo = done.length ? etDayNumber(now) - etDayNumber(done.at(-1).date) : null;
  const lines = [
    `Today: ${fmtDate(now.toISOString())}`,
    `Team: ${d.teamName}`,
    d.season ? `Season: ${d.season}` : null,
    d.record
      ? `${d.recordLabel || "Season record"}: ${d.record}${spellRecord(d.record, d.tournament || d.soccer)}`
      : null,
    d.standing ? `Standing: ${d.standing}` : null,
    ...done.map(
      g =>
        `${fmtDate(g.date)}${stage(g)}: ${result(g.result)} ${g.teamScore}-${g.oppScore} ${g.homeAway === "home" ? "vs" : "at"} ${g.opponent}`,
    ),
    daysAgo != null ? `Most recent game was ${daysAgo} day${daysAgo === 1 ? "" : "s"} ago.` : null,
    next
      ? `Next game: ${next.homeAway === "home" ? "vs" : "at"} ${next.opponent} on ${fmtDate(next.date)}`
      : "Next game: none scheduled",
  ].filter(Boolean);
  return { text: lines.join("\n"), hasGames: done.length > 0 };
}

const unavailable = res => {
  res.setHeader("Cache-Control", "no-store");
  return res.status(502).json({ error: "Recap unavailable." });
};

// A daily Gemini budget (this visitor's or the whole site's) is used up. `limit: "daily"` tells the app to say
// "recaps resume tomorrow" instead of "try again in a minute".
const dailyLimit = res => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Retry-After", String(secondsUntilNextDay()));
  return res.status(429).json({ error: "Daily recap limit reached. Recaps resume tomorrow.", limit: "daily" });
};

export default async function handler(req, res) {
  const ip = clientIp(req);
  const ctx = { ip, deadline: Date.now() + RECAP_DEADLINE_MS }; // see "Time limits" above
  // Per-visitor limit first, so even junk requests count. Recaps the CDN serves from cache never get here.
  const rate = await checkRecapRate(ip);
  if (!rate.ok) {
    res.setHeader("Retry-After", String(rate.retryAfter));
    res.setHeader("Cache-Control", "no-store");
    return res.status(429).json({ error: "Too many requests. Try again in a few minutes." });
  }
  const q = guard(req, res, SPEC);
  if (!q) return;
  const { teamId, sport } = q;
  if (!process.env.GEMINI_API_KEY) {
    // Say which setting is missing in Vercel's logs only; visitors get the same answer as any other outage
    console.error("[get-meat] GEMINI_API_KEY is not set for this environment");
    return unavailable(res);
  }
  // Before any ESPN work: is a Gemini call allowed at all today, for this visitor and the site?
  const gate = await geminiAllowed(ip);
  if (gate === "visitor" || gate === "site") return dailyLimit(res);
  if (gate !== "ok") return unavailable(res); // production without its shared counter: the app shows its fallback

  try {
    if (!(await validTeam(sport, teamId))) return unknownTeam(res);
    const d = await getTeamData(sport, teamId);
    const facts = buildFacts(d);

    if (!facts.hasGames) {
      res.setHeader("Cache-Control", "s-maxage=600");
      // Often ESPN having a bad moment: marked so the offline helper (public/sw.js) doesn't let this
      // placeholder replace a saved real recap
      res.setHeader("X-Bandwagon-Partial", "1");
      return res.status(200).json({
        whatYouMissed: "No recent games to recap yet.",
        hotTakes: null,
        waterCooler: "Check back after the next game.",
      });
    }

    const draft = await callGemini(WRITER_RULES, `Facts:\n${facts.text}`, WRITER, RECAP_SCHEMA, ctx);

    let missed = cleanText(draft.whatYouMissed);
    let points = cleanPoints(draft.waterCooler).slice(0, 3);
    let hotTakes = cleanTakes(draft.hotTakes);

    try {
      const lines = [
        missed ? `WHAT_YOU_MISSED: ${missed}` : null,
        ...points.map((p, i) => `WATER_COOLER_${i + 1}: ${p}`),
        ...hotTakes.map(t => `${t.label} (grade ${t.rating}): ${t.take}`),
      ]
        .filter(Boolean)
        .join("\n");
      const checked = await callGemini(
        CHECK_RULES,
        `Facts:\n${facts.text}\n\nRecap lines:\n${lines}`,
        CHECK,
        CHECK_SCHEMA,
        ctx,
      );
      ({ missed, points, hotTakes } = applyFixes(checked, { missed, points, hotTakes }));
    } catch (e) {
      console.error("[get-meat] fact check skipped:", e.message); // keep unchecked text rather than fail
    }

    // A recap with nothing usable is an error, so it isn't cached and the app can retry
    if (!missed && !hotTakes.length && !points.length) throw new Error("Gemini recap was empty");

    res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=600");
    return res.status(200).json({
      whatYouMissed: missed || "No recent games to recap yet.",
      hotTakes: hotTakes.length ? hotTakes : null,
      // The app shows one talking point per line
      waterCooler: points.length ? points.map(p => `- ${p}`).join("\n") : "Check back after the next game.",
    });
  } catch (err) {
    console.error("[get-meat]", err.message);
    if (err instanceof BudgetError && err.reason !== "redis") return dailyLimit(res);
    return unavailable(res);
  }
}

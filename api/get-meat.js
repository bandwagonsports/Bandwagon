/**
 * api/get-meat.js — recap content for one team
 * Cached 1 hour (shared by all users). Failures are never cached.
 *
 * Scout       — plain code: turns real ESPN results into a fact sheet (no LLM, no hallucination, no tokens)
 * Translator  — Gemini: casual "What You Missed", Hot Takes, Water Cooler, separated by |||
 * Fact Checker— Gemini: validates What You Missed + Water Cooler only (Hot Takes are opinion)
 * Calls run sequentially to respect the free-tier rate limit.
 */
import { validTeam, getTeamData } from "./_espn.js";

// ── Model settings: change these in Vercel → Settings → Environment Variables, no code edit needed.
//   GEMINI_MODEL           primary model (default gemini-2.5-flash-lite)
//   GEMINI_FALLBACK_MODEL  used when the primary hits its rate limit (HTTP 429). Set to empty to turn off.
// If 2.5-flash-lite is ever retired, swap them: GEMINI_MODEL=gemini-3.5-flash-lite and
// GEMINI_FALLBACK_MODEL empty. (Don't use gemini-2.5-flash: Google shut it down on Dec 1, 2026.)
const PRIMARY_MODEL  = (process.env.GEMINI_MODEL || "gemini-2.5-flash-lite").trim();
const FALLBACK_MODEL = (process.env.GEMINI_FALLBACK_MODEL ?? "gemini-3.5-flash-lite").trim();

// Per-job settings for 2.5 models. Thinking tokens count against maxOutputTokens, so thinking is off.
// If the fact checker starts missing mistakes, try CHECK = { maxOutputTokens: 1536, thinkingBudget: 256, ... }.
const WRITER = { maxOutputTokens: 1024, thinkingBudget: 0, temperature: 0.7 };
const CHECK  = { maxOutputTokens: 1024, thinkingBudget: 0, temperature: 0.2 };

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

async function requestModel(model, system, prompt, cfg) {
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: generationConfigFor(model, cfg),
    }),
  });
}

async function callGemini(system, prompt, cfg) {
  const models = [PRIMARY_MODEL];
  if (FALLBACK_MODEL && FALLBACK_MODEL !== PRIMARY_MODEL) models.push(FALLBACK_MODEL);

  let lastStatus;
  for (const model of models) {
    let res = await requestModel(model, system, prompt, cfg);
    if (res.status === 503) {            // temporarily overloaded: one short retry on the same model
      await sleep(2000);
      res = await requestModel(model, system, prompt, cfg);
    }
    if (res.status === 429) {            // rate limited: move on to the fallback model
      lastStatus = 429;
      console.warn(`[get-meat] ${model} rate limited, trying fallback`);
      continue;
    }
    if (!res.ok) throw new Error(`Gemini ${model} error: ${res.status}`);
    const data = await res.json();
    // Skip any "thought" parts so only the real answer is used
    const text = (data.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || "").join("").trim();
    if (!text) throw new Error(`Gemini ${model} returned empty text`);
    return text;
  }
  throw new Error(`Gemini rate limited on all models (${models.join(", ")}): ${lastStatus}`);
}

const WRITER_RULES = `
You are a casual sports explainer for fans who skip games. Use ONLY the facts you are given. Never invent player names, stats, injuries or events.
You only know final scores, so never describe how a game unfolded (comebacks, leads, late drama).
Write exactly 3 sections separated by |||:
1) WHAT YOU MISSED: 2 sentences, past tense, like texting a friend.
2) HOT TAKES: 5 grades, one per line, format exactly: LABEL: GRADE | sentence
   Labels must be: OFFENSE, DEFENSE, COACHING, MOMENTUM, OVERALL. GRADE is A+ to F. Blunt but fair.
3) WATER COOLER: 2-3 bullet points starting with a dash, conversational, no jargon.
Output only the 3 sections divided by |||. No headers, no extra text.
`.trim();

const CHECK_RULES = `
You are a fact checker. Fix any score, team name or outcome in Text A and Text B that contradicts the facts. Remove any invented player names or stats, and any description of how a game unfolded (comebacks, leads) since only final scores are known.
Output format: the corrected Text A, then a line containing only |||, then the corrected Text B.
Do NOT write the words "Text A" or "Text B". If already accurate, return them unchanged. No commentary.
`.trim();

// Reads the fact checker's answer. Handles both "A ||| B" and the "Text A: ... Text B: ..." style
// some models use anyway. Anything that can't be read cleanly keeps the original text.
function parseChecked(raw, origA, origB) {
  let a = "", b = "";
  if (raw.includes("|||")) {
    [a = "", b = ""] = raw.split("|||");
  } else {
    const m = raw.match(/(?:\*\*)?\s*Text A\s*(?:\*\*)?\s*:?\s*(?:\*\*)?\s*([\s\S]*?)\s*(?:\*\*)?\s*Text B\s*(?:\*\*)?\s*:?\s*(?:\*\*)?\s*([\s\S]*)$/i);
    if (m) { a = m[1]; b = m[2]; }
  }
  const strip = s => s.replace(/^\s*(?:\*\*)?\s*Text [AB]\s*(?:\*\*)?\s*:?\s*(?:\*\*)?[ \t]*/i, "").trim();
  a = strip(a); b = strip(b);
  return {
    missed: a && !/Text [AB]\s*:/i.test(a) ? a : origA,
    cooler: b && !/Text [AB]\s*:/i.test(b) ? b : origB,
  };
}

function fmtDate(iso) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}

function buildFacts(d) {
  const done = d.games.filter(g => g.completed && g.result).slice(-3);
  const next = d.games.find(g => !g.completed && !g.canceled);
  const lines = [
    `Team: ${d.teamName}`,
    d.record ? `Season record: ${d.record}` : null,
    ...done.map(g => `${fmtDate(g.date)}: ${g.result} ${g.teamScore}-${g.oppScore} ${g.homeAway === "home" ? "vs" : "at"} ${g.opponent}`),
    next ? `Next game: ${next.homeAway === "home" ? "vs" : "at"} ${next.opponent} on ${fmtDate(next.date)}` : null,
  ].filter(Boolean);
  return { text: lines.join("\n"), hasGames: done.length > 0 };
}

function parseTakes(raw) {
  const out = [];
  raw.split("\n").forEach(line => {
    const clean = line.replace(/[*_`#>]/g, "").replace(/^\s*[-•\d.)]+\s*/, "").trim();
    const m = clean.match(/^([A-Za-z ]{3,20}):\s*([A-F][+-]?)\s*\|\s*(.+)$/);
    if (m) out.push({ label: m[1].trim().toUpperCase(), rating: m[2], take: m[3].trim() });
  });
  return out;
}

export default async function handler(req, res) {
  const { teamId, sport } = req.query;
  if (!validTeam(sport, teamId)) return res.status(400).json({ error: "Unknown team." });
  if (!process.env.GEMINI_API_KEY) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({ error: "GEMINI_API_KEY not set." });
  }

  try {
    const d     = await getTeamData(sport, teamId);
    const facts = buildFacts(d);

    if (!facts.hasGames) {
      res.setHeader("Cache-Control", "s-maxage=600");
      return res.status(200).json({
        whatYouMissed: "No recent games to recap yet.",
        hotTakes: null,
        waterCooler: "Check back after the next game.",
      });
    }

    const translated = await callGemini(WRITER_RULES, `Facts:\n${facts.text}`, WRITER);

    const parts     = translated.split("|||").map(s => s.trim());
    const rawMissed = parts[0] || "";
    const rawTakes  = parts[1] || "";
    const rawCooler = parts[2] || "";

    let missed = rawMissed;
    let cooler = rawCooler;
    try {
      const checked = await callGemini(
        CHECK_RULES,
        `Facts:\n${facts.text}\n\nText A:\n${rawMissed}\n\nText B:\n${rawCooler}`,
        CHECK
      );
      ({ missed, cooler } = parseChecked(checked, rawMissed, rawCooler));
    } catch (e) {
      console.error("[get-meat] fact check skipped:", e.message); // keep unchecked text rather than fail
    }

    const hotTakes = parseTakes(rawTakes);

    res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=600");
    return res.status(200).json({
      whatYouMissed: missed || "No recent games to recap yet.",
      hotTakes:      hotTakes.length ? hotTakes : null,
      waterCooler:   cooler || "Check back after the next game.",
    });
  } catch (err) {
    console.error("[get-meat]", err.message);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "Recap unavailable." });
  }
}

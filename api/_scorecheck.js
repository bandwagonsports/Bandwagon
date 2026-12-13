/**
 * api/_scorecheck.js — plain code (no LLM) that checks the scores written in a recap against the real results.
 * Used by api/get-meat.js (drops sentences that get a score wrong) and by the share picture in src/shareCard.js
 * (leaves the recap off the picture if it gets one wrong). Pure functions, no imports, so both can share it.
 *
 * Rule: a number pair like "39-38" counts as a GAME SCORE only when it sits next to an opponent's name or a
 * win/loss/draw word. A game score must match a known game, team score first ("lost 38-39", never "lost 39-38"),
 * with that game's opponent and result. A pair that matches the team's record (or another value in the facts) is
 * never treated as a game score, and a pair with neither an opponent nor a result word is left alone.
 */

const WIN = /\b(?:won|win|wins|winning|beat|beats|defeated|topped|edged|outlasted|survived|victory|victorious)\b/i;
const LOSS = /\b(?:lost|loss|losses|lose|loses|losing|fell|dropped|drops|heartbreak\w*|defeat|setback|suffered)\b/i;
const DRAW = /\b(?:drew|draw|tied|tie|stalemate)\b/i;
// Every dash a writer might use: hyphen, en dash, em dash, minus sign (U+2212), non-breaking hyphen (U+2011)
const DASH = "\\-\u2013\u2014\u2212\u2011";
// A number pair. No lookbehind (Safari before 16.4 can't load one): a match that follows a digit or a dash is
// thrown away in checkSentence, so a 3-number record ("3-1-2") never counts as a pair.
const PAIR = new RegExp(`(\\d{1,3})\\s*[${DASH}]\\s*(\\d{1,3})(?!\\d|\\s*[${DASH}]\\s*\\d)`, "g");
const AFTER_DIGIT_OR_DASH = new RegExp(`[\\d${DASH}]\\s*$`);
const STRONG_BREAK = /\b(?:but|while|whereas|then|although)\b|;/i;
const WEAK_BREAK = /\band\b|,/gi;

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Case matters, so ordinary words are not taken for opponents ("a wild win" is not the Wild, "no" is not NO).
// Full name or city, capitalized as ESPN writes it: names the game, so it can pick out a single game.
// Nickname (capitalized) or abbreviation (UPPERCASE, whole token): ties a score to a game, but is too loose to
// pick out a single one.
const hasToken = (text, word) => word.length >= 2 && new RegExp(`\\b${escapeRe(word)}\\b`).test(text);
function nameParts(g) {
  const full = String(g.opponent || "").trim();
  const words = full.split(/\s+/).filter(Boolean);
  const strong = [full];
  const weak = [];
  if (words.length > 1) {
    strong.push(words.slice(0, -1).join(" "));
    weak.push(words.at(-1));
  }
  const abbr = String(g.oppAbbr || "");
  if (abbr && abbr === abbr.toUpperCase()) weak.push(abbr);
  return { strong: strong.filter(n => n.length >= 3), weak: weak.filter(n => n.length >= 2) };
}
const namesGame = (ctx, g) => nameParts(g).strong.some(n => hasToken(ctx, n));
const hintsGame = (ctx, g) => nameParts(g).weak.some(n => hasToken(ctx, n));

/** Finished games that have a score. */
export function scoredGames(games) {
  return (games || []).filter(g => g && g.completed && g.teamScore != null && g.oppScore != null);
}

const outcome = g => (g.teamScore > g.oppScore ? "W" : g.teamScore < g.oppScore ? "L" : "T");

// "4-8", "4-8-1", "3rd, 10-7": every adjacent pair in the facts that is not a game (record, standing)
function knownPairs(known) {
  const set = new Set();
  for (const k of known || []) {
    const n = String(k ?? "").match(/\d+/g) || [];
    for (let i = 0; i + 1 < n.length; i++) set.add(`${n[i]}-${n[i + 1]}`);
  }
  return set;
}

// Where the clause of one number pair ends and the next begins: the text between two pairs is split at a clause
// break ("but", "then", ";", a comma, "and"), or in the middle when there is none. { before, after } are text positions.
function breakBetween(sentence, from, to) {
  const gap = sentence.slice(from, to);
  const strong = gap.match(STRONG_BREAK);
  if (strong) return { before: from + strong.index, after: from + strong.index + strong[0].length };
  const weak = [...gap.matchAll(WEAK_BREAK)].at(-1);
  if (weak) return { before: from + weak.index, after: from + weak.index + weak[0].length };
  const mid = from + Math.floor(gap.length / 2);
  return { before: mid, after: mid };
}

// Checks every number pair in one sentence. Returns { ok, kept }: kept is what is left of the sentence when its
// first bad score is in a later clause ("…a 39-38 win over Dallas, but then lost 39-38 to Arizona" keeps the
// first half); "" when nothing can be kept.
function checkSentence(sentence, games, known) {
  const text = String(sentence ?? "");
  const pairs = [...text.matchAll(PAIR)]
    .filter(m => !AFTER_DIGIT_OR_DASH.test(text.slice(0, m.index)))
    .map(m => ({
      a: Number(m[1]),
      b: Number(m[2]),
      start: m.index,
      end: m.index + m[0].length,
    }));
  const list = scoredGames(games);
  // Nothing to compare with (no finished games with scores): the recap can't be judged, so it is left alone
  if (!pairs.length || !list.length) return { ok: true, kept: text };
  const skip = knownPairs(known);
  const breaks = pairs.slice(1).map((p, i) => breakBetween(text, pairs[i].end, p.start));
  const good = pairs.map((p, i) => {
    if (skip.has(`${p.a}-${p.b}`)) return true; // a record or other value from the facts
    const ctx = text.slice(i ? breaks[i - 1].after : 0, i < breaks.length ? breaks[i].before : text.length);
    const win = WIN.test(ctx);
    const loss = LOSS.test(ctx);
    const draw = DRAW.test(ctx);
    const named = list.filter(g => namesGame(ctx, g)); // only these narrow the check to one game
    const tied = named.length > 0 || list.some(g => hintsGame(ctx, g));
    if (!tied && !win && !loss && !draw) return true; // not tied to a game: not a game score
    return list.some(g => {
      if (g.teamScore !== p.a || g.oppScore !== p.b) return false; // team score first
      if (named.length && !named.includes(g)) return false; // right numbers, wrong opponent
      const o = outcome(g);
      if (win && !loss && !draw && o !== "W") return false;
      if (loss && !win && !draw && o !== "L") return false;
      if (draw && !win && !loss && o !== "T") return false;
      return true;
    });
  });
  const bad = good.indexOf(false);
  if (bad < 0) return { ok: true, kept: text };
  if (bad === 0) return { ok: false, kept: "" };
  const head = text.slice(0, breaks[bad - 1].before).replace(/[\s,;:]+$/, "");
  return { ok: false, kept: head ? `${head}.` : "" };
}

// Split after . ! ? when a capital letter, quote or bracket follows (no lookbehind, see PAIR)
const SENTENCE_BREAK = /[.!?]\s+(?=[A-Z"'(])/g;
function sentences(text) {
  const s = String(text ?? "");
  const out = [];
  let from = 0;
  for (const m of s.matchAll(SENTENCE_BREAK)) {
    out.push(s.slice(from, m.index + 1));
    from = m.index + m[0].length;
  }
  out.push(s.slice(from));
  return out;
}

/** True when every game score in this sentence matches a known game, team score first. */
export const sentenceScoresOk = (sentence, games, known = []) => checkSentence(sentence, games, known).ok;

/** True when every sentence in the text passes. */
export const recapScoresOk = (text, games, known = []) => sentences(text).every(s => sentenceScoresOk(s, games, known));

/** The text with each wrong score cut out: the sentence (or the last clause of it) that has the wrong score goes. */
export function dropBadScoreSentences(text, games, known = []) {
  return sentences(text)
    .map(s => checkSentence(s, games, known).kept)
    .filter(Boolean)
    .join(" ")
    .trim();
}

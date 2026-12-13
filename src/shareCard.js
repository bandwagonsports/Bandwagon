// The share picture: what goes on it (cardModel) and how it is drawn (drawCard, on a canvas, on the phone).
// It is built only from the team, its public scores and the recap already on screen. It never reads saved
// data (no check-in streak, no other teams), and drawing makes no network request.
import { C, badgeLetters, teamAccent, washFor } from "./theme.js";
import { sportLabel, isSoccer } from "./data.js";
import { gameWhen, resultLetter } from "./utils.js";
import { SITE_URL } from "./share.js";
import { recapScoresOk } from "../api/_scorecheck.js";

export const CARD_W = 1080;
export const CARD_H = 1350;

const HEAD = '"Barlow Condensed", sans-serif';
const BODY = "Barlow, sans-serif";
const FONT_SPECS = ["900 40px 'Barlow Condensed'", "800 40px 'Barlow Condensed'", "400 40px Barlow", "600 40px Barlow"];

const isHex = c => /^#[0-9a-f]{6}$/i.test(String(c));
const squash = s =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();

/** Preseason games never count toward a run (ESPN marks them; older saved copies have no mark = not preseason). */
export const isPreseason = g => g?.preseason === true;

const RUN_VERB = { W: "Won", L: "Lost", D: "Drew", T: "Tied" };

/**
 * The team's current run: "Won 3 straight", "Lost 2 straight", "Won last game". Null when there isn't one.
 * Counts finished games with a result (not canceled, live or preseason), all competitions. A different
 * result ends the run, and the run has to include the latest game (`lastGame`) or it isn't shown.
 * Soccer adds "(all competitions)": cup games count here, but the record shown is league-only.
 */
export function winLossRun(games, lastGame, sport) {
  const counted = (games || [])
    .filter(g => g && g.completed && g.result && !g.canceled && !g.live && !isPreseason(g))
    .sort((a, b) => new Date(gameWhen(a)) - new Date(gameWhen(b)));
  const last = counted.at(-1);
  if (!last || !lastGame || String(last.id) !== String(lastGame.id)) return null;
  let n = 0;
  for (let i = counted.length - 1; i >= 0 && counted[i].result === last.result; i--) n++;
  const verb = RUN_VERB[resultLetter(last.result, sport)] || null;
  if (!verb) return null;
  if (n === 1) return `${verb} last game`;
  return `${verb} ${n} straight${isSoccer(sport) ? " (all competitions)" : ""}`;
}

const WORD = { W: "WIN", L: "LOSS", D: "DRAW", T: "TIE" };
const LETTER_COLOR = { W: C.green, L: C.redText, D: C.gold, T: C.gold };

const dateLabel = (g, now) => {
  const d = new Date(gameWhen(g));
  if (isNaN(d)) return "";
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
};

/** Everything that will be written on the picture, as plain text. Null when there is nothing to share. */
export function cardModel(team, sport, scores, recap, now = new Date()) {
  const said = squash(recap);
  if (!team || !said) return null;
  // The recap goes on the picture only if every game score in it matches the team's real results, team score
  // first. A picture is saved and shared for good, so a recap with a wrong score is left off, not corrected.
  const recapDropped = !recapScoresOk(said, scores?.games, [scores?.record, scores?.standing]);
  const text = recapDropped ? "" : said;
  const g = scores?.lastGame;
  const letter = g && g.teamScore != null ? resultLetter(g.result, sport) : "";
  const result = WORD[letter]
    ? {
        word: WORD[letter],
        color: LETTER_COLOR[letter],
        line: `${g.teamScore}–${g.oppScore} ${g.homeAway === "home" ? "vs" : "@"} ${g.oppAbbr}`,
        date: dateLabel(g, now),
      }
    : null;
  const run = result ? winLossRun(scores.games, g, sport) : null;
  const record = scores?.record ? `${squash(scores.recordLabel) || "Record"}: ${squash(scores.record)}` : null;
  const name = squash(team.full || team.name);
  const model = {
    name,
    abbr: squash(team.abbr || team.name.substring(0, 3)).toUpperCase(),
    league: sportLabel(sport),
    color: isHex(team.color) ? team.color : "#3a4450",
    accent: isHex(team.accent) ? team.accent : "#ffffff",
    result,
    run,
    record,
    recap: text,
    recapDropped,
    notice: `${text ? "AI-written recap · " : ""}Not affiliated with any team or league`,
    site: SITE_URL.replace(/^https?:\/\/(www\.)?/, ""),
  };
  model.alt = [
    `Share picture for ${name}.`,
    result && `${result.word} ${result.line}, ${result.date}.`,
    run && `${run}.`,
    record && `${record}.`,
    text && `Recap: ${text}`,
    `${model.notice}. ${model.site}`,
  ]
    .filter(Boolean)
    .join(" ");
  return model;
}

/** "bandwagon-eagles.png": letters and digits only, nothing else about the team or the person. */
export function cardFileName(team) {
  const slug = String(team?.name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
  return `bandwagon-${slug || "team"}.png`;
}

// ── Drawing ───────────────────────────────────────────────────────────────
const MARGIN = 72;
const BAND_H = 300;
const FOOT_Y = 1170;
// Text that sits on the team-colored band must stay readable whatever the team color: the band's strength
// is the strongest one at which all three keep 4.5:1 (flat fill, so this is exactly what is on the picture).
const BAND_STEPS = ["aa", "99", "88", "77", "66", "55", "44", "33", "22", "11"];
const BAND_CHECKS = [C.cream, C.dusty, C.gold].map(fg => ({ fg, min: 4.5, reach: 1 }));
export const bandAlpha = color => washFor(color, { base: C.bgCard, steps: BAND_STEPS, checks: BAND_CHECKS });

function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Draws the picture on a 2d canvas context (1080 x 1350). */
export function drawCard(ctx, m) {
  const W = CARD_W;
  const text = (s, x, y, font, fill, align = "left") => {
    ctx.font = font;
    ctx.fillStyle = fill;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(s, x, y);
  };

  // Surfaces: card, team band, accent line, footer strip
  ctx.fillStyle = C.bgCard;
  ctx.fillRect(0, 0, W, CARD_H);
  ctx.fillStyle = m.color + bandAlpha(m.color);
  ctx.fillRect(0, 0, W, BAND_H);
  ctx.fillStyle = teamAccent(m.color, m.accent);
  ctx.fillRect(0, BAND_H, W, 10);
  ctx.fillStyle = C.bgDeep;
  ctx.fillRect(0, FOOT_Y, W, CARD_H - FOOT_Y);

  // Letter badge (no logos) and name, the name shrinking to fit
  ctx.fillStyle = m.color;
  ctx.beginPath();
  ctx.arc(MARGIN + 84, 150, 84, 0, Math.PI * 2);
  ctx.fill();
  text(
    m.abbr,
    MARGIN + 84,
    150 + 20,
    `900 ${m.abbr.length > 3 ? 48 : 58}px ${HEAD}`,
    badgeLetters(m.color, m.accent),
    "center",
  );
  const nameX = MARGIN + 84 * 2 + 36;
  let size = 84;
  ctx.font = `900 ${size}px ${HEAD}`;
  while (size > 44 && ctx.measureText(m.name).width > W - nameX - MARGIN) ctx.font = `900 ${(size -= 4)}px ${HEAD}`;
  let name = m.name;
  while (name.length > 1 && ctx.measureText(name).width > W - nameX - MARGIN) name = name.slice(0, -1).trimEnd();
  text(name === m.name ? name : name + "…", nameX, 150, `900 ${size}px ${HEAD}`, C.cream);
  text(m.league, nameX, 210, `600 36px ${BODY}`, C.dusty);

  // Result, run, record. With no recap the block would sit at the top over a big empty gap, so it is centered
  // between the team band and the footer instead.
  let y = BAND_H + 10;
  if (!m.recap) {
    // Height of what is drawn below (top of the big word to just under the last line), then half the spare room
    const height =
      (m.result ? 160 + 84 + (m.result.date ? 58 : 0) : 0) + (m.run ? 84 : 0) + (m.record ? (m.run ? 56 : 84) : 0) - 38;
    if (m.result || m.run || m.record) y += Math.max(0, Math.floor((FOOT_Y - y - height) / 2) - 50);
  }
  if (m.result) {
    text(m.result.word, MARGIN, (y += 160), `900 150px ${HEAD}`, m.result.color);
    text(m.result.line, MARGIN, (y += 84), `900 76px ${HEAD}`, C.cream);
    if (m.result.date) text(m.result.date, MARGIN, (y += 58), `600 38px ${BODY}`, C.dusty);
  }
  if (m.run) text(m.run, MARGIN, (y += 84), `900 62px ${HEAD}`, C.gold);
  if (m.record) text(m.record, MARGIN, (y += m.run ? 56 : 84), `600 38px ${BODY}`, C.dusty);

  // Recap: the largest size that fits, and "…" only as a last resort. None when it was left off the picture.
  if (m.recap) drawRecap(ctx, m, text, y);

  // Footer: the disclosures live in the picture itself, because a shared image travels without its caption
  text(m.notice, MARGIN, FOOT_Y + 62, `600 29px ${BODY}`, C.dusty);
  text("BANDWAGON", MARGIN, FOOT_Y + 138, `900 46px ${HEAD}`, C.gold);
  text(m.site, W - MARGIN, FOOT_Y + 138, `600 40px ${BODY}`, C.cream, "right");
}

function drawRecap(ctx, m, text, startY) {
  const W = CARD_W;
  let y = startY;
  text("WHAT YOU MISSED", MARGIN, (y += 86), `600 30px ${BODY}`, C.dusty);
  const top = y + 24;
  const room = FOOT_Y - 30 - top;
  let chosen = null;
  for (const [px, lh] of [
    [44, 64],
    [40, 58],
    [36, 52],
    [32, 46],
  ]) {
    ctx.font = `400 ${px}px ${BODY}`;
    const lines = wrap(ctx, m.recap, W - MARGIN * 2);
    chosen = { px, lh, lines };
    if (lines.length * lh <= room) break;
  }
  const fit = Math.max(1, Math.floor(room / chosen.lh));
  let lines = chosen.lines;
  if (lines.length > fit) {
    lines = lines.slice(0, fit);
    let last = lines[fit - 1];
    ctx.font = `400 ${chosen.px}px ${BODY}`;
    while (last.length > 1 && ctx.measureText(last + "…").width > W - MARGIN * 2) last = last.slice(0, -1);
    lines[fit - 1] = last.replace(/[\s.,;:!?-]+$/, "") + "…";
  }
  lines.forEach((l, i) => text(l, MARGIN, top + chosen.lh * (i + 1) - 14, `400 ${chosen.px}px ${BODY}`, C.cream));
}

function dataUrlToFile(dataUrl, name) {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: "image/png" });
}

async function loadFonts(fonts, timeoutMs = 2000) {
  if (!fonts?.load) return;
  let timer;
  try {
    await Promise.race([
      Promise.all(FONT_SPECS.map(s => fonts.load(s))),
      new Promise(resolve => (timer = setTimeout(resolve, timeoutMs))),
    ]);
  } catch {
    /* draw with whatever fonts are available (e.g. offline) */
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Makes the picture: { dataUrl (for the preview), file (for the share menu), alt }. Throws if this device
 * can't draw, and the caller falls back to sharing text. `doc` and `fonts` are only passed in tests.
 */
export async function buildShareCard(model, team, { doc = globalThis.document, fonts = doc?.fonts } = {}) {
  await loadFonts(fonts);
  const canvas = doc.createElement("canvas");
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  drawCard(ctx, model);
  const dataUrl = canvas.toDataURL("image/png");
  if (!/^data:image\/png;base64,/.test(dataUrl)) throw new Error("no picture");
  return { dataUrl, file: dataUrlToFile(dataUrl, cardFileName(team)), alt: model.alt };
}

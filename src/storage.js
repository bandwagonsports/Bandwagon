// ─── Saved state (browser localStorage; falls back silently if unavailable) ──
// Version 2 stores each picked team with its name and colors, so the app can draw it before anything loads:
//   { v: 2, groups: ["NFL", "SOCCER"], picks: [{ sport: "NFL", id: "21", name, full, city, abbr, color, accent }], streak, lastCheckIn,
//     install? }
// `install` is the "install Bandwagon" card's memory (see src/install.js), written only once it has something to say:
//   { since: first day the app showed with a team, until: day it may show again, n: times dismissed, stop: never again }
// Version 1 (older app) stored { selSports, selTeams: { NFL: ["21"] } } and is converted on load.
import { LEGACY_TEAMS, LEAGUE_LABELS, GROUPS } from "./data.js";
import { dayKey } from "./utils.js";

const STORE_KEY = "bandwagon_v1"; // same key as before, so nobody loses their picks

export const DEFAULT_INSTALL = Object.freeze({ since: null, until: null, n: 0, stop: false });

export const EMPTY = {
  groups: [],
  picks: [],
  streak: 0,
  lastCheckIn: null,
  checkedIn: false,
  screen: "sports",
  install: DEFAULT_INSTALL,
};

const MAX_PICKS = 100; // far more than anyone picks; stops a tampered save from making a huge list
const MAX_STREAK = 100000;

const isHex = c => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
const isObj = x => !!x && typeof x === "object" && !Array.isArray(x);
const own = (obj, k) => typeof k === "string" && Object.hasOwn(obj, k); // so "constructor" etc. never count
const text = (v, max) => (typeof v === "string" || typeof v === "number" ? String(v) : "").slice(0, max);
const arr = v => (Array.isArray(v) ? v : []);

// A real calendar day, not just the right shape: "2026-13-99" and "2026-02-30" are refused
const isDay = v => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** The install card's memory, field by field; anything odd falls back to its default and touches nothing else. */
export function cleanInstall(v) {
  if (!isObj(v)) return DEFAULT_INSTALL;
  const n = Math.floor(Number(v.n));
  return {
    since: isDay(v.since) ? v.since : null,
    until: isDay(v.until) ? v.until : null,
    n: Number.isFinite(n) && n > 0 ? Math.min(n, 9) : 0,
    stop: v.stop === true,
  };
}

function cleanPick(p) {
  if (!isObj(p) || !own(LEAGUE_LABELS, p.sport) || !/^\d{1,7}$/.test(text(p.id, 8))) return null;
  const name = text(p.name, 40) || "Team";
  return {
    sport: p.sport,
    id: String(p.id),
    name,
    full: text(p.full, 60) || name.slice(0, 60),
    city: text(p.city, 40),
    abbr: (text(p.abbr, 4) || name.slice(0, 3)).slice(0, 4).toUpperCase(),
    color: isHex(p.color) ? p.color : "#3a4450",
    accent: isHex(p.accent) ? p.accent : "#ffffff",
  };
}

/** Picks saved by the first version of the app → the new shape. */
export function migrateV1(raw) {
  const sel = isObj(raw?.selTeams) ? raw.selTeams : {};
  const groups = [...new Set(arr(raw?.selSports).filter(s => own(LEGACY_TEAMS, s)))];
  const picks = [];
  groups.forEach(s =>
    arr(own(sel, s) ? sel[s] : null).forEach(id => {
      const t = LEGACY_TEAMS[s].find(x => x.id === id);
      if (!t) return;
      const national = s === "FIFA";
      picks.push(
        cleanPick({
          sport: s,
          id,
          name: t.name,
          full: national ? t.name : `${t.city} ${t.name}`,
          city: national ? "National team" : t.city,
          abbr: t.name.slice(0, 3),
          color: t.color,
          accent: t.accent,
        }),
      );
    }),
  );
  return { groups, picks };
}

const yesterday = now => {
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  return dayKey(d);
};

/**
 * The streak as it stands right now (local time). Worked out from the saved count and the last check-in day,
 * so it stays right when the app is left open past midnight, not just when it's opened:
 *  - checked in today: { streak, checkedIn: true }
 *  - checked in yesterday (or never): the streak is still alive, waiting for today's check-in
 *  - last check-in before yesterday: a day was missed, so the streak is back to 0
 */
export function streakToday(streak, lastCheckIn, now = new Date()) {
  if (lastCheckIn === dayKey(now)) return { streak, checkedIn: true };
  if (!lastCheckIn || lastCheckIn === yesterday(now)) return { streak, checkedIn: false };
  return { streak: 0, checkedIn: false };
}

/** The streak after checking in now. Checking in twice on one day changes nothing. */
export function streakAfterCheckIn(streak, lastCheckIn, now = new Date()) {
  const s = streakToday(streak, lastCheckIn, now);
  return s.checkedIn ? s.streak : Math.min(s.streak + 1, MAX_STREAK);
}

/**
 * Reads the saved state, checking every field. Anything corrupt or tampered with (bad JSON, wrong types,
 * unknown leagues, odd dates) is dropped field by field, keeping whatever is still valid; nothing here can
 * throw into the app. If the whole thing is unreadable the app simply starts fresh.
 */
export function loadSaved() {
  try {
    let raw;
    try {
      raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    } catch {
      raw = null;
    }
    if (!isObj(raw)) raw = {};
    const validGroups = GROUPS.map(g => g.id);
    let groups, picks;
    if (raw.v === 2) {
      groups = [...new Set(arr(raw.groups).filter(g => validGroups.includes(g)))];
      const seen = new Set();
      picks = arr(raw.picks)
        .slice(0, MAX_PICKS)
        .map(cleanPick)
        .filter(p => p && !seen.has(p.sport + p.id) && seen.add(p.sport + p.id));
    } else {
      ({ groups, picks } = migrateV1(raw));
    }
    const n = Number(raw.streak);
    const saved = Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), MAX_STREAK) : 0;
    const last =
      typeof raw.lastCheckIn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastCheckIn) ? raw.lastCheckIn : null;
    const { streak, checkedIn } = streakToday(saved, last);
    const install = cleanInstall(raw.install);
    return { groups, picks, streak, lastCheckIn: last, checkedIn, screen: picks.length ? "app" : "sports", install };
  } catch {
    return EMPTY;
  }
}

export function saveState({ groups, picks, streak, lastCheckIn, install = DEFAULT_INSTALL }) {
  try {
    // Nothing worth keeping (e.g. right after "Clear my data"): leave no trace on the device
    if (!groups.length && !picks.length && !streak && !lastCheckIn) localStorage.removeItem(STORE_KEY);
    else {
      // `install` is left out while it is all defaults, so most saves look exactly as they did before it existed
      const clean = cleanInstall(install);
      const extra = JSON.stringify(clean) === JSON.stringify(DEFAULT_INSTALL) ? {} : { install: clean };
      localStorage.setItem(STORE_KEY, JSON.stringify({ v: 2, groups, picks, streak, lastCheckIn, ...extra }));
    }
  } catch {}
}

export function clearSaved() {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {}
  // Also the offline copies of scores and recaps kept by public/sw.js (the app's own files can stay)
  try {
    const store = globalThis.caches;
    if (store)
      return store
        .keys()
        .then(keys => Promise.all(keys.filter(k => k.startsWith("bw-api-")).map(k => store.delete(k))))
        .catch(() => {});
  } catch {}
  return Promise.resolve();
}

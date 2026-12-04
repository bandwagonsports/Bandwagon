// ─── Saved state (browser localStorage; falls back silently if unavailable) ──
// Version 2 stores each picked team with its name and colors, so the app can draw it before anything loads:
//   { v: 2, groups: ["NFL", "SOCCER"], picks: [{ sport: "NFL", id: "21", name, full, city, abbr, color, accent }], streak, lastCheckIn }
// Version 1 (older app) stored { selSports, selTeams: { NFL: ["21"] } } and is converted on load.
import { LEGACY_TEAMS, LEAGUE_LABELS, GROUPS } from "./data.js";
import { dayKey } from "./utils.js";

const STORE_KEY = "bandwagon_v1"; // same key as before, so nobody loses their picks

export const EMPTY = { groups: [], picks: [], streak: 0, lastCheckIn: null, checkedIn: false, screen: "sports" };

const isHex = c => /^#[0-9a-f]{6}$/i.test(c || "");

function cleanPick(p) {
  if (!p || !LEAGUE_LABELS[p.sport] || !/^\d{1,7}$/.test(String(p.id ?? ""))) return null;
  const name = String(p.name || "").slice(0, 40) || "Team";
  return {
    sport: p.sport,
    id: String(p.id),
    name,
    full: String(p.full || name).slice(0, 60),
    city: String(p.city || "").slice(0, 40),
    abbr: String(p.abbr || name.slice(0, 3)).slice(0, 4).toUpperCase(),
    color: isHex(p.color) ? p.color : "#3a4450",
    accent: isHex(p.accent) ? p.accent : "#ffffff",
  };
}

/** Picks saved by the first version of the app → the new shape. */
export function migrateV1(raw) {
  const groups = (raw.selSports || []).filter(s => LEGACY_TEAMS[s]);
  const picks = [];
  groups.forEach(s => ((raw.selTeams || {})[s] || []).forEach(id => {
    const t = LEGACY_TEAMS[s].find(x => x.id === id);
    if (!t) return;
    const national = s === "FIFA";
    picks.push(cleanPick({
      sport: s, id, name: t.name, full: national ? t.name : `${t.city} ${t.name}`,
      city: national ? "National team" : t.city, abbr: t.name.slice(0, 3), color: t.color, accent: t.accent,
    }));
  }));
  return { groups, picks };
}

export function loadSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null") || {};
    const validGroups = GROUPS.map(g => g.id);
    let groups, picks;
    if (raw.v === 2) {
      groups = (raw.groups || []).filter(g => validGroups.includes(g));
      const seen = new Set();
      picks = (raw.picks || []).map(cleanPick).filter(p => p && !seen.has(p.sport + p.id) && seen.add(p.sport + p.id));
    } else {
      ({ groups, picks } = migrateV1(raw));
    }
    let streak = Number(raw.streak) || 0;
    const last = raw.lastCheckIn || null;
    const yest = new Date(); yest.setDate(yest.getDate() - 1);
    const checkedIn = last === dayKey(new Date());
    if (last && !checkedIn && last !== dayKey(yest)) streak = 0; // missed a day
    return { groups, picks, streak, lastCheckIn: last, checkedIn, screen: picks.length ? "app" : "sports" };
  } catch {
    return EMPTY;
  }
}

export function saveState({ groups, picks, streak, lastCheckIn }) {
  try {
    // Nothing worth keeping (e.g. right after "Clear my data"): leave no trace on the device
    if (!groups.length && !picks.length && !streak && !lastCheckIn) localStorage.removeItem(STORE_KEY);
    else localStorage.setItem(STORE_KEY, JSON.stringify({ v: 2, groups, picks, streak, lastCheckIn }));
  } catch {}
}

export function clearSaved() {
  try { localStorage.removeItem(STORE_KEY); } catch {}
  // Also the offline copies of scores and recaps kept by public/sw.js (the app's own files can stay)
  try {
    const store = globalThis.caches;
    if (store) return store.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("bw-api-")).map(k => store.delete(k)))).catch(() => {});
  } catch {}
  return Promise.resolve();
}

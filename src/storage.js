// ─── Saved state (browser localStorage; falls back silently if unavailable) ──
import { TEAMS } from "./data";
import { dayKey } from "./utils";

const STORE_KEY = "bandwagon_v1";

export const EMPTY = { selSports: [], selTeams: {}, streak: 0, lastCheckIn: null, checkedIn: false, screen: "sports" };

export function loadSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null") || {};
    const selSports = (raw.selSports || []).filter(s => TEAMS[s]);
    const selTeams = {};
    selSports.forEach(s => {
      selTeams[s] = ((raw.selTeams || {})[s] || []).filter(id => TEAMS[s].some(t => t.id === id));
    });
    let streak = Number(raw.streak) || 0;
    const last = raw.lastCheckIn || null;
    const yest = new Date(); yest.setDate(yest.getDate() - 1);
    const checkedIn = last === dayKey(new Date());
    if (last && !checkedIn && last !== dayKey(yest)) streak = 0; // missed a day
    const hasTeams = selSports.some(s => selTeams[s].length > 0);
    return { selSports, selTeams, streak, lastCheckIn: last, checkedIn, screen: hasTeams ? "app" : "sports" };
  } catch {
    return EMPTY;
  }
}

export function saveState({ selSports, selTeams, streak, lastCheckIn }) {
  try {
    // Nothing worth keeping (e.g. right after "Clear my data"): leave no trace on the device
    if (!selSports.length && !streak && !lastCheckIn) localStorage.removeItem(STORE_KEY);
    else localStorage.setItem(STORE_KEY, JSON.stringify({ selSports, selTeams, streak, lastCheckIn }));
  } catch {}
}

export function clearSaved() {
  try { localStorage.removeItem(STORE_KEY); } catch {}
}

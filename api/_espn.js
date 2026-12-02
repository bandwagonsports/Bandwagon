/**
 * api/_espn.js — shared ESPN helpers (no API key needed).
 * Unofficial public endpoints: site.api.espn.com
 */
import { TEAMS } from "./_teams.js";

const BASE = "https://site.api.espn.com/apis/site/v2/sports";

export const LEAGUES = {
  NFL:  "football/nfl",
  NBA:  "basketball/nba",
  MLB:  "baseball/mlb",
  NHL:  "hockey/nhl",
  FIFA: "soccer/fifa.world",
};

export function validTeam(sport, teamId) {
  return !!LEAGUES[sport] && (TEAMS[sport] || []).some(t => t.id === String(teamId));
}

export async function espn(sport, path) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(`${BASE}/${LEAGUES[sport]}${path}`, {
      signal: ctl.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`ESPN ${sport}${path} -> ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function num(s) {
  if (s == null) return null;
  const v = typeof s === "object" ? (s.value ?? s.displayValue) : s;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseEvent(ev, teamId) {
  const comp = ev?.competitions?.[0];
  if (!comp) return null;
  const list = comp.competitors || [];
  const me   = list.find(c => String(c.team?.id ?? c.id) === teamId);
  const opp  = list.find(c => c !== me);
  if (!me || !opp) return null;

  const st        = comp.status?.type || ev.status?.type || {};
  const completed = !!st.completed;
  const live      = st.state === "in";
  const teamScore = completed || live ? num(me.score)  : null;
  const oppScore  = completed || live ? num(opp.score) : null;

  let result = null;
  if (completed) {
    if (teamScore != null && oppScore != null && teamScore !== oppScore) result = teamScore > oppScore ? "W" : "L";
    else if (me.winner === true)  result = "W";
    else if (opp.winner === true) result = "L";
    else if (teamScore != null && oppScore != null) result = "T";
  }

  const oppName = opp.team?.displayName || opp.team?.name || "TBD";
  return {
    id:        ev.id,
    date:      ev.date || comp.date || null,
    homeAway:  me.homeAway || "home",
    opponent:  oppName,
    oppAbbr:   opp.team?.abbreviation || oppName.substring(0, 3).toUpperCase(),
    teamScore, oppScore, completed, live, result,
    canceled:  /POSTPONED|CANCELED|CANCELLED|SUSPENDED/i.test(st.name || ""),
  };
}

/** Schedule + record for one team. */
export async function getTeamData(sport, teamId) {
  const id = String(teamId);
  const [sched, info] = await Promise.all([
    espn(sport, `/teams/${id}/schedule`),
    espn(sport, `/teams/${id}`).catch(() => null),
  ]);

  const games = (sched.events || [])
    .map(ev => parseEvent(ev, id))
    .filter(g => g && g.date)
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  let record = info?.team?.record?.items?.[0]?.summary || sched?.team?.recordSummary || null;
  if (!record) {
    const done = games.filter(g => g.completed && g.result);
    if (done.length) {
      const w = done.filter(g => g.result === "W").length;
      const l = done.filter(g => g.result === "L").length;
      record = `${w}-${l}`;
    }
  }

  return {
    teamName: info?.team?.displayName || sched?.team?.displayName || null,
    record,
    games,
  };
}

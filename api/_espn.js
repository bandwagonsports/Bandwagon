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

/** Turns one ESPN schedule event into a simple game object from this team's point of view. */
export function parseEvent(ev, teamId) {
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
  // Round/stage, e.g. "Group Stage", "Round of 16", a playoff round. Ordinary regular-season games get null.
  const stageName = ev.seasonType?.name || null;
  const stage     = stageName && !/regular season/i.test(stageName) ? stageName : null;
  return {
    id:        ev.id,
    stage,
    date:      ev.date || comp.date || null,
    homeAway:  me.homeAway || "home",
    opponent:  oppName,
    oppAbbr:   opp.team?.abbreviation || oppName.substring(0, 3).toUpperCase(),
    teamScore, oppScore, completed, live, result,
    canceled:  /POSTPONED|CANCELED|CANCELLED|SUSPENDED/i.test(st.name || ""),
  };
}

/**
 * Counts results from completed games. Soccer uses wins-draws-losses ("2-0-3");
 * other sports use wins-losses ("10-4"), plus ties only if there are any.
 * Returns null when there are no completed games.
 */
export function recordFromGames(games, { soccer = false } = {}) {
  const done = (games || []).filter(g => g.completed && g.result);
  if (!done.length) return null;
  const w = done.filter(g => g.result === "W").length;
  const l = done.filter(g => g.result === "L").length;
  const t = done.filter(g => g.result === "T").length;
  if (soccer) return `${w}-${t}-${l}`;
  return t ? `${w}-${l}-${t}` : `${w}-${l}`;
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

  let record, recordLabel;
  if (sport === "FIFA") {
    // ESPN's own World Cup "record" only covers the group stage, so count every match we actually have
    record      = recordFromGames(games, { soccer: true });
    recordLabel = "World Cup results";
  } else {
    record      = info?.team?.record?.items?.[0]?.summary || sched?.team?.recordSummary || recordFromGames(games);
    recordLabel = "This season";
  }

  return {
    teamName: info?.team?.displayName || sched?.team?.displayName || null,
    season:   sched?.season?.displayName || null,   // e.g. "2026 FIFA World Cup", "2026-27 English Premier League"
    tournament: sport === "FIFA",                   // short competitions: the recap gets every match, not just the last 3
    record,
    recordLabel,
    games,
  };
}

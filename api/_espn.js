/**
 * api/_espn.js — shared ESPN helpers (no API key needed).
 * Unofficial public endpoints: site.api.espn.com
 * Files starting with _ are helpers, not routes.
 */

const BASE = "https://site.api.espn.com/apis/site/v2/sports";
const UCL = "soccer/uefa.champions";

/**
 * Every league the app supports. The key is the `sport` code used by the app and the API routes.
 * soccer: wins-draws-losses records, upcoming games need a second request.
 * ucl: clubs here may also play in the Champions League; those games are added to their schedule.
 * Keep in sync with LEAGUES in src/data.js.
 */
export const LEAGUES = {
  NFL: { path: "football/nfl", label: "NFL" },
  NBA: { path: "basketball/nba", label: "NBA" },
  MLB: { path: "baseball/mlb", label: "MLB" },
  NHL: { path: "hockey/nhl", label: "NHL" },
  FIFA: { path: "soccer/fifa.world", label: "World Cup", soccer: true, tournament: true },
  ENG1: { path: "soccer/eng.1", label: "Premier League", soccer: true, ucl: true },
  ESP1: { path: "soccer/esp.1", label: "La Liga", soccer: true, ucl: true },
  GER1: { path: "soccer/ger.1", label: "Bundesliga", soccer: true, ucl: true },
  ITA1: { path: "soccer/ita.1", label: "Serie A", soccer: true, ucl: true },
  FRA1: { path: "soccer/fra.1", label: "Ligue 1", soccer: true, ucl: true },
  USA1: { path: "soccer/usa.1", label: "MLS", soccer: true },
  MEX1: { path: "soccer/mex.1", label: "Liga MX", soccer: true },
  ENG2: { path: "soccer/eng.2", label: "Championship", soccer: true },
  ENG3: { path: "soccer/eng.3", label: "League One", soccer: true },
  ENG4: { path: "soccer/eng.4", label: "League Two", soccer: true },
};

/** The club leagues shown together under "Soccer" when picking teams. */
export const SOCCER_LEAGUES = ["ENG1", "ESP1", "GER1", "ITA1", "FRA1", "USA1", "MEX1", "ENG2", "ENG3", "ENG4"];

/** True only for a league code in the list above. (Own keys only, so "constructor" or "__proto__" don't count.) */
export const isLeague = code => typeof code === "string" && Object.hasOwn(LEAGUES, code);

/** ESPN team IDs are plain numbers. */
export const TEAM_ID = /^\d{1,7}$/;

async function espnPath(leaguePath, path) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(`${BASE}/${leaguePath}${path}`, {
      signal: ctl.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw Object.assign(new Error(`ESPN ${leaguePath}${path} -> ${res.status}`), { status: res.status });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function espn(sport, path) {
  return espnPath(LEAGUES[sport].path, path);
}

// ── Team lists ─────────────────────────────────────────────────────────────
const hex = (c, fallback) => (/^[0-9a-f]{6}$/i.test(c || "") ? `#${c.toLowerCase()}` : fallback);

/** One ESPN team → the small shape the app stores. */
export function toTeam(sport, t) {
  const L = LEAGUES[sport];
  return {
    sport,
    id: String(t.id),
    // US teams go by nickname ("Eagles"); soccer by their short name ("Arsenal", "Man United", "USA")
    name: (L.soccer ? t.shortDisplayName || t.displayName : t.name || t.shortDisplayName) || t.displayName || "Team",
    full: t.displayName || t.name || "",
    city: L.soccer ? (sport === "FIFA" ? "National team" : L.label) : t.location || "",
    abbr: (t.abbreviation || t.shortDisplayName || "").slice(0, 4).toUpperCase(),
    color: hex(t.color, "#3a4450"),
    accent: hex(t.alternateColor, "#ffffff"),
  };
}

// Kept in memory while the server stays warm; team lists change rarely (promotion/relegation happens once a year)
const listCache = new Map(); // sport → { at, teams, retryAt }
const listInFlight = new Map(); // sport → the one request to ESPN that everyone asking right now is waiting on
const LIST_TTL = 6 * 3600 * 1000;
const LIST_RETRY_MS = 60 * 1000; // after ESPN fails, the old list is used this long before ESPN is asked again

async function loadTeamList(sport, old) {
  try {
    const d = await espn(sport, "/teams?limit=1000");
    const teams = (d?.sports?.[0]?.leagues?.[0]?.teams || [])
      .map(x => x?.team)
      .filter(t => t?.id)
      .map(t => toTeam(sport, t))
      .sort((a, b) => a.full.localeCompare(b.full));
    if (!teams.length) throw new Error(`ESPN ${sport} team list was empty`);
    listCache.set(sport, { at: Date.now(), teams, retryAt: 0 });
    return { teams, stale: false };
  } catch (e) {
    if (!old) throw e;
    // ESPN is having trouble, but the last list we got is better than none (the teams hardly ever change)
    console.warn(`[espn] ${sport} team list unavailable, using the saved one:`, e.message);
    old.retryAt = Date.now() + LIST_RETRY_MS;
    return { teams: old.teams, stale: true };
  }
}

/**
 * The team list for a league: { teams, stale }. `stale` is true when ESPN couldn't be reached and the saved list
 * (older than its 6 hours) is being used. Everyone asking at the same moment shares one request to ESPN.
 */
export function getTeamList(sport) {
  if (!isLeague(sport)) return Promise.reject(new Error(`Unknown league ${sport}`));
  const hit = listCache.get(sport);
  const now = Date.now();
  if (hit && now - hit.at < LIST_TTL) return Promise.resolve({ teams: hit.teams, stale: false });
  if (hit && now < hit.retryAt) return Promise.resolve({ teams: hit.teams, stale: true });
  let p = listInFlight.get(sport);
  if (!p) {
    p = loadTeamList(sport, hit).finally(() => listInFlight.delete(sport)); // also cleared when it fails
    listInFlight.set(sport, p);
  }
  return p;
}

export async function getTeams(sport) {
  return (await getTeamList(sport)).teams;
}

/**
 * True only for a real team in a supported league, checked against ESPN's own team list.
 * Stops strangers from sending made-up IDs (each recap costs a Gemini call).
 * Throws if ESPN's list can't be loaded, so callers answer "try again" instead of "unknown team".
 */
export async function validTeam(sport, teamId) {
  if (!isLeague(sport) || !TEAM_ID.test(String(teamId ?? ""))) return false;
  const teams = await getTeams(sport);
  return teams.some(t => t.id === String(teamId));
}

// ── Games ──────────────────────────────────────────────────────────────────
function num(s) {
  if (s == null) return null;
  const v = typeof s === "object" ? (s.value ?? s.displayValue) : s;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Turns one ESPN schedule event into a simple game object from this team's point of view.
 * `seasonName` (e.g. "2026-27 English Premier League") lets ordinary league games be told apart from rounds.
 */
export function parseEvent(ev, teamId, { seasonName } = {}) {
  const comp = ev?.competitions?.[0];
  if (!comp) return null;
  // A list of objects, or nothing: one oddly shaped event is skipped instead of failing the whole schedule
  const list = Array.isArray(comp.competitors) ? comp.competitors.filter(c => c && typeof c === "object") : [];
  const me = list.find(c => String(c.team?.id ?? c.id) === teamId);
  const opp = list.find(c => c !== me);
  if (!me || !opp) return null;

  const st = comp.status?.type || ev.status?.type || {};
  const completed = !!st.completed;
  const live = st.state === "in";
  const teamScore = completed || live ? num(me.score) : null;
  const oppScore = completed || live ? num(opp.score) : null;

  let result = null;
  if (completed) {
    if (teamScore != null && oppScore != null && teamScore !== oppScore) result = teamScore > oppScore ? "W" : "L";
    else if (me.winner === true) result = "W";
    else if (opp.winner === true) result = "L";
    else if (teamScore != null && oppScore != null) result = "T";
  }

  const oppName = opp.team?.displayName || opp.team?.name || "TBD";
  // Round/stage, e.g. "Group Stage", "Round of 16", a playoff round. Ordinary league games get null
  // (ESPN names those "Regular Season", or for soccer leagues just the season itself).
  const stageName = ev.seasonType?.name || null;
  const stage = stageName && !/regular season/i.test(stageName) && stageName !== seasonName ? stageName : null;
  // Preseason / spring training: ESPN marks these with the season type abbreviation "pre" (NFL, NBA, NHL, MLB).
  // Soccer has no such marker. Used to keep exhibition games out of a team's win/loss run.
  const preseason = ev.seasonType?.abbreviation === "pre" || /pre-?season|spring training/i.test(stageName || "");
  return {
    id: ev.id,
    stage,
    preseason,
    competition: null,
    date: ev.date || comp.date || null,
    timeTbd: comp.timeValid === false || ev.timeValid === false, // start time not set yet (ESPN shows midnight ET)
    homeAway: me.homeAway || "home",
    opponent: oppName,
    oppAbbr: opp.team?.abbreviation || oppName.substring(0, 3).toUpperCase(),
    teamScore,
    oppScore,
    completed,
    live,
    result,
    canceled: /POSTPONED|CANCELED|CANCELLED|SUSPENDED/i.test(st.name || ""),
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

/**
 * Merges ESPN schedule responses into one date-ordered list without repeats.
 * Each source is { data, competition } — competition labels cup games (e.g. "Champions League").
 */
export function mergeSchedules(teamId, sources) {
  const seen = new Set();
  const games = [];
  sources.forEach(({ data, competition = null }) => {
    (data?.events || []).forEach(ev => {
      const g = parseEvent(ev, teamId, { seasonName: data?.season?.displayName });
      if (!g || !g.date || seen.has(g.id)) return;
      seen.add(g.id);
      if (competition) {
        g.competition = competition;
        g.stage = g.stage ? `${competition}, ${g.stage}` : competition;
      }
      games.push(g);
    });
  });
  return games.sort((a, b) => new Date(a.date) - new Date(b.date));
}

/** Schedule + record for one team. */
export async function getTeamData(sport, teamId) {
  const L = LEAGUES[sport];
  const id = String(teamId);
  const optional = p => p.catch(() => null);
  // Champions League requests: a club that isn't in the competition gets an empty list (or a 404), which is fine.
  // Any other failure (network error, timeout, bad JSON, 429, 403, 5xx) means we don't know its games there,
  // so the schedule is marked incomplete.
  let secondaryFailed = false;
  const secondary = p =>
    p.catch(e => {
      if (e?.status !== 404) secondaryFailed = true;
      return null;
    });
  const [sched, info, fixtures, uclDone, uclNext] = await Promise.all([
    espn(sport, `/teams/${id}/schedule`),
    optional(espn(sport, `/teams/${id}`)),
    // Soccer: the plain schedule only has results; upcoming matches come from ?fixture=true
    L.soccer ? optional(espn(sport, `/teams/${id}/schedule?fixture=true`)) : null,
    L.ucl ? secondary(espnPath(UCL, `/teams/${id}/schedule`)) : null,
    L.ucl ? secondary(espnPath(UCL, `/teams/${id}/schedule?fixture=true`)) : null,
  ]);

  const games = mergeSchedules(id, [
    { data: sched },
    { data: fixtures },
    { data: uclDone, competition: "Champions League" },
    { data: uclNext, competition: "Champions League" },
  ]);

  let record, recordLabel;
  if (L.tournament) {
    // ESPN's own World Cup "record" only covers the group stage, so count every match we actually have
    record = recordFromGames(games, { soccer: true });
    recordLabel = "World Cup results";
  } else if (L.soccer) {
    // League table record (wins-draws-losses); cup games aren't part of it
    record =
      info?.team?.record?.items?.[0]?.summary ||
      recordFromGames(
        games.filter(g => !g.competition),
        { soccer: true },
      );
    recordLabel = `${L.label} record`;
  } else {
    record = info?.team?.record?.items?.[0]?.summary || sched?.team?.recordSummary || recordFromGames(games);
    recordLabel = "This season";
  }

  return {
    teamName: info?.team?.displayName || sched?.team?.displayName || null,
    season: sched?.season?.displayName || null, // e.g. "2026 FIFA World Cup", "2026-27 English Premier League"
    tournament: !!L.tournament, // short competitions: the recap gets every match, not just the last 3
    soccer: !!L.soccer,
    record,
    recordLabel,
    standing: info?.team?.standingSummary || null, // e.g. "1st in English Premier League", "2nd in NFC East"
    // upcoming matches (or Champions League games) are missing, so "nothing scheduled" isn't known
    scheduleIncomplete: !!L.soccer && (!Array.isArray(fixtures?.events) || secondaryFailed),
    games,
  };
}

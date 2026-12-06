/**
 * api/teams.js — every team in a league, from ESPN, for the team picker.
 * /api/teams?sport=NFL  (or NBA, MLB, NHL, FIFA, or one soccer league code like ENG1)
 * /api/teams?sport=SOCCER  → all supported club leagues together
 * Cached a day: team lists only change between seasons.
 */
import { SOCCER_LEAGUES, getTeamList } from "./_espn.js";
import { guard, withinRate, PARAMS } from "./_guard.js";
import { checkRouteRate } from "./_limits.js";

// Exactly one param: /api/teams?sport=NFL (a league code, or SOCCER)
export const SPEC = [["sport", PARAMS.leagueOrSoccer]];

export default async function handler(req, res) {
  if (!(await withinRate(req, res, (ip, o) => checkRouteRate("teams", ip, o), { teams: [] }, SPEC))) return;
  const q = guard(req, res, SPEC, { teams: [] });
  if (!q) return;
  const { sport } = q;
  const codes = sport === "SOCCER" ? SOCCER_LEAGUES : [sport];

  const results = await Promise.allSettled(codes.map(getTeamList));
  const teams = results.flatMap(r => (r.status === "fulfilled" ? r.value.teams : []));
  const stale = results.some(r => r.status === "fulfilled" && r.value.stale);
  const failed = codes.filter((_, i) => results[i].status === "rejected");
  failed.forEach(c => console.error("[teams]", c, results[codes.indexOf(c)].reason?.message));

  if (!teams.length) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "Team list unavailable.", teams: [], failed });
  }
  // A partial list (some leagues failed) is only cached briefly so the gaps fill in soon, and marked
  // so the offline helper (public/sw.js) doesn't let it replace a full saved list
  // A list that is the expired copy (ESPN couldn't be reached) is kept just as briefly, so the fresh one replaces it soon
  res.setHeader(
    "Cache-Control",
    failed.length || stale ? "s-maxage=300" : "s-maxage=86400, stale-while-revalidate=86400",
  );
  if (failed.length) res.setHeader("X-Bandwagon-Partial", "1");
  return res.status(200).json({ teams, failed });
}

/**
 * api/check.js — one-click sanity check: can every league's team list be loaded from ESPN?
 * Visit /api/check after deploying. "badCount" should be 0.
 *
 * Abuse protection: one hit loads up to 15 ESPN team lists, so
 *  - no query params at all are accepted (so "?x=1", "?x=2"... can't each skip the cache), and
 *  - a good result is cached by the CDN for 15 minutes (a bad one for 1 minute, so a fix shows soon).
 * So strangers reloading it can make the server ask ESPN at most a few times an hour.
 */
import { LEAGUES, getTeams } from "./_espn.js";
import { guard } from "./_guard.js";

// Fewest teams we'd expect from ESPN for each league (fewer suggests ESPN changed something)
const MIN = { NFL: 32, NBA: 30, MLB: 30, NHL: 32, FIFA: 32 };

export default async function handler(req, res) {
  if (!guard(req, res, [])) return;
  const results = await Promise.all(
    Object.entries(LEAGUES).map(async ([sport, L]) => {
      try {
        const teams = await getTeams(sport);
        const want = MIN[sport] ?? 10;
        return { sport, league: L.label, teams: teams.length, ok: teams.length >= want, sample: teams[0]?.full };
      } catch (e) {
        // The details go to Vercel's logs only; visitors just see that this league's list didn't load
        console.error(`[check] ${sport}:`, e.message);
        return { sport, league: L.label, teams: 0, ok: false, error: "Team list unavailable." };
      }
    }),
  );
  const bad = results.filter(r => !r.ok);
  res.setHeader("Cache-Control", bad.length ? "s-maxage=60" : "s-maxage=900, stale-while-revalidate=300");
  return res.status(200).json({ checked: results.length, badCount: bad.length, bad, all: results });
}

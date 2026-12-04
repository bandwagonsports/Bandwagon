/**
 * api/check.js — one-click sanity check: can every league's team list be loaded from ESPN?
 * Visit /api/check after deploying. "badCount" should be 0.
 */
import { LEAGUES, getTeams } from "./_espn.js";

// Fewest teams we'd expect from ESPN for each league (fewer suggests ESPN changed something)
const MIN = { NFL: 32, NBA: 30, MLB: 30, NHL: 32, FIFA: 32 };

export default async function handler(req, res) {
  const results = await Promise.all(Object.entries(LEAGUES).map(async ([sport, L]) => {
    try {
      const teams = await getTeams(sport);
      const want = MIN[sport] ?? 10;
      return { sport, league: L.label, teams: teams.length, ok: teams.length >= want, sample: teams[0]?.full };
    } catch (e) {
      return { sport, league: L.label, teams: 0, ok: false, error: e.message };
    }
  }));
  const bad = results.filter(r => !r.ok);
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({ checked: results.length, badCount: bad.length, bad, all: results });
}

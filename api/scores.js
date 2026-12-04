/**
 * api/scores.js — record, last game, next game and full schedule for one team (ESPN)
 * Cached 5 minutes on success (ESPN is free, so a refresh can pick up new results); failures are never cached.
 */
import { validTeam, getTeamData } from "./_espn.js";
import { guard, PARAMS } from "./_guard.js";

// Exactly these params, in this order: /api/scores?teamId=21&sport=NFL
export const SPEC = [["teamId", PARAMS.teamId], ["sport", PARAMS.league]];

export default async function handler(req, res) {
  const q = guard(req, res, SPEC);
  if (!q) return;
  const { teamId, sport } = q;

  try {
    if (!(await validTeam(sport, teamId))) return res.status(400).json({ error: "Unknown team." });
    const d        = await getTeamData(sport, teamId);
    const done     = d.games.filter(g => g.completed);
    const upcoming = d.games.filter(g => !g.completed && !g.canceled);

    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=300");
    return res.status(200).json({
      teamName:    d.teamName,
      season:      d.season,
      record:      d.record,
      recordLabel: d.recordLabel,
      standing:    d.standing,
      lastGame: done.at(-1) || null,
      nextGame: upcoming[0] || null,
      games:    d.games,
    });
  } catch (err) {
    console.error("[scores]", err.message);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "Schedule unavailable." });
  }
}

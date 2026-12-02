/**
 * api/scores.js — record, last game, next game and full schedule for one team (ESPN)
 * Cached 1 hour on success; failures are never cached.
 */
import { validTeam, getTeamData } from "./_espn.js";

export default async function handler(req, res) {
  const { teamId, sport } = req.query;
  if (!validTeam(sport, teamId)) return res.status(400).json({ error: "Unknown team." });

  try {
    const d        = await getTeamData(sport, teamId);
    const done     = d.games.filter(g => g.completed);
    const upcoming = d.games.filter(g => !g.completed && !g.canceled);

    // Empty schedule (offseason / odd response): short cache so it retries soon
    res.setHeader("Cache-Control", d.games.length ? "s-maxage=3600, stale-while-revalidate=600" : "s-maxage=300");
    return res.status(200).json({
      teamName: d.teamName,
      record:   d.record,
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

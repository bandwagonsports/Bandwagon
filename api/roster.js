/**
 * api/roster.js — on-demand roster from ESPN, cached 24 hours.
 * ESPN returns either grouped athletes ({position, items:[...]}) or a flat list,
 * depending on sport. Both are handled; players are grouped by their position.
 */
import { validTeam, espn } from "./_espn.js";

export default async function handler(req, res) {
  const { teamId, sport } = req.query;
  if (!validTeam(sport, teamId)) return res.status(400).json({ error: "Unknown team.", roster: [] });

  try {
    const data = await espn(sport, `/teams/${teamId}/roster`);

    const flat = [];
    (data.athletes || []).forEach(entry => {
      if (Array.isArray(entry?.items)) flat.push(...entry.items);
      else if (entry) flat.push(entry);
    });

    const groups = new Map();
    flat.forEach(a => {
      const name = a.fullName || a.displayName;
      if (!name) return;
      const pos = a.position?.displayName || a.position?.name || a.position?.abbreviation || "Other";
      if (!groups.has(pos)) groups.set(pos, []);
      groups.get(pos).push({
        id:       a.id,
        name,
        number:   a.jersey ?? null,
        age:      a.age ?? null,
        position: a.position?.abbreviation || pos,
      });
    });

    const roster = [...groups.entries()].map(([pos, players]) => ({ pos, players }));
    res.setHeader("Cache-Control", roster.length ? "s-maxage=86400, stale-while-revalidate=3600" : "s-maxage=300");
    return res.status(200).json({ roster });
  } catch (err) {
    console.error("[roster]", err.message);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "Roster unavailable.", roster: [] });
  }
}

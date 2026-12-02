/**
 * api/check.js — one-click sanity check: does every team ID resolve to the right team on ESPN?
 * Visit /api/check after deploying. "bad" should be an empty list.
 */
import { TEAMS } from "./_teams.js";
import { espn } from "./_espn.js";

export default async function handler(req, res) {
  const jobs = [];
  Object.entries(TEAMS).forEach(([sport, list]) => list.forEach(t => {
    jobs.push(
      espn(sport, `/teams/${t.id}`)
        .then(d => {
          const espnName = d?.team?.displayName || "";
          const want = (t.match || t.name).toLowerCase();
          return { sport, id: t.id, expected: t.name, espnName, ok: espnName.toLowerCase().includes(want) };
        })
        .catch(e => ({ sport, id: t.id, expected: t.name, espnName: null, ok: false, error: e.message }))
    );
  }));

  const results = await Promise.all(jobs);
  const bad = results.filter(r => !r.ok);
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({ checked: results.length, badCount: bad.length, bad, all: results });
}

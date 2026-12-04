// Weekly Wrap: the last 7 days across your teams, built only from scores the app already has (no AI).
import { daysFrom, gameWhen, resultLetter, scoreLine } from "./utils.js";

const short = d => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

/**
 * teams: [{ key, sp, t }], scoresMap: { key: { data: { games } } }.
 * "This week" = today and the 6 days before it. "Coming up" = the next 7 days.
 */
export function weeklyWrap(teams, scoresMap, now = new Date()) {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const rows = [];
  const totals = { games: 0, W: 0, L: 0, D: 0, T: 0 };
  let best = null,
    next = null,
    upcoming = 0;
  const loading = teams.some(x => !scoresMap[x.key]?.data && !scoresMap[x.key]?.error);

  teams.forEach(x => {
    const games = (scoresMap[x.key]?.data?.games || []).filter(g => g.date && !g.canceled);
    const week = games
      .filter(g => g.completed && g.result && daysFrom(g.date, now) >= -6 && daysFrom(g.date, now) <= 0)
      .sort((a, b) => new Date(a.date) - new Date(b.date));
    week.forEach(g => {
      totals.games++;
      const r = resultLetter(g.result, x.sp); // W, L, D (soccer draw) or T
      totals[r] = (totals[r] || 0) + 1;
      const margin = g.teamScore - g.oppScore;
      if (
        g.result === "W" &&
        (!best || margin > best.margin || (margin === best.margin && new Date(g.date) > new Date(best.g.date)))
      )
        best = { x, g, margin, line: scoreLine(g, x.sp) };
    });
    games
      .filter(g => !g.completed)
      .forEach(g => {
        const n = daysFrom(gameWhen(g), now);
        if (n < 0 || n > 7) return;
        upcoming++;
        if (!next || new Date(g.date) < new Date(next.g.date)) next = { x, g };
      });
    rows.push({ x, results: week.map(g => ({ g, letter: resultLetter(g.result, x.sp) })) });
  });

  return {
    range: `${short(from)} – ${short(now)}`,
    rows, // every team, in bar order; results may be empty (didn't play)
    played: rows.filter(r => r.results.length).length,
    totals,
    best,
    next,
    upcoming,
    loading,
    summary: summaryLine(totals),
  };
}

/** "4 wins, 1 loss, 1 draw" (empty string when no games). */
export function summaryLine(t) {
  const part = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : null);
  return [part(t.W, "win", "wins"), part(t.L, "loss", "losses"), part(t.D, "draw", "draws"), part(t.T, "tie", "ties")]
    .filter(Boolean)
    .join(", ");
}

/** Text for sharing the wrap. Only results, no AI text. */
export function wrapShare(wrap) {
  const lines = wrap.rows.map(
    r => `${r.x.t.name}: ${r.results.length ? r.results.map(e => scoreLine(e.g, r.x.sp)).join(", ") : "no games"}`,
  );
  return {
    title: "My week in sports",
    text: `My week in sports (${wrap.range})\n${wrap.summary ? wrap.summary + "\n" : ""}${lines.join("\n")}\n\nCaught up on Bandwagon`,
  };
}

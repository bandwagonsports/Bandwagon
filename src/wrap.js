// Weekly Wrap: the current Tuesday-to-Monday week across your teams, built only from scores the app already
// has (no AI). One rule for every sport.
import { daysFrom, gameWhen, resultLetter, scoreLine } from "./utils.js";

const short = d => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
const byDate = (a, b) => new Date(gameWhen(a)) - new Date(gameWhen(b));

/** The week holding `now`, in local time: from Tuesday 00:00 up to (not including) the next Tuesday. */
export function wrapWindow(now) {
  const back = (now.getDay() + 5) % 7; // days since Tuesday (getDay: Sunday 0, Tuesday 2)
  const day = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back + n);
  return { start: day(0), last: day(6), end: day(7) };
}

/**
 * teams: [{ key, sp, t }], scoresMap: { key: { data: { games, scheduleIncomplete }, error } }.
 * "Coming up" = games after this week's Monday, no more than 7 days out.
 *
 * status, decided from what is scheduled in the week, never from the weekday:
 *   "loading"  a team hasn't answered yet
 *   "unknown"  a team's schedule couldn't be loaded (in full), or the week is over but a result is missing
 *   "quiet"    nothing scheduled
 *   "starting" games scheduled, none begun
 *   "progress" some begun (finished, live, or past their start time), some left
 *   "final"    none left, every result in
 */
export function weeklyWrap(teams, scoresMap, now = new Date()) {
  const { start, last, end } = wrapWindow(now);
  const rows = [];
  const totals = { games: 0, W: 0, L: 0, D: 0, T: 0 };
  let best = null,
    next = null,
    upcoming = 0,
    scheduled = 0,
    remaining = 0,
    underway = false;
  const loading = teams.some(x => !scoresMap[x.key]?.data && !scoresMap[x.key]?.error);

  teams.forEach(x => {
    const data = scoresMap[x.key]?.data;
    const games = (data?.games || []).filter(g => g.date && !g.canceled);
    const week = games
      .filter(g => {
        const when = new Date(gameWhen(g));
        return when >= start && when < end;
      })
      .sort(byDate);
    const finished = week.filter(g => g.completed && g.result);
    const left = week.filter(g => !g.completed);
    const missing = week.some(g => g.completed && !g.result); // over, but ESPN gave no result
    scheduled += week.length;
    remaining += left.length;
    if (week.some(g => g.completed || g.live || new Date(gameWhen(g)) <= now)) underway = true;

    finished.forEach(g => {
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
        const when = gameWhen(g);
        if (new Date(when) < end || daysFrom(when, now) > 7) return;
        upcoming++;
        if (!next || byDate(g, next.g) < 0) next = { x, g };
      });
    // Started on an earlier day, not live, and still not marked finished
    const overdue = left.filter(g => !g.live && daysFrom(gameWhen(g), now) < 0);
    rows.push({
      x,
      live: left.some(g => g.live),
      overdue: overdue.length > 0,
      awaiting: missing || (left.length > 0 && overdue.length === left.length), // nothing left to wait for but results
      results: finished.map(g => ({ g, letter: resultLetter(g.result, x.sp) })),
      left,
      missing,
      unavailable: !data || !!data.scheduleIncomplete,
    });
  });

  let status;
  if (loading) status = "loading";
  else if (rows.some(r => r.unavailable)) status = "unknown";
  else if (!scheduled) status = "quiet";
  else if (remaining) status = underway ? "progress" : "starting";
  else status = rows.some(r => r.missing) ? "unknown" : "final";

  return {
    range: `${short(start)} – ${short(last)}`,
    status,
    rows, // every team, in bar order; results may be empty
    played: rows.filter(r => r.results.length).length,
    remaining,
    totals,
    best,
    next,
    upcoming,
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

/** The card's big line. `multi` = following more than one team. */
export function wrapHeadline(w, multi) {
  const games = n => `${n} game${n === 1 ? "" : "s"}`;
  switch (w.status) {
    case "quiet":
      return multi ? "Quiet week. None of your teams have games." : "Quiet week. No games scheduled.";
    case "starting":
      return `Week starting. ${games(w.remaining)} to play.`;
    case "progress":
      return `${w.summary ? `${w.summary} so far.` : "Week underway."} ${games(w.remaining)} left.`;
    case "final":
      return w.summary || "Week complete.";
    default: // "unknown"
      return w.summary ? `${w.summary} so far.` : "This week isn't clear yet.";
  }
}

/** Text for sharing the wrap. Only results, no AI text. */
export function wrapShare(wrap) {
  const soFar = wrap.status === "final" ? "" : " so far";
  const lines = wrap.rows.map(r => {
    let text;
    if (r.results.length) {
      text = r.results.map(e => scoreLine(e.g, r.x.sp)).join(", ");
      // Say which team's list is short
      if (r.unavailable) text += " (schedule unavailable)";
      else if (r.missing || r.overdue) text += " (awaiting result)";
    } else if (r.live) text = "playing now";
    else if (r.unavailable) text = "schedule unavailable";
    else if (r.awaiting) text = "awaiting result";
    else text = r.left.length ? "yet to play" : "no games";
    return `${r.x.t.name}: ${text}`;
  });
  return {
    title: "My week in sports",
    text: `My week in sports${soFar} (${wrap.range})\n${wrap.summary ? wrap.summary + "\n" : ""}${lines.join("\n")}\n\nCaught up on Bandwagon`,
  };
}

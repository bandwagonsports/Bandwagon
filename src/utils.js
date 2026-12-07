// ─── Small helpers: dates, score lines ─────────────────────────────────────

// Local-time YYYY-MM-DD key (used for calendar matching and streak days)
export function dayKey(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Whole calendar days from `now` to `date` (negative = in the past). */
export function daysFrom(date, now = new Date()) {
  return Math.round((startOfDay(new Date(date)) - startOfDay(now)) / 86400000);
}

/**
 * Friendly date: "Today", "Tomorrow", "Yesterday", "Saturday" (this week ahead),
 * "3 days ago" (this past week), otherwise "Sat, Dec 6" (+ year if not this year).
 * With { time: true } adds the start time: "Tomorrow · 1:00 PM" (or "Time TBD" with { tbd: true }).
 */
export function friendlyDate(dateStr, { time = false, tbd = false, now = new Date() } = {}) {
  if (!dateStr) return "TBD";
  const d = new Date(dateStr);
  if (isNaN(d)) return "TBD";
  const n = daysFrom(d, now);
  let label;
  if (n === 0) label = "Today";
  else if (n === 1) label = "Tomorrow";
  else if (n === -1) label = "Yesterday";
  else if (n > 1 && n < 7) label = d.toLocaleDateString("en-US", { weekday: "long" });
  else if (n < -1 && n > -7) label = `${-n} days ago`;
  else
    label = d.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
    });
  if (time) label += ` · ${tbd ? "Time TBD" : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  return label;
}

/**
 * When a game is, for showing and for the calendar. ESPN dates games without a set start time
 * at midnight US Eastern, which in other time zones can fall on the day before, so those
 * (timeTbd) use noon local time on ESPN's Eastern date instead.
 */
export function gameWhen(g) {
  if (!g?.timeTbd || !g.date) return g?.date || null;
  const d = new Date(g.date);
  if (isNaN(d)) return g.date;
  const [m, day, y] = d.toLocaleDateString("en-US", { timeZone: "America/New_York" }).split("/").map(Number);
  return new Date(y, m - 1, day, 12).toISOString();
}

/** "Sunday · 4:05 PM" for a game (date + start time, or "Time TBD"). */
export function gameTime(g, now) {
  return friendlyDate(gameWhen(g), { time: true, tbd: !!g?.timeTbd, now });
}

/** "just now", "5 min ago", "2 hr ago" */
export function timeAgo(ts, now = Date.now()) {
  const min = Math.floor((now - ts) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  return `${Math.floor(min / 60)} hr ago`;
}

/** Shortest gap between two Refresh taps. Scores are cached 5 min and recaps 1 hr, so faster taps can't bring anything new. */
export const REFRESH_MIN_MS = 30 * 1000;

/** True when enough time has passed since the last refresh (`last` = its timestamp, or null for never). */
export function refreshAllowed(last, now = Date.now(), minMs = REFRESH_MIN_MS) {
  return last == null || !Number.isFinite(last) || now - last >= minMs || now < last;
}

const SOCCER = /^(FIFA|ENG\d|ESP1|GER1|ITA1|FRA1|USA1|MEX1)$/;

/** W / L, and a tie shows as "D" (draw) in soccer, "T" elsewhere. */
export const resultLetter = (r, sport) => (r === "T" && SOCCER.test(sport || "") ? "D" : r || "");

// "W 27–20 vs DAL" (pass the league code so soccer draws read "D")
export function scoreLine(g, sport) {
  if (!g) return "";
  if (g.teamScore == null) return "Upcoming";
  const r = resultLetter(g.result, sport);
  return `${r ? r + " " : ""}${g.teamScore}–${g.oppScore} ${g.homeAway === "home" ? "vs" : "@"} ${g.oppAbbr}`;
}

/** "vs Dallas Cowboys" / "@ Dallas Cowboys" */
export const matchup = g => `${g.homeAway === "home" ? "vs" : "@"} ${g.opponent}`;

/** A short note when a team has nothing scheduled (offseason, or a finished tournament). Null otherwise. */
export function seasonNote(sport, data) {
  if (!data || data.nextGame) return null;
  if (data.scheduleIncomplete) return "Schedule unavailable"; // upcoming matches didn't load
  return sport === "FIFA" ? "World Cup finished" : "Offseason · no games scheduled";
}

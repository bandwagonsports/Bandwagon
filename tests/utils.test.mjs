// Tests for src/utils.js (friendly dates, offseason note) — run with: npm run test:api
import { test } from "node:test";
import assert from "node:assert/strict";
import { friendlyDate, timeAgo, seasonNote, daysFrom, gameWhen, gameTime } from "../src/utils.js";

test("games with no start time yet show 'Time TBD' on ESPN's Eastern date", () => {
  const g = { date: "2027-01-10T05:00Z", timeTbd: true }; // midnight ET placeholder
  const when = new Date(gameWhen(g));
  assert.equal(when.getDate(), 10);
  assert.equal(when.getMonth(), 0);
  assert.equal(gameTime(g, new Date(2026, 11, 4)), "Sun, Jan 10, 2027 · Time TBD");
  assert.equal(gameWhen({ date: "2027-01-04T01:20Z" }), "2027-01-04T01:20Z"); // real times untouched
});

const NOW = new Date(2026, 11, 4, 12, 0); // Fri Dec 4, 2026, noon local time
const at = (d, h = 19, m = 30) => new Date(2026, 11, d, h, m).toISOString();

test("friendlyDate: today, tomorrow, yesterday", () => {
  assert.equal(friendlyDate(at(4), { now: NOW }), "Today");
  assert.equal(friendlyDate(at(5), { now: NOW }), "Tomorrow");
  assert.equal(friendlyDate(at(3), { now: NOW }), "Yesterday");
});

test("friendlyDate: this week ahead uses the weekday, this past week counts days", () => {
  assert.equal(friendlyDate(at(8), { now: NOW }), "Tuesday");
  assert.equal(friendlyDate(at(1), { now: NOW }), "3 days ago");
});

test("friendlyDate: further out uses the date, with the year only when it differs", () => {
  assert.equal(friendlyDate(at(20), { now: NOW }), "Sun, Dec 20");
  assert.equal(friendlyDate(new Date(2027, 0, 9, 13).toISOString(), { now: NOW }), "Sat, Jan 9, 2027");
});

test("friendlyDate: time is added on request; bad input gives TBD", () => {
  assert.equal(friendlyDate(at(5, 13, 0), { time: true, now: NOW }), "Tomorrow · 1:00 PM");
  assert.equal(friendlyDate(null), "TBD");
  assert.equal(friendlyDate("not a date"), "TBD");
});

test("daysFrom counts calendar days, not 24-hour blocks", () => {
  assert.equal(daysFrom(new Date(2026, 11, 5, 0, 30), new Date(2026, 11, 4, 23, 30)), 1);
});

test("timeAgo", () => {
  const t = Date.now();
  assert.equal(timeAgo(t - 20 * 1000, t), "just now");
  assert.equal(timeAgo(t - 5 * 60000, t), "5 min ago");
  assert.equal(timeAgo(t - 125 * 60000, t), "2 hr ago");
});

test("seasonNote: only when nothing is scheduled", () => {
  assert.equal(seasonNote("NFL", { nextGame: { opponent: "X" } }), null);
  assert.equal(seasonNote("NFL", { nextGame: null }), "Offseason · no games scheduled");
  assert.equal(seasonNote("FIFA", { nextGame: null }), "World Cup finished");
  assert.equal(seasonNote("NFL", null), null);
  assert.equal(seasonNote("ENG1", { nextGame: null, scheduleIncomplete: true }), "Schedule unavailable");
});

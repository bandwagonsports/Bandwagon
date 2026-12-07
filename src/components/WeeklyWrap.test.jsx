// The Weekly Wrap card: what it says in each state of the Tuesday-to-Monday week.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import WeeklyWrap from "./WeeklyWrap";
import { pick } from "../test/fakeApi";

// December 2026: Tue 1 ... Mon 7 is one week
const at = (d, h = 13) => new Date(2026, 11, d, h);
const team = (sport, id) => ({ key: `${sport}:${id}`, sp: sport, t: pick(sport, id) });
const eagles = team("NFL", "21");
const arsenal = team("ENG1", "359");

const game = (d, extra = {}) => ({
  id: `g${d}`,
  date: at(d).toISOString(),
  completed: false,
  homeAway: "home",
  opponent: "Next Opp",
  oppAbbr: "NXT",
  ...extra,
});
const won = d => game(d, { completed: true, result: "W", teamScore: 24, oppScore: 10 });
const has = (...games) => ({ data: { games } });

const show = (teams, scoresMap, now = at(4)) =>
  render(<WeeklyWrap teams={teams} scoresMap={scoresMap} now={now} onToast={() => {}} />);
const shown = text => screen.queryByText(text, { exact: false });

describe("WeeklyWrap", () => {
  it("loading: says so for screen readers, with no verdict", () => {
    show([eagles], {});
    expect(shown("Loading this week's games.")).toBeInTheDocument();
    expect(shown("Quiet week")).not.toBeInTheDocument();
  });

  it("week starting: counts games to play and names each team's day", () => {
    show([eagles, arsenal], { "NFL:21": has(game(6)), "ENG1:359": has(game(5)) });
    expect(shown("Week starting. 2 games to play.")).toBeInTheDocument();
    expect(shown("Plays Sunday")).toBeInTheDocument();
    expect(shown("Plays tomorrow")).toBeInTheDocument();
    // nothing after Monday, but games are left this week: no "no games" claim
    expect(shown("No games in the next 7 days.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share weekly wrap" })).not.toBeInTheDocument();
  });

  it("in progress: results so far, games left, a bye row, and sharing", () => {
    show([eagles, arsenal], { "NFL:21": has(won(3), game(7)), "ENG1:359": has(game(12)) });
    expect(shown("1 win so far. 1 game left.")).toBeInTheDocument();
    expect(shown("No games this week")).toBeInTheDocument();
    expect(shown("after Monday, within 7 days")).not.toBeInTheDocument(); // Dec 12 is 8 days out
    expect(screen.getByRole("button", { name: "Share weekly wrap" })).toBeInTheDocument();
  });

  it("live and awaiting-result rows", () => {
    show([eagles, arsenal], { "NFL:21": has(game(4, { live: true })), "ENG1:359": has(game(2)) });
    expect(shown("Live now")).toBeInTheDocument();
    expect(shown("Awaiting result")).toBeInTheDocument();
  });

  it("announces the headline in the same status region that said loading", () => {
    const { rerender } = show([eagles], {});
    const region = screen.getByRole("status");
    rerender(<WeeklyWrap teams={[eagles]} scoresMap={{ "NFL:21": has(won(3)) }} now={at(4)} onToast={() => {}} />);
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toHaveTextContent("1 win");
  });

  it("a stuck earlier game doesn't hide the team's next one", () => {
    show([eagles, arsenal], { "NFL:21": has(game(2), game(6)), "ENG1:359": has() });
    expect(shown("Plays Sunday")).toBeInTheDocument();
    expect(shown("Awaiting result")).not.toBeInTheDocument();
  });

  it("a missing result is named, with no verdict", () => {
    show([eagles, arsenal], { "NFL:21": has(game(3, { completed: true, result: null })), "ENG1:359": has() });
    expect(shown("Some results are missing. Try Refresh.")).toBeInTheDocument();
    expect(shown("Result unavailable")).toBeInTheDocument();
  });

  it("one partial schedule: says so, marks that team and hides 'Coming up'", () => {
    show([eagles, arsenal], {
      "NFL:21": has(won(3), game(10)),
      "ENG1:359": { data: { games: [], scheduleIncomplete: true } },
    });
    expect(shown("Couldn't load every schedule. Try Refresh.")).toBeInTheDocument();
    expect(shown("Schedule unavailable")).toBeInTheDocument();
    expect(shown("Coming up")).not.toBeInTheDocument();
  });

  it.each([
    ["Schedule unavailable", { games: [won(3)], scheduleIncomplete: true }],
    ["Result unavailable", { games: [won(2), game(3, { completed: true, result: null })] }],
    ["Awaiting result", { games: [won(3), game(2)] }],
  ])("a team with results is marked '%s' on its own row", (note, data) => {
    show([eagles, arsenal], { "NFL:21": { data }, "ENG1:359": has(won(2)) });
    const [first, second] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent(note);
    expect(second).not.toHaveTextContent(note);
  });

  it.each([
    ["Live now", game(4, { live: true })],
    ["Result unavailable", game(3, { completed: true, result: null })],
  ])("one team with no result yet still gets its row for '%s'", (label, g) => {
    show([eagles], { "NFL:21": has(g, game(6)) });
    expect(screen.getByRole("listitem")).toHaveTextContent(label);
  });

  it("one team with nothing to report has no row", () => {
    show([eagles], { "NFL:21": has(game(6)) });
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("final: the verdict and what's coming up after Monday", () => {
    show([eagles], { "NFL:21": has(won(3), game(10)) });
    expect(screen.getByText("1 win")).toBeInTheDocument();
    expect(shown("1 game after Monday, within 7 days.")).toBeInTheDocument();
  });

  it("quiet: nothing scheduled", () => {
    show([eagles], { "NFL:21": has(game(20)) });
    expect(shown("Quiet week. No games scheduled.")).toBeInTheDocument();
    expect(shown("No games in the next 7 days.")).toBeInTheDocument();
  });

  it("schedule failed to load: says so instead of calling the week quiet", () => {
    show([eagles], { "NFL:21": { error: true } });
    expect(shown("Couldn't load the full schedule. Try Refresh.")).toBeInTheDocument();
    expect(shown("Quiet week")).not.toBeInTheDocument();
    expect(shown("No games in the next 7 days.")).not.toBeInTheDocument();
  });
});

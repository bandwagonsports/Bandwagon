// Team accent colors: contrast over the whole range of colors ESPN could send, the fallbacks for teams
// without usable colors, and where the accents are used.
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { C, teamAccent, headerWashFor, readableOn, badgeLetters } from "./theme";
import { TeamMark } from "./components/common";
import { LEGACY_TEAMS } from "./data";
import { loadSaved } from "./storage";
import { toTeam } from "../api/_espn";
import { Header } from "./components/Chrome";
import MyTeams from "./components/MyTeams";
import RosterTab from "./components/RosterTab";
import ScheduleTab from "./components/ScheduleTab";
import userEvent from "@testing-library/user-event";
import TeamHome from "./components/TeamHome";
import { installFakeApi, seedSaved, pick, freshApp, reply } from "./test/fakeApi";

// The test does its own contrast math, so a mistake in theme.js can't hide itself
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = c =>
  c
    .map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const asRgb = h => `rgb(${rgb(h).join(", ")})`;
// jsdom reports an element's color as "rgb(r, g, b)" (or the hex as written)
const hexOf = c =>
  c.startsWith("#")
    ? c
    : `#${c
        .match(/\d+/g)
        .slice(0, 3)
        .map(n => Number(n).toString(16).padStart(2, "0"))
        .join("")}`;

const STEPS = [0, 51, 102, 153, 204, 255];
const hex = v => v.toString(16).padStart(2, "0");
const GRID = STEPS.flatMap(r => STEPS.flatMap(g => STEPS.map(b => `#${hex(r)}${hex(g)}${hex(b)}`)));
const KNOWN = Object.values(LEGACY_TEAMS)
  .flat()
  .flatMap(t => [t.color, t.accent]);
const EVERY_COLOR = [...new Set([...GRID, ...KNOWN, "#3a4450", C.blue])];
const BAD = [undefined, null, "", "red", "#fff", "#12345g", "004c54"];

// Measured in Chromium (widths 320-430px, with and without a notch): how much of the header gradient's
// starting strength is left behind the team names, and behind the top of the circles' focus/selected ring.
const BEHIND_LABELS = 0.31 / 0.8;
const BEHIND_RING = 0.517 / 0.8;
const headerBehind = (color, where) => mix(rgb(C.bg), rgb(color), (parseInt(headerWashFor(color), 16) / 255) * where);

describe("contrast sweep over every team color", () => {
  it("header: both label colors stay at 4.5:1 behind the team names", () => {
    const failing = EVERY_COLOR.filter(color =>
      [C.dusty, C.gold].some(text => ratio(rgb(text), headerBehind(color, BEHIND_LABELS)) < 4.5),
    );
    expect(failing).toEqual([]);
  });

  it("header: the gold selected and focus rings stay at 3:1", () => {
    const failing = EVERY_COLOR.filter(color => ratio(rgb(C.gold), headerBehind(color, BEHIND_RING)) < 3);
    expect(failing).toEqual([]);
  });

  it("accent: 3:1 or better on every dark surface, whichever color it comes from", () => {
    const alternates = ["#ffffff", "#000000", "#ffb612", "#0b1426"];
    const failing = EVERY_COLOR.flatMap(color => alternates.map(alt => teamAccent(color, alt))).filter(accent =>
      [C.bg, C.bgCard, C.bgDeep].some(surface => ratio(rgb(accent), rgb(surface)) < 3),
    );
    expect(failing).toEqual([]);
  });

  it("team letters on their own circle stay at 4.5:1", () => {
    const failing = EVERY_COLOR.flatMap(color =>
      ["#ffffff", "#000000", "#a5acaf", color].map(alt => [color, readableOn(color, alt)]),
    ).filter(([bg, fg]) => ratio(rgb(fg), rgb(bg)) < 4.5);
    expect(failing).toEqual([]);
  });

  // Badge letters (the in-app circle and the share picture) aim for 7:1; on a mid-tone color the best of
  // black and white is used, which can't be worse than about 4.58:1.
  it("badge letters: 7:1, or the best black or white can do, never under 4.5:1", () => {
    const alternates = ["#ffffff", "#000000", "#a5acaf", "#ffb612"];
    const failing = EVERY_COLOR.flatMap(color =>
      [...alternates, color].map(alt => {
        const fg = badgeLetters(color, alt);
        const best = Math.max(ratio(rgb("#ffffff"), rgb(color)), ratio(rgb("#000000"), rgb(color)));
        const got = ratio(rgb(fg), rgb(color));
        return got >= 4.5 && got >= Math.min(7, best) - 0.001 ? null : `${color}/${alt}: ${got.toFixed(2)}`;
      }),
    ).filter(Boolean);
    expect(failing).toEqual([]);
  });

  it("the in-app team circle uses the badge letter color", () => {
    render(<TeamMark t={{ color: "#004c54", accent: "#a5acaf", abbr: "PHI", name: "Eagles" }} />);
    const mark = screen.getByText("PHI");
    expect(ratio(rgb(hexOf(mark.style.color)), rgb("#004c54"))).toBeGreaterThanOrEqual(7);
  });
});

// Every team badge uses the same 7:1 letters. Eagles colors are chosen because the plain 4.5:1 rule would
// leave their grey letters on dark teal at about 4.5:1, so these fail if a screen goes back to readableOn.
describe("the same badge letters everywhere", () => {
  const BG = "#004c54";
  const eagles = pick("NFL", "21");
  const letters = el => ratio(rgb(hexOf(el.style.color)), rgb(BG));

  it("the header team circles", () => {
    render(header({}));
    const circle = screen.getByRole("button", { name: /Eagles/ }).querySelector(".av");
    expect(letters(circle)).toBeGreaterThanOrEqual(7);
  });

  it("the Schedule team badge", () => {
    render(<ScheduleTab team={eagles} tc={BG} ta="#a5acaf" scores={{ games: [] }} now={new Date(2026, 11, 4)} />);
    expect(letters(screen.getByText(eagles.abbr))).toBeGreaterThanOrEqual(7);
  });

  it("the Roster player badge and the player card", async () => {
    const full = {
      roster: [{ pos: "Quarterbacks", players: [{ id: "1", name: "Jalen Hurts", position: "QB", number: "1" }] }],
    };
    installFakeApi({ roster: () => reply(full) });
    render(<RosterTab teamKey="NFL:21" team={eagles} sport="NFL" tc={BG} ta="#a5acaf" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Quarterbacks/ }));
    const row = await screen.findByRole("button", { name: /Jalen Hurts/ });
    expect(letters(within(row).getByText("#1"))).toBeGreaterThanOrEqual(7);
    await user.click(row);
    const dialog = await screen.findByRole("dialog");
    expect(letters(within(dialog).getAllByText("#1")[0])).toBeGreaterThanOrEqual(7);
  });
});

describe("header tint strength", () => {
  it("dark team colors keep the old strength", () => {
    for (const color of ["#000000", "#004c54", "#0b2265", "#552583", "#aa0000"])
      expect(headerWashFor(color), color).toBe("cc");
  });

  it("very light ones get a fainter tint, but not none", () => {
    for (const color of ["#ffffff", "#ffdf00"]) {
      const alpha = parseInt(headerWashFor(color), 16);
      expect(alpha, color).toBeLessThan(0xcc);
      expect(alpha, color).toBeGreaterThan(0);
    }
  });

  it("an unreadable color gets no tint", () => {
    for (const bad of BAD) expect(headerWashFor(bad), String(bad)).toBe("00");
  });
});

describe("which color the accent comes from", () => {
  it("keeps a main color that already shows up", () => {
    expect(teamAccent("#ffb612", "#000000")).toBe("#ffb612");
  });

  it("lightens a dark main color rather than switching to the alternate", () => {
    const accent = teamAccent("#0b2265", "#ffb612");
    const [r, g, b] = rgb(accent);
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
  });

  it("uses the alternate when the main color is black, white or grey", () => {
    for (const main of ["#000000", "#ffffff", "#333333"]) expect(teamAccent(main, "#ffb612"), main).toBe("#ffb612");
  });

  it("counts a pale sky blue as a hue", () => {
    expect(teamAccent("#99c5ea", "#000000")).toBe("#99c5ea");
  });

  it("falls back to the neutral token when neither color has a hue", () => {
    expect(teamAccent("#000000", "#ffffff")).toBe(C.dusty);
    expect(teamAccent("#000000", "#a5acaf")).toBe(C.dusty);
  });

  it("falls back to the neutral token for missing or malformed colors", () => {
    for (const bad of BAD) expect(teamAccent(bad, bad), String(bad)).toBe(C.dusty);
    expect(teamAccent()).toBe(C.dusty);
    expect(teamAccent(undefined, "#ffb612")).toBe("#ffb612");
  });

  it("a team ESPN sends without colors ends up neutral", () => {
    const t = toTeam("NFL", { id: 1, name: "Nobody" });
    expect(teamAccent(t.color, t.accent)).toBe(C.dusty);
  });

  it("so does a saved team whose colors are missing", () => {
    seedSaved({ picks: [{ ...pick("NFL", "21"), color: undefined, accent: "nonsense" }] });
    const [t] = loadSaved().picks;
    expect(teamAccent(t.color, t.accent)).toBe(C.dusty);
  });
});

const entry = (sport, id) => ({ sp: sport, tid: id, t: pick(sport, id), key: `${sport}:${id}` });
const header = props => (
  <Header
    tint="#004c54"
    streak={1}
    teams={[entry("NFL", "21"), entry("NFL", "12")]}
    curKey="NFL:21"
    onStreak={() => {}}
    onSettings={() => {}}
    onPick={() => {}}
    {...props}
  />
);

describe("where the accents show up", () => {
  it("the header draws the team's accent line, and a plain divider without one", () => {
    const accent = teamAccent("#004c54", "#a5acaf");
    const { unmount } = render(header({ edge: accent }));
    expect(screen.getByRole("banner").style.borderBottom).toBe(`2px solid ${asRgb(accent)}`);
    unmount();
    render(header({}));
    expect(screen.getByRole("banner").style.borderBottom).toMatch(/^1px solid/);
  });

  it("the header tint is capped for a light color", () => {
    render(header({ tint: "#ffffff" }));
    const alpha = parseInt(headerWashFor("#ffffff"), 16) / 255;
    const written = screen.getByRole("banner").getAttribute("style");
    const found = written.match(/rgba\(255, 255, 255, ([\d.]+)\)/);
    expect(Number(found?.[1])).toBeCloseTo(alpha, 2);
  });

  it("team circles that aren't selected are not dimmed", () => {
    render(header({}));
    const circle = screen.getByRole("button", { name: /Chiefs/ }).querySelector(".av");
    expect(circle.style.opacity).toBe("");
  });

  it("My Teams cards have the accent stripe, with the team named in text", () => {
    render(<MyTeams teams={[entry("NFL", "21")]} scoresMap={{}} onOpen={() => {}} now={new Date(2026, 11, 5)} />);
    const card = screen.getByRole("button", { name: /Eagles/ });
    expect(card.style.borderLeft).toBe(`4px solid ${asRgb(teamAccent("#004c54", "#a5acaf"))}`);
  });

  it("the What You Missed card has the accent border", () => {
    const view = render(
      <TeamHome team={pick("NFL", "21")} sport="NFL" tc="#004c54" scores={null} meat={null} now={new Date()} />,
    );
    const card = within(view.container).getByRole("heading", { name: "WHAT YOU MISSED" }).closest(".card");
    expect(card.style.border).toBe(`1px solid ${asRgb(teamAccent("#004c54", "#a5acaf"))}`);
  });

  it("the app gives the header the line on a team's page, not on the All view", async () => {
    const App = await freshApp();
    seedSaved({ groups: ["NFL"], picks: [pick("NFL", "21"), pick("NFL", "12")] });
    installFakeApi();
    render(<App />);
    expect(screen.getByRole("banner").style.borderBottom).toMatch(/^1px solid/);
    const circles = screen.getByRole("group", { name: "Your teams" });
    await (
      await import("@testing-library/user-event")
    ).default
      .setup()
      .click(within(circles).getByRole("button", { name: /Eagles/ }));
    expect(screen.getByRole("banner").style.borderBottom).toBe(`2px solid ${asRgb(teamAccent("#004c54", "#a5acaf"))}`);
  });
});

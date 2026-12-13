// Color guard: things that must not depend on color alone, and text that sits on a team-colored wash.
// 1. Calendar markers (WCAG 1.4.1): win, loss and upcoming differ by shape, not only by color.
// 2. The "What You Missed" title strip (WCAG 1.4.3): a light team color must not wash out its pill and score text.
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { C, washFor } from "./theme";
import ScheduleTab from "./components/ScheduleTab";
import TeamHome from "./components/TeamHome";
import { pick } from "./test/fakeApi";

// ── 1. Calendar markers ──────────────────────────────────────────────────
const at = (m, d) => new Date(2026, m, d, 12).toISOString();
const game = (id, day, extra) => ({ id, date: at(11, day), opponent: "Giants", homeAway: "home", ...extra });
const GAMES = [
  game("w", 3, { completed: true, result: "W", teamScore: 24, oppScore: 17 }),
  game("l", 4, { completed: true, result: "L", teamScore: 10, oppScore: 20 }),
  game("d", 2, { completed: true, result: "T", teamScore: 14, oppScore: 14 }),
  game("u", 8, { completed: false }),
];

async function openCalendar() {
  const view = render(
    <ScheduleTab
      team={pick("NFL", "21")}
      tc="#004c54"
      ta="#a5acaf"
      scores={{ games: GAMES, record: "1-1" }}
      scoresLoading={false}
      scoresError={false}
      now={new Date(2026, 11, 5, 12)}
    />,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: /Calendar/ }));
  return view;
}
const cell = day => screen.getByRole("button", { name: new RegExp(`^December ${day},`) });
const mark = el => el.querySelector("[data-mark]");

describe("calendar markers differ by shape, not only color", () => {
  it("each result has its own marker, and days without a game have none", async () => {
    await openCalendar();
    expect(mark(cell(3)).dataset.mark).toBe("win");
    expect(mark(cell(4)).dataset.mark).toBe("loss");
    expect(mark(cell(8)).dataset.mark).toBe("upcoming");
    expect(mark(cell(2)).dataset.mark).toBe("draw");
    expect(mark(cell(6))).toBeNull();
  });

  it("win is a check, loss is a cross, upcoming is an empty ring (no icon)", async () => {
    await openCalendar();
    const win = mark(cell(3));
    const loss = mark(cell(4));
    expect(win.querySelector("svg")).not.toBeNull();
    expect(loss.querySelector("svg")).not.toBeNull();
    expect(win.innerHTML).not.toBe(loss.innerHTML);
    expect(mark(cell(8)).querySelector("svg")).toBeNull();
    expect(mark(cell(2)).querySelector("svg")).toBeNull();
    expect(mark(cell(8)).innerHTML).not.toBe(mark(cell(2)).innerHTML);
  });

  it("markers stay hidden from screen readers (the day button already says it in words)", async () => {
    await openCalendar();
    for (const day of [2, 3, 4, 8]) expect(mark(cell(day)).closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("the legend uses the same shapes", async () => {
    await openCalendar();
    for (const [word, kind] of [
      ["Win", "win"],
      ["Loss", "loss"],
      ["Upcoming", "upcoming"],
    ]) {
      const item = screen.getByText(word, { selector: "span" }).parentElement;
      expect(item.querySelector(`[data-mark="${kind}"]`), `legend marker for ${word}`).not.toBeNull();
    }
  });
});

// ── 2. Team-color wash behind the title strip ───────────────────────────
const rgb = h => {
  h = h.replace("#", "");
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
};
const lum = c =>
  c
    .map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    })
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const over = (fg, alpha, base) => fg.map((v, i) => v * alpha + base[i] * (1 - alpha));

// Worst case is the left edge, where the wash is strongest. The pill is a solid color (red 20% over the
// card), so team color can't change its contrast; the score line sits straight on the wash.
function worstCase(color, alphaHex) {
  const a = parseInt(alphaHex, 16) / 255;
  const strip = over(rgb(color), a, rgb(C.bgCard));
  const pillBg = over(rgb(C.red), 0x33 / 255, rgb(C.bgCard));
  return { pill: ratio(rgb(C.redText), pillBg), score: ratio(rgb(C.dusty), strip) };
}

const TEAM_COLORS = {
  "gold (#FFB612)": "#FFB612",
  "light gold (#FDB927)": "#FDB927",
  "white-ish (#E0E0E0)": "#E0E0E0",
  "default blue": C.blue,
  "yellow (#FFD100)": "#FFD100",
  "teal (#004c54)": "#004c54",
  "navy (#0B2265)": "#0B2265",
  "black (#000000)": "#000000",
};

describe("washFor: the team-colored strip keeps its text readable", () => {
  for (const [name, color] of Object.entries(TEAM_COLORS)) {
    it(`${name}: pill text and score line stay at 4.5:1 or better`, () => {
      const { pill, score } = worstCase(color, washFor(color));
      expect(pill, "pill text").toBeGreaterThanOrEqual(4.5);
      expect(score, "score line").toBeGreaterThanOrEqual(4.5);
    });
  }

  it("dark team colors keep the full wash; light ones get a fainter one", () => {
    expect(washFor("#004c54")).toBe("66");
    expect(parseInt(washFor("#FFB612"), 16)).toBeLessThan(0x66);
  });

  it("an unreadable color value falls back to no wash", () => {
    expect(washFor("not-a-color")).toBe("00");
  });
});

describe("TeamHome uses it", () => {
  /** The style attribute of the strip behind the "WHAT YOU MISSED" title, for a team color. */
  const stripStyle = tc => {
    const view = render(
      <TeamHome
        team={pick("NFL", "21")}
        sport="NFL"
        tc={tc}
        scores={null}
        scoresLoading={false}
        scoresError={false}
        meat={null}
        meatLoading={false}
        onSeeTakes={() => {}}
        onToast={() => {}}
        now={new Date(2026, 11, 5, 12)}
      />,
    );
    const style = within(view.container)
      .getByRole("heading", { name: "WHAT YOU MISSED" })
      .parentElement.getAttribute("style");
    view.unmount();
    return style;
  };
  // jsdom writes the wash as rgba(r, g, b, alpha); read the alpha back
  const alpha = s => Number((s.match(/rgba\([^)]*?,\s*([\d.]+)\)/) || [])[1]);

  it("a light team color gets a fainter strip than a dark one", () => {
    const light = stripStyle("#FFB612");
    const dark = stripStyle("#004c54");
    expect(alpha(dark)).toBeCloseTo(0x66 / 255, 2);
    expect(alpha(light)).toBeLessThan(alpha(dark));
  });
});

// ── 3. Today's square in the calendar ───────────────────────────────────
describe("today's calendar square", () => {
  /** Today's cell (December 4, a loss) for a team color. */
  const todayCell = async tc => {
    const view = render(
      <ScheduleTab
        team={pick("NFL", "21")}
        tc={tc}
        ta="#000000"
        scores={{ games: GAMES, record: "1-1" }}
        now={new Date(2026, 11, 4, 12)}
      />,
    );
    const toggle = screen.queryByRole("button", { name: /Calendar/ });
    await userEvent.setup().click(toggle);
    const el = cell(4);
    const found = { background: el.style.background, border: el.style.border };
    view.unmount();
    return found;
  };
  const css = h => `rgb(${rgb(h).join(", ")})`;

  it("is the same dark surface for any team color, still outlined in gold", async () => {
    for (const tc of ["#ffffff", "#ffdf00", "#e31837", "#000000"]) {
      const { background, border } = await todayCell(tc);
      expect(background, tc).toBe(css(C.bgDeep));
      expect(border, tc).toBe(`1px solid ${css(C.gold)}`);
    }
  });

  it("keeps the day number and every result marker readable on that surface", () => {
    expect(ratio(rgb(C.gold), rgb(C.bgDeep))).toBeGreaterThanOrEqual(4.5);
    for (const marker of [C.green, C.red, C.blue, C.gold])
      expect(ratio(rgb(marker), rgb(C.bgDeep)), marker).toBeGreaterThanOrEqual(3);
  });
});

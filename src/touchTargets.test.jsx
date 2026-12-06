// Touch-target guard (DESIGN.md, "Large, close tap targets": at least 44x44px for anything tappable).
// jsdom has no layout, so this reads the sizes the code asks for: inline width/height/minHeight on the
// element, or the size set by its class in the stylesheet (CSS in theme.js).
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CSS } from "./theme";
import { Header } from "./components/Chrome";
import StreakDrawer from "./components/StreakDrawer";
import ManageTeamsSheet from "./components/ManageTeamsSheet";
import ScheduleTab from "./components/ScheduleTab";
import { pick } from "./test/fakeApi";

const MIN = 44;

/** What the stylesheet says for one class, e.g. { width: 44, minHeight: 44 }. */
function classSize(cls) {
  const rule = CSS.match(new RegExp(`\\.${cls}\\{([^}]*)\\}`));
  const px = prop => {
    const m = rule?.[1].match(new RegExp(`(?:^|;)${prop}:(\\d+)px`));
    return m ? Number(m[1]) : undefined;
  };
  return { width: px("width"), height: px("height"), minHeight: px("min-height") };
}

/** The width and height (px) a control asks for. Inline style wins over its class. */
function sizeOf(el) {
  const fromClass = el.className
    .split(/\s+/)
    .filter(Boolean)
    .map(classSize)
    .reduce((a, b) => ({ ...a, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) }), {});
  const inline = prop => (el.style[prop] ? parseFloat(el.style[prop]) : undefined);
  const width = inline("width") ?? fromClass.width ?? 0;
  const height = Math.max(inline("height") ?? fromClass.height ?? 0, inline("minHeight") ?? fromClass.minHeight ?? 0);
  return { width, height };
}

const expectTapSize = (el, { square = true } = {}) => {
  const { width, height } = sizeOf(el);
  const name = el.getAttribute("aria-label") || el.textContent;
  expect(height, `"${name}" height`).toBeGreaterThanOrEqual(MIN);
  if (square) expect(width, `"${name}" width`).toBeGreaterThanOrEqual(MIN);
};

const team = (sport, id) => {
  const t = pick(sport, id);
  return { sp: sport, tid: id, t, key: `${sport}:${id}` };
};
const noop = () => {};

describe("touch targets are at least 44px", () => {
  it("stylesheet: .icon-btn is 44x44 and .btn is at least 44 tall", () => {
    const icon = classSize("icon-btn");
    expect(icon.width).toBeGreaterThanOrEqual(MIN);
    expect(icon.height).toBeGreaterThanOrEqual(MIN);
    expect(classSize("btn").minHeight).toBeGreaterThanOrEqual(MIN);
  });

  it("header: streak and settings buttons", () => {
    render(
      <Header
        tint="#004c54"
        streak={1}
        checkedIn={false}
        bumping={false}
        streakOpen={false}
        onStreak={noop}
        onSettings={noop}
        settingsBtnRef={{ current: null }}
        teams={[team("NFL", "21")]}
        curKey="NFL:21"
        onPick={noop}
        onAdd={noop}
        onManage={noop}
      />,
    );
    expectTapSize(screen.getByRole("button", { name: "Settings" }));
    expectTapSize(screen.getByRole("button", { name: /^Streak:/ }), { square: false });
  });

  it("streak panel: close button and Check In Today", () => {
    render(
      <StreakDrawer streak={2} checkedIn={false} onCheckIn={noop} onClose={noop} returnFocusRef={{ current: null }} />,
    );
    expectTapSize(screen.getByRole("button", { name: "Close streak panel" }));
    expectTapSize(screen.getByRole("button", { name: "Check In Today" }), { square: false });
  });

  it("Your teams panel: close, move up/down, remove, Add teams, Done", () => {
    const teams = [team("NFL", "21"), team("NFL", "12"), team("NBA", "2")];
    render(
      <ManageTeamsSheet
        teams={teams}
        highlightKey={null}
        onMove={noop}
        onRemove={noop}
        onAdd={noop}
        onClose={noop}
        returnFocusRef={{ current: null }}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Your teams" });
    expectTapSize(within(dialog).getByRole("button", { name: "Close" }));
    const rowButtons = within(dialog).getAllByRole("button", { name: /^(Move .* (up|down)|Remove .*)$/ });
    expect(rowButtons).toHaveLength(9); // 3 teams x (up, down, remove)
    rowButtons.forEach(b => expectTapSize(b));
    expectTapSize(within(dialog).getByRole("button", { name: /Add teams/ }), { square: false });
    expectTapSize(within(dialog).getByRole("button", { name: "Done" }), { square: false });
  });

  it("schedule calendar: previous and next month", async () => {
    render(
      <ScheduleTab
        team={pick("NFL", "21")}
        tc="#004c54"
        ta="#a5acaf"
        scores={null}
        scoresLoading={false}
        scoresError={false}
        now={new Date(2026, 11, 5)}
      />,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: /Calendar/ }));
    expectTapSize(screen.getByRole("button", { name: "Previous month" }));
    expectTapSize(screen.getByRole("button", { name: "Next month" }));
  });
});

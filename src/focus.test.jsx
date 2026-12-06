// Keyboard focus guard (WCAG 2.2 AA 2.4.7 Focus Visible, 2.4.11 Focus Not Obscured).
// 1. The fixed bottom nav must not cover a focused control: the page keeps scroll padding for it.
// 2. The gold focus ring (3px outline + 2px offset = 5px) must not be clipped by a scrolling container.
// 3. When the content changes (tab, team), focus moves into the page instead of staying on a button that
//    sits after the content (or vanished), so the next Tab starts at the new content.
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CSS } from "./theme";
import { Header } from "./components/Chrome";
import { TeamsScreen } from "./components/Onboarding";
import { installFakeApi, seedSaved, pick, freshApp } from "./test/fakeApi";

const RING = 5; // outline 3px + offset 2px (theme.js)
const noop = () => {};

const room = (el, sides) =>
  sides.forEach(side => {
    const v = parseFloat(el.style[`padding${side}`] || "0");
    expect(v, `padding-${side.toLowerCase()} of the scrolling container`).toBeGreaterThanOrEqual(RING);
  });

describe("bottom nav does not cover focused controls", () => {
  it("keeps scroll padding at least as tall as the nav, plus the safe area", () => {
    const m = CSS.match(/html\{[^}]*scroll-padding-bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)/);
    expect(m, "html { scroll-padding-bottom: calc(Npx + env(safe-area-inset-bottom)) }").toBeTruthy();
    expect(Number(m[1])).toBeGreaterThanOrEqual(64);
  });
});

describe("focus ring is not clipped by scrolling containers", () => {
  beforeEach(() => installFakeApi());

  it("team bar in the header has room on every side", () => {
    render(
      <Header
        tint="#004c54"
        streak={0}
        checkedIn={false}
        bumping={false}
        streakOpen={false}
        onStreak={noop}
        onSettings={noop}
        settingsBtnRef={{ current: null }}
        teams={[
          { sp: "NFL", tid: "21", t: pick("NFL", "21"), key: "NFL:21" },
          { sp: "NFL", tid: "12", t: pick("NFL", "12"), key: "NFL:12" },
        ]}
        curKey="NFL:21"
        onPick={noop}
        onAdd={noop}
        onManage={noop}
      />,
    );
    room(screen.getByRole("group", { name: "Your teams" }), ["Top", "Right", "Bottom", "Left"]);
  });

  it("league chips and the team list on the team-picking screen", () => {
    const { container } = render(
      <TeamsScreen
        groups={["SOCCER"]}
        picks={[]}
        step={0}
        setStep={noop}
        onToggle={noop}
        onBack={noop}
        onDone={noop}
        canFinishEarly={false}
      />,
    );
    room(screen.getByRole("group", { name: "League" }), ["Top", "Right", "Left"]);
    const list = [...container.querySelectorAll("div")].find(d => d.style.maxHeight === "52vh");
    expect(list, "the scrolling team list").toBeTruthy();
    room(list, ["Top", "Right", "Bottom", "Left"]);
  });
});

describe("focus moves into the page when the content changes", () => {
  let App;
  beforeEach(async () => {
    installFakeApi();
    App = await freshApp();
    seedSaved({ groups: ["NFL"], picks: [pick("NFL", "21"), pick("NFL", "6")] });
  });

  it("after choosing a bottom-nav tab", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Schedule" }));
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("after opening a team from the My Teams cards", async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.click(container.querySelector("button.tcard")); // the first team's card
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("after picking a team on the Roster tab while All is selected", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Roster" }));
    expect(screen.getByRole("heading", { name: "Pick a team" })).toBeInTheDocument();
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: /Cowboys/ }));
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });
});

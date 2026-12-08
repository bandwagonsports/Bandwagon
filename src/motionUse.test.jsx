// Where the motion classes from theme.js are put to use: loading placeholders, the recap and Weekly Wrap
// reveal, the picked-team pulse and the roster arrow cross-fade. (motion.test.js checks the CSS itself.)
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi, reply, pick, freshApp } from "./test/fakeApi";
import { topLevelBlocks } from "./test/cssBlocks";
import { CSS } from "./theme";
import TeamHome from "./components/TeamHome";
import WeeklyWrap from "./components/WeeklyWrap";
import ScheduleTab, { AllSchedule } from "./components/ScheduleTab";
import WaterCoolerTab from "./components/WaterCoolerTab";
import MyTeams from "./components/MyTeams";

const never = () => new Promise(() => {});
const EAGLES = pick("NFL", "21");
const NOW = new Date(2026, 11, 4, 13);

const rules = topLevelBlocks(CSS.replace(/\/\*[\s\S]*?\*\//g, ""));
const reducedRules = rules
  .filter(r => /^@media[^{]*prefers-reduced-motion\s*:\s*reduce/.test(r.head))
  .flatMap(r => topLevelBlocks(r.body));
const bodiesOf = (list, head) => list.filter(r => r.head === head).map(r => r.body);

let App, RosterTab;
beforeEach(async () => {
  installFakeApi();
  App = await freshApp(); // also forgets team lists and rosters kept by earlier tests
  RosterTab = (await import("./components/RosterTab.jsx")).default;
});

const roster = () => render(<RosterTab teamKey="NFL:21" team={EAGLES} sport="NFL" tc="#004c54" ta="#a5acaf" />);

/** The placeholder bars are hidden from screen readers; the words are read but not shown. */
function expectPlaceholder(words) {
  const label = screen.getByText(words);
  expect(label).toHaveClass("sr-only");
  expect(label.closest("[aria-hidden]")).toBeNull();
  // this label's own bars, not just any placeholder on screen
  expect(label.nextElementSibling, words).toHaveAttribute("aria-hidden", "true");
  expect(label.nextElementSibling.querySelector(".pulse"), words).not.toBeNull();
}

async function openTeamList(user) {
  const view = render(<App />);
  await user.click(screen.getByRole("button", { name: /^NFL/ }));
  await user.click(screen.getByRole("button", { name: /^Continue/ }));
  return view;
}

describe("loading placeholders", () => {
  it("roster", () => {
    installFakeApi({ roster: never });
    roster();
    expectPlaceholder("Loading roster...");
  });

  it("team list", async () => {
    installFakeApi({ teams: never });
    await openTeamList(userEvent.setup());
    expectPlaceholder("Loading teams…");
  });

  const team = { key: "NFL:21", sp: "NFL", t: EAGLES };
  it.each([
    [
      "team Home",
      <TeamHome key="h" team={EAGLES} sport="NFL" tc="#004c54" scoresLoading meatLoading now={NOW} />,
      ["Loading recap…", "Loading next game…"],
    ],
    [
      "team schedule",
      <ScheduleTab key="s" team={EAGLES} tc="#004c54" ta="#a5acaf" scoresLoading now={NOW} />,
      ["Loading record…", "Loading schedule…"],
    ],
    ["all schedules", <AllSchedule key="a" teams={[team]} scoresMap={{}} now={NOW} />, ["Loading schedules…"]],
    [
      "Water Cooler",
      <WaterCoolerTab key="w" team={EAGLES} meatLoading />,
      ["Loading hot takes…", "Loading talking points…"],
    ],
    ["My Teams", <MyTeams key="m" teams={[team]} scoresMap={{}} now={NOW} />, ["Loading scores…"]],
  ])("%s", (_, view, labels) => {
    render(view);
    labels.forEach(expectPlaceholder);
  });
});

describe("reveal when content arrives", () => {
  const home = props => <TeamHome team={EAGLES} sport="NFL" tc="#004c54" scores={null} now={NOW} {...props} />;

  it("recap", () => {
    const { container, rerender } = render(home({ meatLoading: true }));
    expect(container.querySelector(".reveal")).toBeNull();
    rerender(home({ meat: { whatYouMissed: "The Eagles won." } }));
    expect(screen.getByText("The Eagles won.").closest(".reveal")).not.toBeNull();
  });

  it("Weekly Wrap: the headline and the list under it", () => {
    const teams = [
      { key: "NFL:21", sp: "NFL", t: EAGLES },
      { key: "ENG1:359", sp: "ENG1", t: pick("ENG1", "359") },
    ];
    const wrap = scoresMap => <WeeklyWrap teams={teams} scoresMap={scoresMap} now={NOW} onToast={() => {}} />;
    const { container, rerender } = render(wrap({}));
    expect(container.querySelector(".reveal")).toBeNull();
    rerender(wrap({ "NFL:21": { data: { games: [] } }, "ENG1:359": { data: { games: [] } } }));
    expect(screen.getByRole("status").firstChild).toHaveClass("reveal");
    expect(screen.getByRole("list").closest(".reveal")).not.toBeNull();
  });
});

describe("picked-team pulse", () => {
  const row = () => screen.getByRole("button", { name: /^Philadelphia Eagles/ });
  const check = () => [...row().querySelectorAll('[aria-hidden="true"]')].find(e => e.textContent === "✓");

  // Both names: without AnimationEvent (as in jsdom today) React listens for the prefixed one only
  const endAnimation = el => {
    fireEvent.animationEnd(el);
    fireEvent(el, new Event("webkitAnimationEnd", { bubbles: true }));
  };

  it("pulses the check mark that was just added, once", async () => {
    const user = userEvent.setup();
    await openTeamList(user);
    await screen.findByRole("button", { name: /^Philadelphia Eagles/ });
    await user.click(row());
    expect(check()).toHaveClass("pop");
    expect(bodiesOf(rules, "@keyframes pop")).toHaveLength(1); // the class is no use without its frames
    endAnimation(check());
    expect(check()).not.toHaveClass("pop");
  });

  it("does not pulse teams that were already picked when the list is redrawn", async () => {
    const user = userEvent.setup();
    await openTeamList(user);
    await screen.findByRole("button", { name: /^Philadelphia Eagles/ });
    await user.click(row());
    endAnimation(check());
    await user.type(screen.getByRole("searchbox"), "dallas"); // the Eagles row goes away
    await user.clear(screen.getByRole("searchbox")); // and comes back
    expect(check()).not.toHaveClass("pop");
  });
});

describe("roster arrow cross-fade", () => {
  it("keeps both arrows in place and shows the one that matches", async () => {
    const user = userEvent.setup();
    installFakeApi({
      roster: () =>
        reply({ roster: [{ pos: "Quarterbacks", players: [{ id: "1", name: "Jalen Hurts", position: "QB" }] }] }),
    });
    roster();
    const toggle = await screen.findByRole("button", { name: /Quarterbacks/ });
    const shown = () => [...toggle.querySelectorAll(".xfade>.on")].map(e => e.textContent);
    expect(toggle.querySelectorAll(".xfade>span")).toHaveLength(2);
    expect(shown()).toEqual(["▼"]);
    await user.click(toggle);
    expect(shown()).toEqual(["▲"]);
    // jsdom does not apply the stylesheet, so check the rules that stack the arrows and hide one
    expect(bodiesOf(rules, ".xfade")).toEqual(["display:inline-grid"]);
    expect(bodiesOf(rules, ".xfade>span")).toEqual(["grid-area:1/1;opacity:0;transition:opacity .15s ease"]);
    expect(bodiesOf(rules, ".xfade>.on")).toEqual(["opacity:1"]);
    expect(bodiesOf(reducedRules, ".xfade>span")).toEqual(["transition:opacity .15s ease!important"]);
  });
});

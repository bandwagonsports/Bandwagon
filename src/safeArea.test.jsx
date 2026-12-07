// Notched phones (index.html uses viewport-fit=cover): the setup screens and the streak panel keep clear of
// the notch, rounded edges and home bar. jsdom has no insets, so this checks what the styles ask for.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { SportsScreen, TeamsScreen } from "./components/Onboarding";
import StreakDrawer from "./components/StreakDrawer";
import { installFakeApi, seedSaved, freshApp } from "./test/fakeApi";

const noop = () => {};
const inset = side => `env(safe-area-inset-${side})`;

beforeEach(() => installFakeApi());

it("the page asks for the whole screen, so the insets are not zero", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  expect(html).toContain("viewport-fit=cover");
});

describe("setup screens", () => {
  it.each([
    ["sports", <SportsScreen key="s" groups={[]} onToggle={noop} onContinue={noop} />, "60px"],
    [
      "teams",
      <TeamsScreen
        key="t"
        groups={["NFL"]}
        picks={[]}
        step={0}
        setStep={noop}
        onToggle={noop}
        onBack={noop}
        onDone={noop}
      />,
      "48px",
    ],
  ])("%s screen keeps clear of the top and sides", (_, element, top) => {
    render(element);
    const { style } = screen.getByRole("main");
    // The old padding is the floor, so phones without a notch look the same
    expect(style.paddingTop).toBe(`max(${top}, calc(${inset("top")} + 16px))`);
    expect(style.paddingLeft).toBe(`max(22px, ${inset("left")})`);
    expect(style.paddingRight).toBe(`max(22px, ${inset("right")})`);
  });
});

describe("below the footer", () => {
  const root = () => screen.getByRole("contentinfo").parentElement;

  it("setup screens leave room for the home bar", async () => {
    const App = await freshApp();
    render(<App />);
    expect(root().style.paddingBottom).toBe(inset("bottom"));
  });

  it("the app still leaves room for the bottom nav and home bar", async () => {
    const App = await freshApp();
    seedSaved();
    render(<App />);
    expect(root().style.paddingBottom).toBe(`calc(64px + ${inset("bottom")})`);
  });
});

it("streak panel stays inside all four insets", () => {
  render(
    <StreakDrawer streak={2} checkedIn={false} onCheckIn={noop} onClose={noop} returnFocusRef={{ current: null }} />,
  );
  const { style } = screen.getByRole("dialog");
  expect(style.top).toContain(inset("top"));
  expect(style.right).toContain(inset("right"));
  expect(style.maxWidth).toContain(inset("left"));
  expect(style.maxWidth).toContain(inset("right"));
  expect(style.maxHeight).toContain(inset("top"));
  expect(style.maxHeight).toContain(inset("bottom"));
});

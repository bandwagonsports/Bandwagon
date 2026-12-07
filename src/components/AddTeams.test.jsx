// Adding teams after setup: sport picker first, one sport's list at a time, "Done" back to the app.
// (First run is covered by Onboarding.test.jsx.)
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi, reply, seedSaved, savedState, pick, freshApp } from "../test/fakeApi";

let App;
beforeEach(async () => {
  installFakeApi();
  App = await freshApp();
  seedSaved({ groups: ["NFL"], picks: [pick("NFL", "21")] });
});

const button = name => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const findButton = name => screen.findByRole("button", { name: new RegExp(`^${name}`) });
const queryButton = name => screen.queryByRole("button", { name: new RegExp(`^${name}`) });
const heading = name => screen.getByRole("heading", { level: 1, name });
const names = () => savedState().picks.map(p => p.name);

async function start() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Add teams" }));
  return user;
}

describe("Adding teams after setup", () => {
  it("opens the sport picker first, with no tick boxes or Continue", async () => {
    await start();
    expect(heading(/pick a\s*sport/i)).toBeInTheDocument();
    expect(button("NFL")).toHaveTextContent("1 picked");
    expect(button("NFL")).not.toHaveAttribute("aria-pressed");
    expect(button("NBA")).not.toHaveTextContent("picked");
    expect(queryButton("Continue")).not.toBeInTheDocument();
    expect(queryButton("Select at least one")).not.toBeInTheDocument();
  });

  it("a sport's list has one Back and one Done, and no Next Sport, Prev or step count", async () => {
    const user = await start();
    await user.click(button("NBA"));
    expect(heading(/NBA/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Back" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Done" })).toHaveLength(1);
    expect(queryButton("Next Sport")).not.toBeInTheDocument();
    expect(queryButton("Prev")).not.toBeInTheDocument();
    expect(queryButton("Let's Go")).not.toBeInTheDocument();
    expect(screen.queryByText("Sport")).not.toBeInTheDocument();
  });

  it("Back returns to the picker and keeps what was chosen", async () => {
    const user = await start();
    await user.click(button("NBA"));
    await user.click(await findButton("Boston Celtics"));
    await user.click(button("Back"));
    expect(button("NBA")).toHaveTextContent("1 picked");
    await user.click(button("NBA"));
    expect(button("Boston Celtics")).toHaveAttribute("aria-pressed", "true");
    expect(names()).toEqual(["Eagles", "Celtics"]);
  });

  it("offers Add another sport once a team is added, and Done saves them all", async () => {
    const user = await start();
    await user.click(button("NFL"));
    await findButton("Dallas Cowboys");
    expect(queryButton("Add another sport")).not.toBeInTheDocument();
    await user.click(button("Dallas Cowboys"));
    await user.click(button("Add another sport"));
    expect(heading(/pick a\s*sport/i)).toBeInTheDocument();
    await user.click(button("NBA"));
    await user.click(await findButton("Boston Celtics"));
    await user.click(screen.getByRole("button", { name: "Done" }));

    const bar = screen.getByRole("group", { name: "Your teams" });
    expect(within(bar).getByRole("button", { name: /^Celtics/ })).toBeInTheDocument();
    expect(names()).toEqual(["Eagles", "Cowboys", "Celtics"]);
    expect(savedState().groups).toEqual(["NFL", "NBA"]);
  });

  it("only looking at a sport changes nothing", async () => {
    const user = await start();
    await user.click(button("NBA"));
    await findButton("Boston Celtics");
    await user.click(button("Back"));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(savedState().groups).toEqual(["NFL"]);
    expect(names()).toEqual(["Eagles"]);
  });

  it("keeps a team whose sport was missing from the saved sports", async () => {
    seedSaved({ groups: ["NFL"], picks: [pick("NFL", "21"), pick("NFL", "6")] });
    const user = await start();
    await user.click(button("NBA"));
    await user.click(await findButton("Boston Celtics"));
    expect(savedState().groups).toEqual(["NFL", "NBA"]); // saved at once, in case the app is closed here
  });

  it("Settings opens the same flow", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Add sports & teams" }));
    expect(heading(/pick a\s*sport/i)).toBeInTheDocument();
    expect(queryButton("Continue")).not.toBeInTheDocument();
  });

  it("a team list that can't load still has Back, Done and Try again", async () => {
    installFakeApi({ teams: () => reply({ error: "x", teams: [] }, { status: 502 }) });
    const user = await start();
    await user.click(button("NHL"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the teams");
    expect(button("Back")).toBeInTheDocument();
    expect(button("Done")).toBeInTheDocument();
    expect(button("Try again")).toBeInTheDocument();
  });
});

describe("Adding teams: keyboard and screen readers", () => {
  it("moves focus to each step, back to the sport left, then to the page", async () => {
    const user = await start();
    expect(document.activeElement).toBe(heading(/pick a\s*sport/i));

    button("NBA").focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(heading(/NBA/));

    button("Back").focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(button("NBA"));

    await user.keyboard("{Enter}");
    await user.click(await findButton("Boston Celtics"));
    await user.click(button("Add another sport"));
    expect(document.activeElement).toBe(button("NBA"));

    screen.getByRole("button", { name: "Done" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("main")));
  });

  it("Back and Done are at least 44px tall", async () => {
    const user = await start();
    expect(button("Done").style.minHeight).toBe("44px");
    await user.click(button("NBA"));
    expect(button("Back").style.minHeight).toBe("44px");
  });
});

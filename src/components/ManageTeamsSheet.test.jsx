// Adding, reordering and removing teams once someone is already set up. Driven through the whole App.
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi, seedSaved, savedState, pick, freshApp } from "../test/fakeApi";

let App;
beforeEach(async () => {
  installFakeApi();
  App = await freshApp();
});

/** The team circles at the top, in order (without "All" and "Add"). */
const barTeams = () =>
  within(screen.getByRole("group", { name: "Your teams" }))
    .getAllByRole("button")
    .map(b => b.querySelector(".av-label").textContent)
    .filter(t => t !== "All" && t !== "Add");
const savedOrder = () => savedState().picks.map(p => p.name);

async function openManage(user) {
  await user.click(screen.getByRole("button", { name: "Settings" }));
  await user.click(screen.getByRole("button", { name: "Reorder or remove teams" }));
  return screen.getByRole("dialog", { name: "Your teams" });
}

const three = () =>
  seedSaved({ groups: ["NFL", "NBA"], picks: [pick("NFL", "21"), pick("NFL", "6"), pick("NBA", "2")] });

describe("Reordering", () => {
  it("moves a team up and down, and the bar and saved order follow", async () => {
    three();
    const user = userEvent.setup();
    render(<App />);
    expect(barTeams()).toEqual(["Eagles (NFL)", "Cowboys (NFL)", "Celtics (NBA)"]);

    const dialog = await openManage(user);
    await user.click(within(dialog).getByRole("button", { name: "Move Boston Celtics up" }));
    expect(barTeams()).toEqual(["Eagles (NFL)", "Celtics (NBA)", "Cowboys (NFL)"]);
    expect(savedOrder()).toEqual(["Eagles", "Celtics", "Cowboys"]);

    await user.click(within(dialog).getByRole("button", { name: "Move Philadelphia Eagles down" }));
    expect(savedOrder()).toEqual(["Celtics", "Eagles", "Cowboys"]);
  });

  it("does nothing at the ends of the list", async () => {
    three();
    const user = userEvent.setup();
    render(<App />);
    const dialog = await openManage(user);
    const up = within(dialog).getByRole("button", { name: "Move Philadelphia Eagles up" });
    const down = within(dialog).getByRole("button", { name: "Move Boston Celtics down" });
    expect(up).toHaveAttribute("aria-disabled", "true");
    expect(down).toHaveAttribute("aria-disabled", "true");
    await user.click(up);
    await user.click(down);
    expect(savedOrder()).toEqual(["Eagles", "Cowboys", "Celtics"]);
  });

  it("opens by holding a team circle", async () => {
    three();
    render(<App />);
    const circle = within(screen.getByRole("group", { name: "Your teams" })).getByRole("button", {
      name: /^Cowboys/,
    });
    fireEvent.pointerDown(circle, { button: 0, clientX: 5, clientY: 5 });
    const dialog = await screen.findByRole("dialog", { name: "Your teams" }, { timeout: 2000 });
    expect(dialog).toBeInTheDocument();
  });
});

describe("Removing", () => {
  it("removes a team everywhere", async () => {
    three();
    const user = userEvent.setup();
    render(<App />);
    const dialog = await openManage(user);
    await user.click(within(dialog).getByRole("button", { name: "Remove Dallas Cowboys" }));
    expect(within(dialog).queryByText("Dallas Cowboys")).not.toBeInTheDocument();
    expect(barTeams()).toEqual(["Eagles (NFL)", "Celtics (NBA)"]);
    expect(savedOrder()).toEqual(["Eagles", "Celtics"]);
  });

  it("won't remove the last team", async () => {
    seedSaved({ groups: ["NFL", "NBA"], picks: [pick("NFL", "21"), pick("NBA", "2")] });
    const user = userEvent.setup();
    render(<App />);
    const dialog = await openManage(user);
    await user.click(within(dialog).getByRole("button", { name: "Remove Boston Celtics" }));
    const last = within(dialog).getByRole("button", { name: "Remove Philadelphia Eagles" });
    expect(last).toHaveAttribute("aria-disabled", "true");
    expect(within(dialog).getByText(/you need at least one team/i)).toBeInTheDocument();
    await user.click(last);
    expect(savedOrder()).toEqual(["Eagles"]);
  });

  it("leaves the removed team's page if it was showing", async () => {
    three();
    const user = userEvent.setup();
    render(<App />);
    const bar = screen.getByRole("group", { name: "Your teams" });
    await user.click(within(bar).getByRole("button", { name: /^Cowboys/ }));
    expect(await screen.findByText("Cowboys won a wild one 39-38 last night.")).toBeInTheDocument();
    const dialog = await openManage(user);
    await user.click(within(dialog).getByRole("button", { name: "Remove Dallas Cowboys" }));
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    // Back on the "All" overview
    expect(screen.getByRole("heading", { name: "My Teams" })).toBeInTheDocument();
    expect(screen.queryByText("Cowboys won a wild one 39-38 last night.")).not.toBeInTheDocument();
  });
});

describe("Adding", () => {
  it("+ Add goes through the sport picker and the new team joins the end of the bar", async () => {
    three();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Add teams" }));
    // Sport first, then its list with the current picks shown as picked
    await user.click(screen.getByRole("button", { name: /^NFL/ }));
    expect(await screen.findByRole("button", { name: /^Philadelphia Eagles/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: /^Kansas City Chiefs/ }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(barTeams()).toEqual(["Eagles (NFL)", "Cowboys (NFL)", "Celtics (NBA)", "Chiefs (NFL)"]);
    expect(savedOrder()).toEqual(["Eagles", "Cowboys", "Celtics", "Chiefs"]);
  });

  it("Add teams inside the panel does the same", async () => {
    three();
    const user = userEvent.setup();
    render(<App />);
    const dialog = await openManage(user);
    await user.click(within(dialog).getByRole("button", { name: "Add teams" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const picker = screen.getByRole("heading", { name: /pick a\s*sport/i });
    expect(picker).toBeInTheDocument();
    expect(document.activeElement).toBe(picker); // the closing panel mustn't take focus back
  });
});

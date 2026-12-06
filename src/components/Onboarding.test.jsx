// First run: pick sports, pick teams (with search), land in the app. Driven through the whole App.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, within, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi, reply, savedState, freshApp } from "../test/fakeApi";

let App, api;
beforeEach(async () => {
  api = installFakeApi();
  App = await freshApp();
});

// Names start with the text we look for (the "Remove Philadelphia Eagles" chips must not match a team row)
const button = name => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const findButton = name => screen.findByRole("button", { name: new RegExp(`^${name}`) });
const queryButton = name => screen.queryByRole("button", { name: new RegExp(`^${name}`) });
const ATLETICO = "Atlético Madrid";

describe("Pick your sports", () => {
  it("starts on the sports screen and needs at least one sport", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByRole("heading", { name: /pick your\s*sports/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select at least one" })).toBeDisabled();
    // No "Done" on first run: there's nothing to go back to yet
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();

    await user.click(button("NFL"));
    expect(button("NFL")).toHaveAttribute("aria-pressed", "true");
    await user.click(button("NBA"));
    expect(screen.getByRole("button", { name: /^Continue . 2 sports$/ })).toBeEnabled();

    await user.click(button("NBA")); // untick
    expect(button("NBA")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /^Continue . 1 sport$/ })).toBeEnabled();
  });
});

describe("Pick your teams", () => {
  it("walks through each chosen sport and saves the picks in order", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(button("NFL"));
    await user.click(button("NBA"));
    await user.click(button("Continue"));

    expect(screen.getByRole("heading", { name: /NFL/ })).toBeInTheDocument();
    await user.click(await findButton("Philadelphia Eagles"));
    expect(button("Philadelphia Eagles")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("1 picked")).toBeInTheDocument();
    await user.click(button("Dallas Cowboys"));
    expect(screen.getByText("2 picked")).toBeInTheDocument();

    // A picked team can be taken off from the chips at the top
    await user.click(screen.getByRole("button", { name: "Remove Dallas Cowboys" }));
    expect(button("Dallas Cowboys")).toHaveAttribute("aria-pressed", "false");

    await user.click(button("Next Sport"));
    expect(screen.getByRole("heading", { name: /NBA/ })).toBeInTheDocument();
    await user.click(await findButton("Boston Celtics"));

    // Prev keeps what was picked
    await user.click(button("Prev"));
    expect(await findButton("Philadelphia Eagles")).toHaveAttribute("aria-pressed", "true");
    await user.click(button("Next Sport"));

    await user.click(button("Let's Go!"));

    // In the app: both teams in the bar, in the order picked
    const bar = screen.getByRole("group", { name: "Your teams" });
    const labels = within(bar)
      .getAllByRole("button")
      .map(b => b.querySelector(".av-label").textContent);
    expect(labels).toEqual(["All", "Eagles (NFL)", "Celtics (NBA)", "Add"]);
    expect(savedState()).toMatchObject({
      v: 2,
      groups: ["NFL", "NBA"],
      picks: [
        { sport: "NFL", id: "21", name: "Eagles" },
        { sport: "NBA", id: "2", name: "Celtics" },
      ],
    });
    expect(api).toHaveBeenCalledWith(
      "/api/teams?sport=NFL",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(api).toHaveBeenCalledWith(
      "/api/teams?sport=NBA",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("drops teams from a sport that was unticked before finishing", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(button("NFL"));
    await user.click(button("NBA"));
    await user.click(button("Continue"));
    await user.click(await findButton("Philadelphia Eagles"));
    await user.click(button("Next Sport"));
    await user.click(await findButton("Boston Celtics"));
    // Back to sports, untick NBA, carry on with NFL only
    await user.click(button("Back"));
    await user.click(button("NBA"));
    await user.click(button("Done"));
    expect(savedState().picks.map(p => p.name)).toEqual(["Eagles"]);
    expect(savedState().groups).toEqual(["NFL"]);
  });
});

describe("Team search", () => {
  async function openSoccer(user) {
    render(<App />);
    await user.click(button("Soccer Clubs"));
    await user.click(button("Continue"));
    await findButton("Arsenal");
  }

  it("shows one league at a time, but search looks through all of them", async () => {
    const user = userEvent.setup();
    await openSoccer(user);
    // Premier League first: the La Liga club isn't listed yet
    expect(screen.getByRole("button", { name: "Premier League" })).toHaveAttribute("aria-pressed", "true");
    expect(queryButton(ATLETICO)).not.toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: /search soccer clubs teams/i }), "madrid");
    expect(button(ATLETICO)).toBeInTheDocument();
    expect(queryButton("Arsenal")).not.toBeInTheDocument();
    // League buttons are hidden while searching
    expect(screen.queryByRole("group", { name: "League" })).not.toBeInTheDocument();
  });

  it("ignores accents and case, and matches the abbreviation too", async () => {
    const user = userEvent.setup();
    await openSoccer(user);
    const box = screen.getByRole("searchbox");
    await user.type(box, "ATLETICO");
    expect(button(ATLETICO)).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, "atm"); // Atlético's abbreviation
    expect(button(ATLETICO)).toBeInTheDocument();
    expect(queryButton("Arsenal")).not.toBeInTheDocument();
  });

  it("says so when nothing matches, and clearing the search brings the list back", async () => {
    const user = userEvent.setup();
    await openSoccer(user);
    const box = screen.getByRole("searchbox");
    await user.type(box, "zzz");
    expect(screen.getByText(/^No teams match .zzz.\.$/)).toBeInTheDocument();
    await user.clear(box);
    expect(button("Arsenal")).toBeInTheDocument();
  });

  it("can pick a team found by search", async () => {
    const user = userEvent.setup();
    await openSoccer(user);
    await user.type(screen.getByRole("searchbox"), "atl");
    await user.click(button(ATLETICO));
    expect(screen.getByRole("button", { name: `Remove ${ATLETICO}` })).toBeInTheDocument();
    await user.click(button("Let's Go!"));
    expect(savedState().picks).toEqual([expect.objectContaining({ sport: "ESP1", id: "1068" })]);
  });

  it("shows an error with Try again when the team list can't load", async () => {
    const routes = { teams: () => reply({ error: "Team list unavailable.", teams: [] }, { status: 502 }) };
    installFakeApi(routes);
    const user = userEvent.setup();
    render(<App />);
    await user.click(button("NFL"));
    await user.click(button("Continue"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the teams");

    delete routes.teams; // ESPN is back
    await user.click(button("Try again"));
    expect(await findButton("Philadelphia Eagles")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("No sport to show", () => {
  it("the team screen with no sport chosen asks for nothing (never /api/teams?sport=undefined)", async () => {
    const { TeamsScreen } = await import("./Onboarding.jsx");
    const noop = () => {};
    render(<TeamsScreen groups={[]} picks={[]} step={0} setStep={noop} onToggle={noop} onBack={noop} onDone={noop} />);
    await new Promise(r => setTimeout(r, 20)); // give any fetch a chance to start
    expect(api).not.toHaveBeenCalled();
  });
});

describe("A team list that stalls", () => {
  it("gives up when the headers arrive but the body never does, and offers Try again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      installFakeApi({
        teams: (u, init) => ({
          ...reply({ teams: [], failed: [] }),
          json: () =>
            new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))),
        }),
      });
      render(<App />);
      fireEvent.click(button("NFL"));
      fireEvent.click(button("Continue"));
      await act(async () => vi.advanceTimersByTimeAsync(20_000));
      expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the teams");
      expect(button("Try again")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

// The "install Bandwagon" card inside the whole app: the first-visit and return-visit rules, the places it
// stays away from, what it saves, and that "Clear my data" removes it.
import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi, seedSaved, savedState, freshApp } from "./test/fakeApi";
import { addDays } from "./install";
import { dayKey } from "./utils";

const today = dayKey(new Date());
const yesterday = addDays(today, -1);
const returning = { since: yesterday, until: null, n: 0, stop: false };

let App;
beforeEach(async () => {
  installFakeApi();
  App = await freshApp();
});
afterEach(() => {
  delete window.matchMedia;
});

function chromeOffers() {
  const e = new Event("beforeinstallprompt", { cancelable: true });
  e.prompt = vi.fn(async () => {});
  e.userChoice = Promise.resolve({ outcome: "accepted" });
  act(() => {
    window.dispatchEvent(e);
  });
}
// Not drawn at all (not merely hidden from screen readers while a dialog is open)
const cardDrawn = () => document.querySelector(".install");
const card = () => screen.queryByRole("region", { name: "Install Bandwagon" });

describe("install card in the app", () => {
  it("is not shown on the first visit with a team, and today is remembered as that first day", async () => {
    seedSaved();
    render(<App />);
    await screen.findByRole("main");
    chromeOffers();
    expect(card()).toBeNull();
    await waitFor(() => expect(savedState().install).toMatchObject({ since: today }));
  });

  it("is shown on a later day, on Home", async () => {
    seedSaved({ install: returning });
    render(<App />);
    await screen.findByRole("main");
    chromeOffers();
    expect(card()).toBeInTheDocument();
  });

  it("sits after the Home content in the page, so a late card never pushes the page down", async () => {
    seedSaved({ install: returning });
    render(<App />);
    const main = await screen.findByRole("main");
    chromeOffers();
    const c = card();
    expect(c).toBeInTheDocument();
    expect(main.contains(c)).toBe(true);
    expect(main.firstElementChild).not.toBe(c); // something (the Home content) comes before it
    expect(main.lastElementChild).toBe(c); // and nothing after it
  });

  it("stays away while the streak panel is open", async () => {
    seedSaved({ install: returning });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("main");
    chromeOffers();
    expect(card()).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Streak:/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(cardDrawn()).toBeNull();
  });

  it("stays away while the Your teams panel is open", async () => {
    seedSaved({ install: returning });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("main");
    chromeOffers();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Reorder or remove teams" }));
    expect(screen.getByRole("dialog", { name: "Your teams" })).toBeInTheDocument();
    expect(cardDrawn()).toBeNull();
  });

  it("is not shown while adding teams (a different screen from Home)", async () => {
    seedSaved({ install: returning });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("main");
    chromeOffers();
    await user.click(screen.getByRole("button", { name: "Add teams" }));
    await screen.findByRole("heading", { name: /pick a\s*sport/i });
    expect(card()).toBeNull();
  });

  it("is not shown in an installed app", async () => {
    window.matchMedia = q => ({ matches: q === "(display-mode: standalone)" });
    seedSaved({ install: returning });
    render(<App />);
    await screen.findByRole("main");
    chromeOffers();
    expect(card()).toBeNull();
  });

  it("is not shown on the other tabs, and goes away while Settings is open", async () => {
    seedSaved({ install: returning });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("main");
    chromeOffers();
    expect(card()).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(card()).toBeNull();
    expect(document.querySelector(".install")).toBeNull(); // not just hidden by CSS: not drawn at all
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    expect(card()).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Schedule/ }));
    expect(card()).toBeNull();
  });

  it("Not now is saved: only a first-seen day, a rest-until day, a count and a stop flag", async () => {
    seedSaved({ install: returning });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("main");
    chromeOffers();
    await user.click(screen.getByRole("button", { name: "Not now" }));
    expect(card()).toBeNull();
    await waitFor(() => expect(savedState().install.n).toBe(1));

    const saved = savedState();
    expect(Object.keys(saved).sort()).toEqual(["groups", "install", "lastCheckIn", "picks", "streak", "v"]);
    expect(Object.keys(saved.install).sort()).toEqual(["n", "since", "stop", "until"]);
    expect(saved.install).toEqual({ since: yesterday, until: addDays(today, 30), n: 1, stop: false });
    expect(saved.picks).toHaveLength(1); // everything else is untouched
  });

  it("Clear my data removes the install note along with everything else", async () => {
    seedSaved({ install: { ...returning, n: 1, until: addDays(today, 30) } });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("main");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    await user.click(screen.getByRole("button", { name: "Yes, clear it" }));
    expect(localStorage.getItem("bandwagon_v1")).toBeNull();
  });

  it("after Clear my data, a new set of picks starts the card over (nothing carried from before)", async () => {
    seedSaved({ install: { since: yesterday, until: null, n: 2, stop: true } });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("main");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    await user.click(screen.getByRole("button", { name: "Yes, clear it" }));
    // The app deletes the saved copies a second time after a short settling time (net.js SETTLE_MS); let that finish first
    await act(() => new Promise(r => setTimeout(r, 650)));
    await user.click(await screen.findByRole("button", { name: /^NFL/ }));
    await user.click(screen.getByRole("button", { name: /^Continue/ }));
    await user.click(await screen.findByRole("button", { name: /Eagles/ }));
    await user.click(screen.getByRole("button", { name: "Let's Go!" }));
    await waitFor(() => expect(savedState()?.install).toEqual({ since: today, until: null, n: 0, stop: false }));
  });
});

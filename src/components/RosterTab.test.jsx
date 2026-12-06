// Roster tab: "Try again" after a failure, and only full rosters are kept for the rest of the visit.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi, reply, pick } from "../test/fakeApi";

const EAGLES = pick("NFL", "21");
const FULL = { roster: [{ pos: "Quarterbacks", players: [{ id: "1", name: "Jalen Hurts", position: "QB" }] }] };

let RosterTab;
beforeEach(async () => {
  vi.resetModules(); // the roster memory lives in the module, so each test starts with none
  RosterTab = (await import("./RosterTab.jsx")).default;
});

const show = () => render(<RosterTab teamKey="NFL:21" team={EAGLES} sport="NFL" tc="#004c54" ta="#a5acaf" />);
const rosterCalls = api => api.mock.calls.filter(c => String(c[0]).startsWith("/api/roster")).length;

describe("Roster tab", () => {
  it("a failed load shows Try again, which loads it again", async () => {
    const user = userEvent.setup();
    let fail = true;
    const api = installFakeApi({ roster: () => (fail ? reply({ roster: [] }, { status: 502 }) : reply(FULL)) });
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load roster.");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Quarterbacks/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(rosterCalls(api)).toBe(2);
  });

  it("a network error or hang is handled the same way", async () => {
    installFakeApi({
      roster: () => {
        throw new TypeError("Failed to fetch");
      },
    });
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load roster.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("an empty roster isn't kept: Try again, or coming back to the tab, asks again", async () => {
    const user = userEvent.setup();
    let empty = true;
    const api = installFakeApi({
      roster: () => (empty ? reply({ roster: [] }, { headers: { "X-Bandwagon-Partial": "1" } }) : reply(FULL)),
    });
    const { unmount } = show();
    expect(await screen.findByText("No roster data available for this team yet.")).toBeInTheDocument();
    unmount();
    show(); // tab opened again
    await screen.findByText("No roster data available for this team yet.");
    expect(rosterCalls(api)).toBe(2);
    empty = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Quarterbacks/ })).toBeInTheDocument();
  });

  it("the offline saved copy is shown but not kept, so a fresh one is fetched next time", async () => {
    const api = installFakeApi({ roster: () => reply(FULL, { offline: true }) });
    const { unmount } = show();
    await screen.findByRole("button", { name: /Quarterbacks/ });
    unmount();
    show();
    await screen.findByRole("button", { name: /Quarterbacks/ });
    expect(rosterCalls(api)).toBe(2);
  });

  it("a full roster is kept for the visit: opening the tab again doesn't ask again", async () => {
    const api = installFakeApi({ roster: () => reply(FULL) });
    const { unmount } = show();
    await screen.findByRole("button", { name: /Quarterbacks/ });
    unmount();
    show();
    expect(screen.getByRole("button", { name: /Quarterbacks/ })).toBeInTheDocument();
    expect(rosterCalls(api)).toBe(1);
  });

  it("gives up on a request that never answers (time limit)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      installFakeApi({
        roster: (u, init) =>
          new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))),
      });
      show();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(screen.getByRole("alert")).toHaveTextContent("Could not load roster.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up on an answer whose body stalls after the headers arrive", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      installFakeApi({
        roster: (u, init) => ({
          ...reply(FULL),
          json: () =>
            new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))),
        }),
      });
      show();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(screen.getByRole("alert")).toHaveTextContent("Could not load roster.");
    } finally {
      vi.useRealTimers();
    }
  });
});

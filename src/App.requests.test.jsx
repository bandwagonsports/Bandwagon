// Several requests for the same thing: only the newest one may show its answer, and
// "Clear my data" / the try-again recap timer behave (see src/App.jsx loaders).
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { installFakeApi, seedSaved, reply, scoresFor, meatFor, freshApp } from "./test/fakeApi";

let App;
beforeEach(async () => {
  App = await freshApp();
});

/** Going offline and back online makes the app ask again for what's on screen, even if an answer is still pending. */
const reconnect = () => {
  act(() => window.dispatchEvent(new Event("offline")));
  act(() => window.dispatchEvent(new Event("online")));
};

describe("out-of-order answers", () => {
  it("a slow old scores answer can't replace a newer one", async () => {
    seedSaved();
    const slow = [];
    let calls = 0;
    installFakeApi({
      scores: () => (++calls === 1 ? new Promise(r => slow.push(r)) : reply(scoresFor("New"))),
    });
    render(<App />);
    reconnect(); // second, newer request
    expect(await screen.findByText("vs New Next Opponent")).toBeInTheDocument();
    await act(async () => slow[0](reply(scoresFor("Old"))));
    expect(screen.getByText("vs New Next Opponent")).toBeInTheDocument();
    expect(screen.queryByText("vs Old Next Opponent")).not.toBeInTheDocument();
  });

  it("a slow old recap can't replace a newer one", async () => {
    seedSaved();
    const slow = [];
    let calls = 0;
    installFakeApi({
      "get-meat": () => (++calls === 1 ? new Promise(r => slow.push(r)) : reply(meatFor("New"))),
    });
    render(<App />);
    reconnect();
    expect(await screen.findByText("New won a wild one 39-38 last night.")).toBeInTheDocument();
    await act(async () => slow[0](reply(meatFor("Old"))));
    expect(screen.getByText("New won a wild one 39-38 last night.")).toBeInTheDocument();
    expect(screen.queryByText(/^Old won/)).not.toBeInTheDocument();
  });
});

describe("the stand-in recap (try again)", () => {
  const WARMING = "Recap is warming up. Try again in a minute.";
  const meatCalls = api => api.mock.calls.filter(c => String(c[0]).startsWith("/api/get-meat")).length;
  const settle = () => act(async () => vi.advanceTimersByTimeAsync(0));
  const fakeTimers = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  it("is asked for once more after a minute, and the real recap replaces it", async () => {
    fakeTimers();
    try {
      seedSaved();
      let down = true;
      const api = installFakeApi({
        "get-meat": () => (down ? reply({ error: "x" }, { status: 502 }) : reply(meatFor("Eagles"))),
      });
      render(<App />);
      await settle();
      expect(screen.getByText(WARMING)).toBeInTheDocument();
      down = false;
      await act(async () => vi.advanceTimersByTimeAsync(59_000));
      expect(meatCalls(api)).toBe(1);
      await act(async () => vi.advanceTimersByTimeAsync(2_000));
      expect(meatCalls(api)).toBe(2);
      expect(screen.getByText("Eagles won a wild one 39-38 last night.")).toBeInTheDocument();
      expect(screen.queryByText(WARMING)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("only once: a second failure doesn't start a loop", async () => {
    fakeTimers();
    try {
      seedSaved();
      const api = installFakeApi({ "get-meat": () => reply({ error: "x" }, { status: 502 }) });
      render(<App />);
      await settle();
      await act(async () => vi.advanceTimersByTimeAsync(10 * 60_000));
      expect(meatCalls(api)).toBe(2);
      expect(screen.getByText(WARMING)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("not for the daily-limit message (it won't lift in a minute)", async () => {
    fakeTimers();
    try {
      seedSaved();
      const api = installFakeApi({
        "get-meat": () => reply({ error: "x", limit: "daily" }, { status: 429 }),
      });
      render(<App />);
      await settle();
      expect(screen.getByText(/recap limit has been reached/)).toBeInTheDocument();
      await act(async () => vi.advanceTimersByTimeAsync(5 * 60_000));
      expect(meatCalls(api)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a stalled answer", () => {
  it("scores whose body never arrives give up after the time limit, with the schedule error", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      seedSaved();
      installFakeApi({
        scores: (u, init) => ({
          ...reply(scoresFor("Eagles")),
          json: () =>
            new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))),
        }),
      });
      render(<App />);
      await act(async () => vi.advanceTimersByTimeAsync(20_000));
      expect(screen.getByText("Couldn't load the schedule. Try Refresh.")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("server trouble with a saved copy", () => {
  it("says 'Showing last saved', not 'Offline', when the worker answers a server error with the saved copy", async () => {
    seedSaved();
    installFakeApi({
      scores: () =>
        reply(scoresFor("Eagles"), {
          offline: true,
          // Half a minute past 10: the app reads the clock before this answer, and ages are rounded down,
          // so exactly 10 minutes could show as "9 min ago" on a slow machine
          date: Date.now() - 10.5 * 60000,
          headers: { "X-Bandwagon-Stale": "1" },
        }),
    });
    render(<App />);
    expect(await screen.findByText(/^Showing last saved \(10 min ago\)\./)).toBeInTheDocument();
    expect(screen.queryByText(/Offline/)).not.toBeInTheDocument();
    expect(screen.getByText("vs Eagles Next Opponent")).toBeInTheDocument();
  });
});

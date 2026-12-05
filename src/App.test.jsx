// The main app's data states: loading, loaded, errors, empty, and offline. fetch is faked (src/test/fakeApi.js).
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, within, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi, seedSaved, savedState, reply, scoresFor, meatFor, pick, freshApp } from "./test/fakeApi";

let App;
beforeEach(async () => {
  App = await freshApp();
});

const never = () => new Promise(() => {});
const setOnline = value => vi.spyOn(Navigator.prototype, "onLine", "get").mockReturnValue(value);

describe("loading", () => {
  it("shows placeholders until scores and the recap arrive", async () => {
    seedSaved();
    let release;
    const gate = new Promise(r => (release = r));
    installFakeApi({
      scores: () => gate.then(() => reply(scoresFor("Eagles"))),
      "get-meat": () => gate.then(() => reply(meatFor("Eagles"))),
    });
    render(<App />);
    expect(screen.getByText(/^Updating… · Scores via ESPN$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
    expect(screen.queryByText(/Eagles won a wild one/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Next Opponent/)).not.toBeInTheDocument();

    await act(async () => release());
    expect(await screen.findByText("Eagles won a wild one 39-38 last night.")).toBeInTheDocument();
    expect(screen.getByText("vs Eagles Next Opponent")).toBeInTheDocument();
    expect(screen.getByText(/^Updated just now/)).toBeInTheDocument();
    expect(screen.getByText("HOT TAKES")).toBeInTheDocument();
  });

  it("asks the API for exactly the picked team, using the canonical URL", async () => {
    seedSaved();
    const api = installFakeApi();
    render(<App />);
    await screen.findByText("Eagles won a wild one 39-38 last night.");
    const urls = api.mock.calls.map(c => c[0]);
    expect(urls).toContain("/api/scores?teamId=21&sport=NFL");
    expect(urls).toContain("/api/get-meat?teamId=21&sport=NFL");
  });

  it("the My Teams overview loads scores for every team but no recaps", async () => {
    seedSaved({ groups: ["NFL", "NBA"], picks: [pick("NFL", "21"), pick("NBA", "2")] });
    const api = installFakeApi();
    render(<App />);
    expect(await screen.findByText("vs Celtics Next Opponent")).toBeInTheDocument();
    expect(screen.getByText("vs Eagles Next Opponent")).toBeInTheDocument();
    expect(api.mock.calls.some(c => c[0].startsWith("/api/get-meat"))).toBe(false);
  });
});

describe("errors", () => {
  it("scores and recap both failing show friendly messages, and Refresh retries", async () => {
    seedSaved();
    const routes = {
      scores: () => reply({ error: "Schedule unavailable." }, { status: 502 }),
      "get-meat": () => reply({ error: "Recap unavailable." }, { status: 502 }),
    };
    const api = installFakeApi(routes);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Couldn't load the schedule. Try Refresh.")).toBeInTheDocument();
    expect(await screen.findByText("Recap is warming up. Try again in a minute.")).toBeInTheDocument();

    delete routes.scores;
    delete routes["get-meat"];
    api.mockClear();
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Eagles won a wild one 39-38 last night.")).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load the schedule/)).not.toBeInTheDocument();
    // Refresh skips the browser cache
    expect(api).toHaveBeenCalledWith(
      "/api/scores?teamId=21&sport=NFL",
      expect.objectContaining({ cache: "no-cache", signal: expect.any(AbortSignal) }),
    );
  });

  it("a network error (fetch throws) is handled like a bad answer", async () => {
    seedSaved();
    installFakeApi({
      scores: () => Promise.reject(new TypeError("Failed to fetch")),
      "get-meat": () => Promise.reject(new TypeError("Failed to fetch")),
    });
    render(<App />);
    expect(await screen.findByText("Couldn't load the schedule. Try Refresh.")).toBeInTheDocument();
    expect(await screen.findByText("Recap is warming up. Try again in a minute.")).toBeInTheDocument();
  });

  it("a failed refresh keeps the recap already on screen", async () => {
    seedSaved();
    const routes = {};
    installFakeApi(routes);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Eagles won a wild one 39-38 last night.");
    routes["get-meat"] = () => reply({ error: "Recap unavailable." }, { status: 502 });
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.getByText(/^Updated/)).toBeInTheDocument());
    expect(screen.getByText("Eagles won a wild one 39-38 last night.")).toBeInTheDocument();
    expect(screen.queryByText(/warming up/)).not.toBeInTheDocument();
  });

  it("daily recap limit: says recaps resume tomorrow (not 'try again in a minute')", async () => {
    seedSaved();
    installFakeApi({
      "get-meat": () =>
        reply({ error: "Daily recap limit reached. Recaps resume tomorrow.", limit: "daily" }, { status: 429 }),
    });
    render(<App />);
    expect(
      await screen.findByText("Today's recap limit has been reached. Recaps resume tomorrow."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/warming up/)).not.toBeInTheDocument();
  });

  it("an ordinary 429 (too many requests) still says 'warming up'", async () => {
    seedSaved();
    installFakeApi({
      "get-meat": () => reply({ error: "Too many requests. Try again in a few minutes." }, { status: 429 }),
    });
    render(<App />);
    expect(await screen.findByText("Recap is warming up. Try again in a minute.")).toBeInTheDocument();
  });

  it("hitting the daily limit on Refresh keeps the recap already on screen", async () => {
    seedSaved();
    const routes = {};
    installFakeApi(routes);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Eagles won a wild one 39-38 last night.");
    routes["get-meat"] = () => reply({ error: "Daily recap limit reached.", limit: "daily" }, { status: 429 });
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(screen.getByText(/^Updated/)).toBeInTheDocument());
    expect(screen.getByText("Eagles won a wild one 39-38 last night.")).toBeInTheDocument();
    expect(screen.queryByText(/resume tomorrow/)).not.toBeInTheDocument();
  });

  it("one team failing on the overview doesn't hide the others", async () => {
    seedSaved({ groups: ["NFL", "NBA"], picks: [pick("NFL", "21"), pick("NBA", "2")] });
    installFakeApi({
      scores: u =>
        u.searchParams.get("sport") === "NBA" ? reply({ error: "x" }, { status: 502 }) : reply(scoresFor("Eagles")),
    });
    render(<App />);
    expect(await screen.findByText("Couldn't load scores. Try Refresh.")).toBeInTheDocument();
    expect(screen.getByText("vs Eagles Next Opponent")).toBeInTheDocument();
  });
});

describe("empty", () => {
  it("no teams saved: starts at onboarding without calling the scores or recap API", async () => {
    const api = installFakeApi();
    render(<App />);
    expect(screen.getByRole("heading", { name: /pick your\s*sports/i })).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
  });

  it("finishing onboarding with no team picked shows 'No teams picked yet'", async () => {
    installFakeApi();
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: /^NFL/ }));
    await user.click(screen.getByRole("button", { name: /^Continue/ }));
    await user.click(screen.getByRole("button", { name: "Let's Go!" }));
    expect(screen.getByRole("heading", { name: "No teams picked yet" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pick Teams" }));
    expect(screen.getByRole("heading", { name: /pick your\s*sports/i })).toBeInTheDocument();
  });

  it("offseason: no next game and no recent games", async () => {
    seedSaved();
    installFakeApi({
      scores: () => reply({ ...scoresFor("Eagles", { next: false }), lastGame: null, games: [] }),
      "get-meat": () =>
        reply({
          whatYouMissed: "No recent games to recap yet.",
          hotTakes: null,
          waterCooler: "Check back after the next game.",
        }),
    });
    render(<App />);
    expect(await screen.findByText("Offseason · no games scheduled")).toBeInTheDocument();
    expect(await screen.findByText("No recent games to recap yet.")).toBeInTheDocument();
    expect(screen.queryByText("HOT TAKES")).not.toBeInTheDocument();
  });

  it("a recap with nothing in it falls back to a friendly line", async () => {
    seedSaved();
    installFakeApi({ "get-meat": () => reply({}) });
    render(<App />);
    expect(await screen.findByText("No recap yet. Check back after the next game.")).toBeInTheDocument();
  });
});

describe("offline", () => {
  it("no connection and nothing saved: offline messages instead of errors", async () => {
    seedSaved();
    setOnline(false);
    installFakeApi({
      scores: () => Promise.reject(new TypeError("Failed to fetch")),
      "get-meat": () => Promise.reject(new TypeError("Failed to fetch")),
    });
    render(<App />);
    expect(await screen.findByText(/^You're offline\. The recap will load/)).toBeInTheDocument();
    expect(screen.queryByText(/warming up/)).not.toBeInTheDocument();
    expect(screen.getByText(/^Offline, showing last saved$/)).toBeInTheDocument();
  });

  it("the service worker's saved copy is shown with how old it is", async () => {
    seedSaved();
    const tenMinAgo = Date.now() - 10 * 60000;
    installFakeApi({
      scores: () => reply(scoresFor("Eagles"), { offline: true, date: tenMinAgo }),
      "get-meat": () => reply(meatFor("Eagles"), { offline: true, date: tenMinAgo }),
    });
    render(<App />);
    expect(await screen.findByText("Eagles won a wild one 39-38 last night.")).toBeInTheDocument();
    expect(screen.getByText(/^Offline, showing last saved \((10|11) min ago\)$/)).toBeInTheDocument();
  });

  it("losing and regaining the connection updates the bar and refreshes what's on screen", async () => {
    seedSaved();
    const api = installFakeApi();
    render(<App />);
    await screen.findByText("Eagles won a wild one 39-38 last night.");

    setOnline(false);
    act(() => window.dispatchEvent(new Event("offline")));
    expect(screen.getByText(/^Offline, showing last saved/)).toBeInTheDocument();

    api.mockClear();
    vi.restoreAllMocks(); // navigator.onLine is true again
    act(() => window.dispatchEvent(new Event("online")));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "/api/scores?teamId=21&sport=NFL",
        expect.objectContaining({ cache: "no-cache", signal: expect.any(AbortSignal) }),
      ),
    );
    expect(api).toHaveBeenCalledWith(
      "/api/get-meat?teamId=21&sport=NFL",
      expect.objectContaining({ cache: "no-cache", signal: expect.any(AbortSignal) }),
    );
    expect(await screen.findByText(/^Updated/)).toBeInTheDocument();
  });

  it("going offline during onboarding and back doesn't fetch anything", async () => {
    const api = installFakeApi();
    render(<App />);
    act(() => window.dispatchEvent(new Event("offline")));
    act(() => window.dispatchEvent(new Event("online")));
    expect(api).not.toHaveBeenCalled();
    expect(within(document.body).getByRole("heading", { name: /pick your\s*sports/i })).toBeInTheDocument();
  });
});

describe("streak", () => {
  const streakButton = () => screen.getByRole("button", { name: /^Streak:/ });

  it("an app left open past midnight lets you check in again, and the streak carries on", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date(2026, 11, 5, 23, 59, 30));
      seedSaved({ streak: 3, lastCheckIn: "2026-12-05" });
      installFakeApi();
      render(<App />);
      expect(streakButton()).toHaveAccessibleName(/^Streak: 3 days, checked in today/);
      await act(async () => vi.advanceTimersByTime(60_000)); // the clock passes midnight
      expect(streakButton()).toHaveAccessibleName(/^Streak: 3 days, tap to check in/);
      await act(async () => streakButton().click());
      expect(streakButton()).toHaveAccessibleName(/^Streak: 4 days, checked in today/);
      expect(savedState()).toMatchObject({ streak: 4, lastCheckIn: "2026-12-06" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("a day missed while the app stays open resets the streak", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date(2026, 11, 6, 23, 59, 30));
      seedSaved({ streak: 3, lastCheckIn: "2026-12-05" }); // yesterday: still alive
      installFakeApi();
      render(<App />);
      expect(streakButton()).toHaveAccessibleName(/^Streak: 3 days, tap to check in/);
      await act(async () => vi.advanceTimersByTime(60_000)); // now Dec 7: Dec 6 was missed
      expect(streakButton()).toHaveAccessibleName(/^Streak: 0 days, tap to check in/);
      expect(savedState().streak).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("refreshing", () => {
  it("Refresh is disabled while an update is running, and the schedule stays on screen", async () => {
    seedSaved();
    const routes = {};
    installFakeApi(routes);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("Eagles won a wild one 39-38 last night.");
    routes.scores = never;
    routes["get-meat"] = never;
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
    expect(screen.getByText(/^Updating… · Scores via ESPN$/)).toBeInTheDocument();
    // The schedule already loaded stays visible meanwhile
    expect(screen.getByText("vs Eagles Next Opponent")).toBeInTheDocument();
  });
});

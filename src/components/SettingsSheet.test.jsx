// Settings → "Clear my data": confirm step, then everything saved on the device is gone.
import { StrictMode } from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFakeApi, seedSaved, savedState, pick, freshApp, reply, scoresFor } from "../test/fakeApi";
import { dayKey } from "../utils";

let App, caches;
beforeEach(async () => {
  installFakeApi();
  // The service worker's caches: offline copies of API answers (bw-api-*) and the app's own files
  const names = ["bw-api-v3", "bw-api-old", "bw-static-v3"];
  caches = { keys: vi.fn(async () => names), delete: vi.fn(async () => true) };
  vi.stubGlobal("caches", caches);
  App = await freshApp();
});

function seedFull() {
  seedSaved({
    groups: ["NFL", "NBA"],
    picks: [pick("NFL", "21"), pick("NBA", "2")],
    streak: 5,
    lastCheckIn: dayKey(new Date()),
  });
}

async function openSettings(user) {
  await user.click(screen.getByRole("button", { name: "Settings" }));
  return screen.getByRole("dialog", { name: "Settings" });
}

describe("Clear my data", () => {
  it("asks first, and Cancel keeps everything", async () => {
    seedFull();
    const user = userEvent.setup();
    render(<App />);
    await openSettings(user);
    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    expect(screen.getByText(/This can't be undone/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Clear my data" })).toHaveFocus();
    expect(savedState().picks).toHaveLength(2);
    expect(savedState().streak).toBe(5);
    expect(caches.delete).not.toHaveBeenCalled();
  });

  it("Yes, clear it: wipes picks, streak and offline copies, and starts over", async () => {
    seedFull();
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByRole("button", { name: /^Streak: 5 days, checked in today/ })).toBeInTheDocument();
    await openSettings(user);
    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    await user.click(screen.getByRole("button", { name: "Yes, clear it" }));

    // Back to the first screen with nothing selected
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /pick your\s*sports/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^NFL/ })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /^NBA/ })).toHaveAttribute("aria-pressed", "false");

    // Nothing left in localStorage, not even an empty record
    expect(localStorage.getItem("bandwagon_v1")).toBeNull();
    // Only the API copies are deleted; the app's own files stay so it still opens offline
    await waitFor(() => expect(caches.delete).toHaveBeenCalledTimes(4)); // cleared, then once more after requests ended
    expect(caches.delete).toHaveBeenCalledWith("bw-api-v3");
    expect(caches.delete).toHaveBeenCalledWith("bw-api-old");
    expect(caches.delete).not.toHaveBeenCalledWith("bw-static-v3");
  });

  it("after clearing, a new setup starts from a zero streak and no old teams", async () => {
    seedFull();
    const user = userEvent.setup();
    render(<App />);
    await openSettings(user);
    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    await user.click(screen.getByRole("button", { name: "Yes, clear it" }));

    await user.click(screen.getByRole("button", { name: /^NBA/ }));
    await user.click(screen.getByRole("button", { name: /^Continue/ }));
    // The Celtics were picked before clearing: not any more
    expect(await screen.findByRole("button", { name: /^Boston Celtics/ })).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: /^Los Angeles Lakers/ }));
    await user.click(screen.getByRole("button", { name: "Let's Go!" }));
    expect(screen.getByRole("button", { name: /^Streak: 0 days, tap to check in/ })).toBeInTheDocument();
    expect(savedState()).toMatchObject({ groups: ["NBA"], streak: 0, lastCheckIn: null });
    expect(savedState().picks.map(p => p.name)).toEqual(["Lakers"]);
  });

  it("cancels requests still in flight", async () => {
    seedFull();
    const signals = [];
    installFakeApi({
      scores: (u, init) => {
        signals.push(init.signal);
        return new Promise(() => {});
      },
    });
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(signals.length).toBe(2));
    expect(signals.some(s => s.aborted)).toBe(false);
    await openSettings(user);
    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    await user.click(screen.getByRole("button", { name: "Yes, clear it" }));
    expect(signals.every(s => s.aborted)).toBe(true);
    // Let the delayed second clean-up finish here, so it can't land in the next test
    await waitFor(() => expect(caches.delete).toHaveBeenCalledTimes(4));
  });

  it("deletes the offline copies again once in-flight requests have ended, and ignores their answers", async () => {
    seedFull();
    let finish;
    const late = new Promise(r => (finish = r));
    installFakeApi({ scores: () => late }); // ignores cancelling, like an answer already on its way back
    const user = userEvent.setup();
    render(<App />);
    await openSettings(user);
    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    await user.click(screen.getByRole("button", { name: "Yes, clear it" }));
    await waitFor(() => expect(caches.delete).toHaveBeenCalledTimes(2));
    await new Promise(r => setTimeout(r, 700)); // still waiting for the late request: no second clean-up yet
    expect(caches.delete).toHaveBeenCalledTimes(2);

    finish(reply(scoresFor("Eagles")));
    await waitFor(() => expect(caches.delete).toHaveBeenCalledTimes(4));
    expect(screen.getByRole("heading", { name: /pick your\s*sports/i })).toBeInTheDocument();
    expect(localStorage.getItem("bandwagon_v1")).toBeNull();
  });

  it("still works when the browser has no Cache Storage", async () => {
    vi.stubGlobal("caches", undefined);
    seedFull();
    const user = userEvent.setup();
    render(<App />);
    await openSettings(user);
    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    await user.click(screen.getByRole("button", { name: "Yes, clear it" }));
    expect(screen.getByRole("heading", { name: /pick your\s*sports/i })).toBeInTheDocument();
    expect(localStorage.getItem("bandwagon_v1")).toBeNull();
  });

  it("Escape closes Settings without clearing anything", async () => {
    seedFull();
    const user = userEvent.setup();
    render(<App />);
    await openSettings(user);
    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(savedState().picks).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Settings" })).toHaveFocus();
  });
});

describe("Focus (rendered in StrictMode, like the real app in src/index.jsx)", () => {
  it("opening Settings focuses Close, not 'Clear my data'; the confirm step still moves focus", async () => {
    seedFull();
    const user = userEvent.setup();
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await openSettings(user);
    expect(screen.getByRole("button", { name: "Close settings" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Clear my data" })).toHaveFocus();
  });
});

// Streak dialog focus trap, and toast timing (WCAG 2.2 AA 2.1.2, 2.4.3, 2.2.1).
import { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import StreakDrawer from "./components/StreakDrawer";
import { Toast, toastDuration } from "./components/common";
import { CSS } from "./theme";
import { dayKey } from "./utils";
import { installFakeApi, seedSaved, freshApp } from "./test/fakeApi";

const noop = () => {};

describe("streak dialog", () => {
  // Buttons before and after the dialog, so a leaking Tab has somewhere to go
  const drawer = () =>
    render(
      <>
        <button>Before</button>
        <StreakDrawer streak={2} checkedIn={false} onCheckIn={noop} onClose={noop} returnFocusRef={{ current: null }} />
        <button>After</button>
      </>,
    );
  const closeButton = () => screen.getByRole("button", { name: "Close streak panel" });
  const checkInButton = () => screen.getByRole("button", { name: "Check In Today" });

  it("is a labelled modal dialog, with focus moved inside", () => {
    drawer();
    const dialog = screen.getByRole("dialog", { name: "Winning Streak" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(closeButton()).toHaveFocus();
  });

  it("Tab and Shift+Tab wrap around inside the dialog", async () => {
    const user = userEvent.setup();
    drawer();
    await user.tab();
    expect(checkInButton()).toHaveFocus();
    await user.tab();
    expect(closeButton()).toHaveFocus();
    await user.tab({ shift: true });
    expect(checkInButton()).toHaveFocus();
  });

  it("Tab brings focus back if it was lost (e.g. its button was removed)", async () => {
    const user = userEvent.setup();
    drawer();
    act(() => document.activeElement.blur());
    await user.tab();
    expect(closeButton()).toHaveFocus();
  });

  describe("in the app", () => {
    let App;
    beforeEach(async () => {
      installFakeApi();
      App = await freshApp();
    });
    const streakButton = () => screen.getByRole("button", { name: /^Streak:/ });

    it("keeps Tab inside, closes on Escape and returns focus to the flame button", async () => {
      const user = userEvent.setup();
      seedSaved();
      render(<App />);
      await user.click(streakButton());
      expect(closeButton()).toHaveFocus();
      await user.tab();
      expect(closeButton()).toHaveFocus(); // checked in, so it's the only button
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(streakButton()).toHaveFocus();
    });

    it("holds the badge toast until the dialog closes", async () => {
      const user = userEvent.setup();
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      seedSaved({ streak: 2, lastCheckIn: dayKey(yesterday) });
      render(<App />);
      await user.click(streakButton()); // 3rd day: unlocks "Hat Trick"
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(screen.queryByText(/Badge unlocked/)).not.toBeInTheDocument();
      await user.keyboard("{Escape}");
      const message = screen.getByText(/Badge unlocked/);
      expect(message).toHaveAttribute("role", "status");
      expect(message).toHaveTextContent("Badge unlocked: Hat Trick!");
      await user.click(screen.getByRole("button", { name: "Dismiss message" }));
      expect(screen.queryByText(/Badge unlocked/)).not.toBeInTheDocument();
    });

    it("Clear my data also drops a toast that is still waiting", async () => {
      const user = userEvent.setup();
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      seedSaved({ streak: 2, lastCheckIn: dayKey(yesterday) });
      render(<App />);
      await user.click(streakButton());
      await user.keyboard("{Escape}");
      expect(screen.getByText(/Badge unlocked/)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Settings" }));
      await user.click(screen.getByRole("button", { name: /clear my data/i }));
      await user.click(screen.getByRole("button", { name: "Yes, clear it" }));
      // Finish setup again: the old badge message must not come back
      await user.click(screen.getByRole("button", { name: /^NBA/ }));
      await user.click(screen.getByRole("button", { name: /^Continue/ }));
      await user.click(await screen.findByRole("button", { name: /^Los Angeles Lakers/ }));
      await user.click(screen.getByRole("button", { name: "Let's Go!" }));
      expect(screen.getByRole("button", { name: /^Streak: 0 days/ })).toBeInTheDocument();
      expect(screen.queryByText(/Badge unlocked/)).not.toBeInTheDocument();
    });
  });
});

describe("toast", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const TEXT = "Copied. Paste it anywhere.";
  const LONG = "x".repeat(100);

  function Host({ first = TEXT, action }) {
    const [message, setMessage] = useState(null);
    return (
      <main tabIndex={-1}>
        <button onClick={() => setMessage(first)}>Show</button>
        <Toast message={message} action={action} onDismiss={() => setMessage(null)} />
      </main>
    );
  }
  const show = () => fireEvent.click(screen.getByRole("button", { name: "Show" }));
  const wait = ms => act(() => vi.advanceTimersByTime(ms));
  const status = () => screen.getByRole("status");
  const dismiss = () => screen.getByRole("button", { name: "Dismiss message" });

  it("stays longer for longer messages, and at least 5 seconds", () => {
    expect(toastDuration("Hi")).toBe(5000);
    expect(toastDuration(LONG)).toBe(10000);
    render(<Host first={LONG} />);
    show();
    wait(9999);
    expect(status()).toHaveTextContent(LONG);
    wait(1);
    expect(status()).toBeEmptyDOMElement();
  });

  it("times a message made of elements, like the badge one", () => {
    render(
      <Host
        first={
          <>
            <span aria-hidden="true">🎩 </span>Badge unlocked: Hat Trick!
          </>
        }
      />,
    );
    show();
    const total = toastDuration(status().textContent);
    wait(total - 1);
    expect(status()).toHaveTextContent("Badge unlocked");
    wait(1);
    expect(status()).toBeEmptyDOMElement();
  });

  it("is announced politely, without the dismiss button in the announcement", () => {
    render(<Host />);
    expect(status()).toHaveAttribute("aria-live", "polite"); // there before the message is
    show();
    expect(status()).toHaveTextContent(TEXT);
    expect(status()).not.toContainElement(dismiss());
  });

  it.each([
    ["hover", el => fireEvent.mouseEnter(el), el => fireEvent.mouseLeave(el)],
    ["keyboard focus", () => act(() => dismiss().focus()), () => act(() => dismiss().blur())],
  ])("pauses on %s, then carries on with the time that was left", (_, enter, leave) => {
    render(<Host />);
    show();
    const total = toastDuration(TEXT);
    wait(3000);
    const box = status().parentElement;
    enter(box);
    wait(60_000);
    expect(status()).toHaveTextContent(TEXT);
    leave(box);
    wait(total - 3000 - 1);
    expect(status()).toHaveTextContent(TEXT);
    wait(1);
    expect(status()).toBeEmptyDOMElement();
  });

  it("the dismiss button closes it and gives focus back", () => {
    render(<Host />);
    const opener = screen.getByRole("button", { name: "Show" });
    act(() => opener.focus());
    show();
    act(() => dismiss().focus());
    fireEvent.click(dismiss());
    expect(status()).toBeEmptyDOMElement();
    expect(opener).toHaveFocus();
  });

  it("the next toast isn't left paused after one is dismissed under the pointer", () => {
    render(<Host />);
    show();
    fireEvent.mouseEnter(status().parentElement);
    fireEvent.click(dismiss()); // no "mouse left" follows
    show();
    wait(toastDuration(TEXT));
    expect(status()).toBeEmptyDOMElement();
  });

  it("with an action button it never goes away by itself", () => {
    const onClick = vi.fn();
    render(<Host action={{ label: "Undo", onClick }} />);
    show();
    wait(10 * 60_000);
    expect(status()).toHaveTextContent(TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(status()).toBeEmptyDOMElement();
  });

  it("can be tapped, has 44px buttons and sits above the bottom nav and safe area", () => {
    expect(CSS).toMatch(/\.toast\{[^}]*pointer-events:auto/);
    expect(CSS).toMatch(/\.toast-btn\{[^}]*width:44px;height:44px/);
    const m = CSS.match(/\.toast-region\{[^}]*bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)/);
    expect(Number(m?.[1])).toBeGreaterThanOrEqual(64);
  });
});

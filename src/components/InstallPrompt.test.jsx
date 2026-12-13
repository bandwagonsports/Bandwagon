// The "install Bandwagon" card: Android/desktop Install button, iPhone Safari steps, hiding rules, cooldown,
// keyboard and screen-reader behavior. (When it is allowed to show at all: src/install.test.js; inside the
// app: src/App.install.test.jsx.)
import { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import InstallPrompt from "./InstallPrompt";
import { clearInstallEvent } from "../install";
import { C, CSS, readableOn } from "../theme";

const TODAY = "2026-12-12";
const ELIGIBLE = { since: "2026-12-11", until: null, n: 0, stop: false };
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

/** The page around the card: a <main> for focus to return to, and the saved note on show. */
function Page({ initial = ELIGIBLE, show = true }) {
  const [install, setInstall] = useState(initial);
  return (
    <>
      <main tabIndex={-1}>page</main>
      <InstallPrompt show={show} install={install} setInstall={setInstall} today={TODAY} />
      <output data-testid="note">{JSON.stringify(install)}</output>
    </>
  );
}
const note = () => JSON.parse(screen.getByTestId("note").textContent);
const card = () => screen.queryByRole("region", { name: "Install Bandwagon" });

/** What Chrome and Edge send when the site can be installed. */
function chromeOffers(outcome = "accepted", prompt) {
  const e = new Event("beforeinstallprompt", { cancelable: true });
  e.prompt = prompt || vi.fn(async () => {});
  e.userChoice = Promise.resolve({ outcome });
  act(() => {
    window.dispatchEvent(e);
  });
  return e;
}
const asIphone = (ua = IPHONE) => vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);

afterEach(() => {
  clearInstallEvent();
  vi.restoreAllMocks();
  delete window.navigator.standalone;
  delete window.matchMedia;
});

describe("Android and desktop Chrome or Edge", () => {
  it("offers Install and Not now once the browser says the app can be installed", () => {
    render(<Page />);
    expect(card()).toBeNull(); // nothing to offer yet
    const e = chromeOffers();
    expect(e.defaultPrevented).toBe(true); // the browser's own banner is held back
    expect(card()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Install" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not now" })).toBeInTheDocument();
  });

  it("Install opens the browser's dialog; accepting hides the card for good", async () => {
    const user = userEvent.setup();
    render(<Page />);
    const e = chromeOffers("accepted");
    await user.click(screen.getByRole("button", { name: "Install" }));
    expect(e.prompt).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();
    expect(note().stop).toBe(true);
  });

  it("closing the browser's dialog counts as Not now (30 days)", async () => {
    const user = userEvent.setup();
    render(<Page />);
    chromeOffers("dismissed");
    await user.click(screen.getByRole("button", { name: "Install" }));
    expect(card()).toBeNull();
    expect(note()).toMatchObject({ n: 1, until: "2027-01-11", stop: false });
  });

  it("if the browser's dialog fails, the card goes away and nothing is saved", async () => {
    const user = userEvent.setup();
    render(<Page />);
    chromeOffers(
      "accepted",
      vi.fn(async () => Promise.reject(new Error("blocked"))),
    );
    await user.click(screen.getByRole("button", { name: "Install" }));
    expect(card()).toBeNull();
    expect(note()).toEqual(ELIGIBLE);
  });
});

describe("iPhone and iPad Safari", () => {
  it("shows the Share, then Add to Home Screen steps, and no Install button", () => {
    asIphone();
    render(<Page />);
    const region = card();
    expect(region).toHaveTextContent(/Tap the Share button.*then Add to Home Screen/);
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    expect(region.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("Got it hides it for good", async () => {
    asIphone();
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole("button", { name: "Got it" }));
    expect(card()).toBeNull();
    expect(note().stop).toBe(true);
  });

  it.each([
    ["Chrome", IPHONE.replace("Version/17.4", "CriOS/123.0")],
    ["Instagram's browser", IPHONE.replace("Safari/604.1", "Instagram 330.0 Safari/604.1")],
  ])("shows nothing in %s on iPhone (the steps would not work there)", (_, ua) => {
    asIphone(ua);
    render(<Page />);
    expect(card()).toBeNull();
  });
});

describe("silent when it should be", () => {
  it("shows nothing in a browser that can't install and isn't iOS Safari", () => {
    render(<Page />);
    expect(card()).toBeNull();
  });

  it("shows nothing in an installed app, on iPhone or elsewhere", () => {
    window.navigator.standalone = true;
    asIphone();
    render(<Page />);
    expect(card()).toBeNull();
  });

  it("shows nothing in an installed desktop or Android app window", () => {
    window.matchMedia = q => ({ matches: q === "(display-mode: standalone)" });
    render(<Page />);
    chromeOffers();
    expect(card()).toBeNull();
  });

  it("shows nothing while the app says not to (onboarding, a panel open, another tab)", () => {
    chromeOffers();
    render(<Page show={false} />);
    expect(card()).toBeNull();
  });

  it("shows nothing on a first visit, or while resting after Not now", () => {
    chromeOffers();
    const { unmount } = render(<Page initial={{ ...ELIGIBLE, since: TODAY }} />);
    expect(card()).toBeNull();
    unmount();
    render(<Page initial={{ ...ELIGIBLE, until: "2027-01-01", n: 1 }} />);
    expect(card()).toBeNull();
  });
});

describe("Not now", () => {
  it("rests the card for 30 days; the second Not now is final", async () => {
    const user = userEvent.setup();
    render(<Page />);
    chromeOffers();
    await user.click(screen.getByRole("button", { name: "Not now" }));
    expect(note()).toMatchObject({ n: 1, until: "2027-01-11", stop: false });
    expect(card()).toBeNull();
  });

  it("is final the second time", async () => {
    const user = userEvent.setup();
    render(<Page initial={{ ...ELIGIBLE, n: 1, until: "2026-12-01" }} />);
    chromeOffers();
    await user.click(screen.getByRole("button", { name: "Not now" }));
    expect(note()).toMatchObject({ n: 2, stop: true });
  });
});

describe("keyboard and screen readers", () => {
  it("is a labelled region, not a dialog, and takes no focus when it appears", () => {
    render(<Page />);
    chromeOffers();
    expect(card()).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it("its buttons are reached with Tab", async () => {
    const user = userEvent.setup();
    render(<Page />);
    chromeOffers();
    await user.tab();
    expect(screen.getByRole("button", { name: "Install" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Not now" })).toHaveFocus();
  });

  it("Escape on the card means Not now, and focus moves to the page", async () => {
    const user = userEvent.setup();
    render(<Page />);
    chromeOffers();
    await user.tab();
    await user.keyboard("{Escape}");
    expect(card()).toBeNull();
    expect(note()).toMatchObject({ n: 1, until: "2027-01-11" });
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("focus moves to the page when Install or Got it removes the focused button", async () => {
    const user = userEvent.setup();
    render(<Page />);
    chromeOffers();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("Escape elsewhere on the page does nothing to it", async () => {
    const user = userEvent.setup();
    render(<Page />);
    chromeOffers();
    await user.keyboard("{Escape}");
    expect(card()).toBeInTheDocument();
    expect(note()).toEqual(ELIGIBLE);
  });
});

describe("how it is drawn", () => {
  const rule = sel => CSS.match(new RegExp(`${sel.replace(/[.[\]()]/g, "\\$&")}\\{([^}]*)\\}`))?.[1] || "";

  it("buttons are at least 44px tall (the .btn class) and share the row", () => {
    render(<Page />);
    chromeOffers();
    for (const b of screen.getAllByRole("button")) expect(b).toHaveClass("btn");
    expect(rule(".btn")).toMatch(/min-height:44px/);
    expect(rule(".install-actions .btn")).toMatch(/flex:1/);
  });

  it("is in the page flow (nothing fixed), so it can't cover the bottom nav or a primary button", () => {
    expect(rule(".install")).not.toMatch(/position:\s*(fixed|absolute|sticky)/);
    expect(rule(".install-actions")).not.toMatch(/position/);
  });

  it("fades in with the existing .reveal, which has a Reduce Motion version", () => {
    render(<Page />);
    chromeOffers();
    expect(card()).toHaveClass("reveal");
    expect(CSS).toMatch(/prefers-reduced-motion[\s\S]*\.reveal\{animation:fu \.15s ease!important\}/);
    expect(rule(".install")).not.toMatch(/animation|transition/);
  });

  it("is hidden while a modal dialog is open", () => {
    expect(CSS).toContain('body:has([role="dialog"][aria-modal="true"]) .install{display:none}');
  });

  // readableOn(bg, fg, min) hands back fg untouched only when fg already reaches the ratio on bg (theme.js)
  it.each([
    ["body text (dusty, 13px) on the card", C.bgCard, C.dusty, 4.5],
    ["heading (cream, 17px bold) on the card", C.bgCard, C.cream, 4.5],
    ["Not now text (cream, 15px bold) on the card", C.bgCard, C.cream, 4.5],
    ["Install and Got it text (midnight, 15px bold) on gold", C.gold, C.midnight, 4.5],
  ])("%s is at least %s:1", (_, bg, fg, min) => {
    expect(readableOn(bg, fg, min)).toBe(fg);
  });

  it("uses those same colors in the card", () => {
    expect(rule(".install")).toContain(`background:${C.bgCard}`);
    expect(rule(".install h2")).toContain(`color:${C.cream}`);
    expect(rule(".install p")).toContain(`color:${C.dusty}`);
  });
});

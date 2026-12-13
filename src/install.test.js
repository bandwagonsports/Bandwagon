// The rules for the "install Bandwagon" card (src/install.js): who may see it, and how long it rests.
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  COOLDOWN_DAYS,
  addDays,
  installDue,
  isIosSafari,
  isStandalone,
  markDone,
  markNotNow,
  markSeen,
} from "./install";
import { DEFAULT_INSTALL } from "./storage";

const TODAY = "2026-12-12";
const eligible = { since: "2026-12-11", until: null, n: 0, stop: false };
const due = (install, today = TODAY, hasTeam = true) => installDue({ install, today, hasTeam });

describe("installDue: when the card may show", () => {
  it("shows on a day after the first day the app showed with a team", () => {
    expect(due(eligible)).toBe(true);
  });
  it("never on a first visit: nothing remembered yet, or still the same day", () => {
    expect(due(DEFAULT_INSTALL)).toBe(false);
    expect(due({ ...eligible, since: TODAY })).toBe(false);
  });
  it("never without a picked team", () => {
    expect(due(eligible, TODAY, false)).toBe(false);
  });
  it("rests until the cooldown day, and may show again on it", () => {
    expect(due({ ...eligible, until: "2026-12-13" })).toBe(false);
    expect(due({ ...eligible, until: TODAY })).toBe(true);
    expect(due({ ...eligible, until: "2026-12-01" })).toBe(true);
  });
  it("never again after stop", () => {
    expect(due({ ...eligible, stop: true })).toBe(false);
  });
});

describe("remembering what happened", () => {
  it("the first day with a team is remembered once and never moved", () => {
    const first = markSeen(DEFAULT_INSTALL, "2026-12-10");
    expect(first.since).toBe("2026-12-10");
    expect(markSeen(first, "2026-12-20")).toBe(first);
  });
  it("Not now rests for 30 days, counting from today", () => {
    const next = markNotNow(eligible, TODAY);
    expect(next).toMatchObject({ n: 1, until: "2027-01-11", stop: false });
    expect(COOLDOWN_DAYS).toBe(30);
    expect(due(next, "2027-01-10")).toBe(false);
    expect(due(next, "2027-01-11")).toBe(true);
  });
  it("the second Not now is final", () => {
    const next = markNotNow(markNotNow(eligible, TODAY), "2027-01-11");
    expect(next.stop).toBe(true);
    expect(due(next, "2030-01-01")).toBe(false);
  });
  it("Install and Got it are final", () => {
    expect(markDone(eligible).stop).toBe(true);
  });
  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-12", 30)).toBe("2027-01-11");
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
  });
});

describe("isIosSafari", () => {
  const SAFARI =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
  it("is true for iPhone Safari", () => {
    expect(isIosSafari({ userAgent: SAFARI })).toBe(true);
  });
  it("is true for iPad Safari in desktop-site mode (Mac user agent, but touch)", () => {
    const ua =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
    expect(isIosSafari({ userAgent: ua, maxTouchPoints: 5 })).toBe(true);
    expect(isIosSafari({ userAgent: ua, maxTouchPoints: 0 })).toBe(false); // a real Mac
  });
  it.each([
    [
      "Chrome on iPhone",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0 Mobile/15E148 Safari/604.1",
    ],
    [
      "Firefox on iPhone",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/124.0 Mobile/15E148 Safari/605.1.15",
    ],
    [
      "Edge on iPhone",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/123.0 Mobile/15E148 Safari/605.1.15",
    ],
    ["Instagram browser", SAFARI.replace("Safari/604.1", "Instagram 330.0 Safari/604.1")],
    ["Facebook browser", SAFARI.replace("Safari/604.1", "[FBAN/FBIOS;FBAV/450.0] Safari/604.1")],
    [
      "an app's web view (no Safari token)",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    ],
    [
      "Android Chrome",
      "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0 Mobile Safari/537.36",
    ],
    [
      "desktop Safari",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
    ],
  ])("is false for %s", (_, ua) => {
    expect(isIosSafari({ userAgent: ua })).toBe(false);
  });
});

describe("isStandalone: already installed", () => {
  afterEach(() => vi.restoreAllMocks());
  const media = on => ({ navigator: {}, matchMedia: q => ({ matches: q.includes(on) }) });
  it("is true for the iPhone home-screen app", () => {
    expect(isStandalone({ navigator: { standalone: true } })).toBe(true);
  });
  it.each(["standalone", "minimal-ui", "fullscreen", "window-controls-overlay"])(
    "is true for display-mode %s",
    mode => {
      expect(isStandalone(media(mode))).toBe(true);
    },
  );
  it("is false in an ordinary browser tab, or when the browser can't say", () => {
    expect(isStandalone(media("browser"))).toBe(false);
    expect(isStandalone({ navigator: {} })).toBe(false);
    expect(
      isStandalone({
        navigator: { standalone: false },
        matchMedia: () => {
          throw new Error("no");
        },
      }),
    ).toBe(false);
  });
});

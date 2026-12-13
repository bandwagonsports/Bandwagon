// The "install Bandwagon" card: when it may show, and what the browser tells us about installing.
// Nothing here talks to a server. The only thing kept is the small `install` note in storage.js.
//
// The card shows only when ALL of these hold (see `installDue`):
//   - the app is showing with at least one team picked (not setup, not a first visit: see `since`)
//   - it is a later calendar day than the first day the app showed with a team
//   - it was not hidden: "Not now" waits 30 days, a second "Not now" is final, Install and "Got it" are final
//   - the app is not already installed (`isStandalone`)
// And the browser can install it: Chrome, Edge and Samsung Internet send `beforeinstallprompt` (we keep it),
// iPhone and iPad Safari get manual steps (`isIosSafari`). Anywhere else the card stays silent.
import { dayKey } from "./utils.js";

export const COOLDOWN_DAYS = 30;
export const MAX_DISMISSALS = 2; // after this many "Not now" the card never comes back

// ─── What the browser tells us ──────────────────────────────────────────────
// The event can arrive before the app has mounted, so it is caught here, when this file is first loaded.
let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); // no browser banner: we show our own card and call prompt() when it is tapped
    deferred = e;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
}

/** The saved install event, or null. It can be used once. */
export const getInstallEvent = () => deferred;
export function clearInstallEvent() {
  deferred = null;
  notify();
}
export function subscribeInstall(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Already running as an installed app (home-screen icon, desktop app window)? */
export function isStandalone(win = typeof window === "undefined" ? undefined : window) {
  try {
    if (win?.navigator?.standalone === true) return true; // iOS home-screen app
    if (typeof win?.matchMedia !== "function") return false;
    return ["standalone", "minimal-ui", "fullscreen", "window-controls-overlay"].some(
      m => win.matchMedia(`(display-mode: ${m})`).matches,
    );
  } catch {
    return false;
  }
}

// Other iPhone browsers and apps that show web pages. They either can't add to the home screen or put it in
// a different menu, so no steps are shown there (the card stays silent).
const NOT_SAFARI =
  /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|Brave|YaBrowser|Whale|FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|MicroMessenger|Twitter|LinkedInApp|Pinterest|TikTok|Telegram|Discord/i;

/** iPhone or iPad running Safari itself (an iPad in "desktop site" mode sends a Mac user agent, so touch points decide). */
export function isIosSafari(nav = typeof navigator === "undefined" ? undefined : navigator) {
  const ua = nav?.userAgent || "";
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints || 0) > 1);
  if (!ios || NOT_SAFARI.test(ua)) return false;
  // Web views inside other apps have no "Safari/" token
  return /Version\/[\d.]+/.test(ua) && /Safari\//.test(ua);
}

// ─── The rules ──────────────────────────────────────────────────────────────
/** "YYYY-MM-DD" plus `days`, in local time. */
export function addDays(day, days) {
  const [y, m, d] = day.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + days));
}

/** May the card show today? `install` is the saved note, `today` a dayKey. Day keys sort as text. */
export function installDue({ install, today, hasTeam }) {
  if (!hasTeam || install.stop) return false;
  if (!install.since || install.since >= today) return false; // first visit (or first day) with a team
  if (install.until && install.until > today) return false; // still resting after "Not now"
  return true;
}

/** The first day the app showed with a team is remembered once. */
export const markSeen = (install, today) => (install.since ? install : { ...install, since: today });
/** "Not now": rest for 30 days; the second time is final. */
export function markNotNow(install, today) {
  const n = Math.min(install.n + 1, 9);
  return n >= MAX_DISMISSALS
    ? { ...install, n, until: null, stop: true }
    : { ...install, n, until: addDays(today, COOLDOWN_DAYS) };
}
/** Installed, or told how and said "Got it": never show again. */
export const markDone = install => ({ ...install, stop: true });

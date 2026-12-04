/**
 * Picking up a new version of the app after a deploy (works with public/sw.js).
 *
 * - Each time the app comes back on screen, ask the browser to check for a new service worker
 *   (an installed phone app can stay open for days without that).
 * - When a new version takes over, the page still runs the old code. It is NOT reloaded then, so
 *   nobody loses what they're reading. It reloads when the app comes back on screen after being
 *   away for a while (AWAY_MS). A quick switch to another app and back (checking a text, a share
 *   sheet) never reloads, so nothing in progress is lost; the old code keeps working until then.
 * - The very first install (nothing was in control before) never reloads: the page is already new.
 *   A worker that is already active also counts as "in control", even if this page isn't controlled
 *   (after a hard refresh), so a later update there still gets picked up.
 *
 * Everything is passed in, so tests can use fakes (`now` is the clock).
 */
export const AWAY_MS = 5 * 60 * 1000; // 5 minutes off screen counts as "came back later"

export function watchForUpdates({ serviceWorker, document, registration, reload, now = () => Date.now() }) {
  let controlled = Boolean(serviceWorker.controller || registration.active);
  let newVersionWaiting = false;
  let reloaded = false;
  let hiddenAt = null; // when the app last went off screen

  serviceWorker.addEventListener("controllerchange", () => {
    if (controlled) newVersionWaiting = true;
    controlled = true;
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") {
      hiddenAt = now();
      return;
    }
    const awayLong = hiddenAt !== null && now() - hiddenAt >= AWAY_MS;
    hiddenAt = null;
    if (newVersionWaiting && awayLong && !reloaded) {
      reloaded = true;
      reload();
      return;
    }
    try {
      const check = registration.update();
      if (check && typeof check.catch === "function") check.catch(() => {}); // offline: try next time
    } catch {}
  });
}

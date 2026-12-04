/**
 * Picking up a new version of the app after a deploy (works with public/sw.js).
 *
 * - Each time the app comes back on screen, ask the browser to check for a new service worker
 *   (an installed phone app can stay open for days without that).
 * - When a new version takes over, the page still runs the old code. It is NOT reloaded then, so
 *   nobody loses what they're reading. It reloads the next time the app comes back on screen.
 * - The very first install (nothing was in control before) never reloads: the page is already new.
 *
 * Everything is passed in, so tests can use fakes.
 */
export function watchForUpdates({ serviceWorker, document, registration, reload }) {
  let controlled = Boolean(serviceWorker.controller);
  let newVersionWaiting = false;
  let reloaded = false;

  serviceWorker.addEventListener("controllerchange", () => {
    if (controlled) newVersionWaiting = true;
    controlled = true;
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (newVersionWaiting && !reloaded) {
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

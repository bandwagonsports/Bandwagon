// Network helper: every call to our own /api gives up after a while instead of waiting forever
// (a phone on a bad signal can leave a request hanging for minutes with no error).

/** Scores, rosters and team lists: the server answers in a few seconds even when ESPN is slow. */
export const TIMEOUT_MS = 20_000;
/** Recaps: the server allows itself 45 s (api/get-meat.js RECAP_DEADLINE_MS), so wait a little longer. */
export const RECAP_TIMEOUT_MS = 55_000;

/** fetch(), but it throws (like a network error) if no answer arrives within `ms`. */
export async function fetchWithTimeout(url, init, ms = TIMEOUT_MS) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

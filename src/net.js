// Network helper: every call to our own /api gives up after a while instead of waiting forever
// (a phone on a bad signal can leave a request hanging for minutes with no error).

/** Scores, rosters and team lists: the server answers in a few seconds even when ESPN is slow. */
export const TIMEOUT_MS = 20_000;
/** Recaps: the server allows itself 45 s (api/get-meat.js RECAP_DEADLINE_MS), so wait a little longer. */
export const RECAP_TIMEOUT_MS = 55_000;

// Every request made here can be cancelled together (see cancelInFlight), and is remembered until it ends.
let everything = new AbortController();
const inFlight = new Set();

/**
 * Starts the time limit. The returned signal aborts when the time is up, when `outer` (a caller's own
 * signal) aborts, or when cancelInFlight() is called.
 */
function limit(outer, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  const onAbort = () => ctl.abort();
  const sources = [outer, everything.signal].filter(Boolean);
  for (const s of sources) {
    if (s.aborted) ctl.abort();
    else s.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: ctl.signal,
    done: () => {
      clearTimeout(timer);
      for (const s of sources) s.removeEventListener("abort", onAbort);
    },
  };
}

/** Runs one request under a time limit and remembers it while it's running. */
function run(outer, ms, go) {
  const t = limit(outer, ms);
  const p = go(t.signal).finally(t.done);
  inFlight.add(p);
  const forget = () => inFlight.delete(p);
  p.then(forget, forget);
  return p;
}

/**
 * Cancels every request in flight and resolves once they've all ended (plus a moment for the service
 * worker to finish any save it had started). "Clear my data" uses this so nothing refills what it clears.
 */
export async function cancelInFlight() {
  const running = [...inFlight];
  everything.abort();
  everything = new AbortController();
  await Promise.allSettled(running);
  await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
}
const SETTLE_MS = 500;

/** fetch(), but it throws (like a network error) if no answer arrives within `ms`. */
export function fetchWithTimeout(url, init, ms = TIMEOUT_MS) {
  return run(init?.signal, ms, signal => fetch(url, { ...init, signal }));
}

/**
 * fetch() plus reading the JSON body, all inside one time limit. Reading the body is part of the wait:
 * a server that sends the headers and then stalls would otherwise hang forever once the timer was cleared.
 * Resolves { res, data }. `data` is the parsed body; for an error status (not ok) it is null when the
 * body isn't JSON. Throws on a network error, a timeout, a cancel, or a 2xx answer whose body isn't JSON.
 */
export function fetchJSONWithTimeout(url, init, ms = TIMEOUT_MS) {
  return run(init?.signal, ms, async signal => {
    const res = await fetch(url, { ...init, signal });
    const data = res.ok ? await res.json() : await res.json().catch(() => null);
    return { res, data };
  });
}

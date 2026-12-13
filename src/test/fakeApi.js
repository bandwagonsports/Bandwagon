// A fake /api for the React tests: replaces window.fetch with answers the test controls.
// Nothing here talks to ESPN or Google.
import { vi } from "vitest";

const DAY = 86400000;

export const TEAM_LISTS = {
  NFL: [
    {
      sport: "NFL",
      id: "6",
      name: "Cowboys",
      full: "Dallas Cowboys",
      city: "Dallas",
      abbr: "DAL",
      color: "#003594",
      accent: "#869397",
    },
    {
      sport: "NFL",
      id: "12",
      name: "Chiefs",
      full: "Kansas City Chiefs",
      city: "Kansas City",
      abbr: "KC",
      color: "#e31837",
      accent: "#ffb81c",
    },
    {
      sport: "NFL",
      id: "21",
      name: "Eagles",
      full: "Philadelphia Eagles",
      city: "Philadelphia",
      abbr: "PHI",
      color: "#004c54",
      accent: "#a5acaf",
    },
  ],
  NBA: [
    {
      sport: "NBA",
      id: "2",
      name: "Celtics",
      full: "Boston Celtics",
      city: "Boston",
      abbr: "BOS",
      color: "#007a33",
      accent: "#ba9653",
    },
    {
      sport: "NBA",
      id: "13",
      name: "Lakers",
      full: "Los Angeles Lakers",
      city: "Los Angeles",
      abbr: "LAL",
      color: "#552583",
      accent: "#fdb927",
    },
  ],
  SOCCER: [
    {
      sport: "ENG1",
      id: "359",
      name: "Arsenal",
      full: "Arsenal",
      city: "Premier League",
      abbr: "ARS",
      color: "#e20520",
      accent: "#ffffff",
    },
    {
      sport: "ESP1",
      id: "1068",
      name: "Atlético",
      full: "Atlético Madrid",
      city: "La Liga",
      abbr: "ATM",
      color: "#cb3524",
      accent: "#ffffff",
    },
  ],
};

export const pick = (sport, id) => {
  const t = Object.values(TEAM_LISTS)
    .flat()
    .find(x => x.sport === sport && x.id === id);
  return { ...t };
};

export function scoresFor(name, { now = Date.now(), next = true } = {}) {
  const lastGame = {
    id: "g1",
    date: new Date(now - DAY).toISOString(),
    completed: true,
    result: "W",
    teamScore: 39,
    oppScore: 38,
    homeAway: "away",
    opponent: "Somebody Else",
    oppAbbr: "SOM",
  };
  const nextGame = next
    ? {
        id: "g2",
        date: new Date(now + 3 * DAY).toISOString(),
        completed: false,
        homeAway: "home",
        opponent: `${name} Next Opponent`,
        oppAbbr: "NXT",
      }
    : null;
  return {
    teamName: name,
    record: "4-7",
    recordLabel: "This season",
    lastGame,
    nextGame,
    games: [lastGame, nextGame].filter(Boolean),
  };
}

export const meatFor = name => ({
  whatYouMissed: `${name} won a wild one 39-38 last night.`,
  hotTakes: [
    { label: "OFFENSE", rating: "B+", take: "Scored plenty." },
    { label: "DEFENSE", rating: "D", take: "Gave up plenty." },
  ],
  waterCooler: "- One-point win.\n- Big game next week.",
});

/**
 * A fetch Response stand-in. `offline: true` mimics the service worker answering from its saved copy;
 * `headers` adds any others (e.g. { "X-Bandwagon-Partial": "1" }).
 */
export function reply(body, { status = 200, offline = false, date, headers: extra = {} } = {}) {
  const headers = new Map(Object.entries(extra).map(([k, v]) => [k.toLowerCase(), v]));
  if (offline) {
    headers.set("x-bandwagon-offline", "1");
    headers.set("date", new Date(date ?? Date.now()).toUTCString());
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    headers: { get: k => headers.get(String(k).toLowerCase()) ?? null },
  };
}

/**
 * Installs a fake fetch. `routes` can override any endpoint with a function (url, init) → reply/Promise.
 * Defaults: team lists from TEAM_LISTS, scores and recaps for any team named after its id.
 * Returns the vi.fn so tests can look at the calls.
 */
export function installFakeApi(routes = {}) {
  const fn = vi.fn(async (url, init) => {
    const u = new URL(String(url), "http://localhost");
    const route = u.pathname.replace(/^\/api\//, "");
    if (routes[route]) return routes[route](u, init);
    if (route === "teams") {
      const list = TEAM_LISTS[u.searchParams.get("sport")];
      return list ? reply({ teams: list, failed: [] }) : reply({ error: "x", teams: [] }, { status: 400 });
    }
    const t = Object.values(TEAM_LISTS)
      .flat()
      .find(x => x.sport === u.searchParams.get("sport") && x.id === u.searchParams.get("teamId"));
    if (route === "scores") return reply(scoresFor(t?.name || "Team"));
    if (route === "get-meat") return reply(meatFor(t?.name || "Team"));
    return reply({ error: "not found" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

/** Saves picks the way the app does, so a test can start already "onboarded". */
export function seedSaved({
  groups = ["NFL"],
  picks = [pick("NFL", "21")],
  streak = 0,
  lastCheckIn = null,
  install,
} = {}) {
  localStorage.setItem("bandwagon_v1", JSON.stringify({ v: 2, groups, picks, streak, lastCheckIn, install }));
}

export const savedState = () => JSON.parse(localStorage.getItem("bandwagon_v1") || "null");

/**
 * A fresh copy of the App for each test. The team picker keeps loaded team lists in a module-level
 * cache (src/components/Onboarding.jsx), so without a fresh module one test's lists leak into the next.
 */
export async function freshApp() {
  vi.resetModules();
  return (await import("../App.jsx")).default;
}

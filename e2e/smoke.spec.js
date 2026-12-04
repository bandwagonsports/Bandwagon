// Smoke test of the core flow in a real browser, against the built site:
// pick a sport → search and pick a team → see the recap and next game → it's remembered after a reload.
// The /api routes are faked here (Vercel's functions don't run under `vite preview`).
import { test, expect } from "@playwright/test";

const DAY = 86400000;
const TEAMS = [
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
    id: "21",
    name: "Eagles",
    full: "Philadelphia Eagles",
    city: "Philadelphia",
    abbr: "PHI",
    color: "#004c54",
    accent: "#a5acaf",
  },
];
const SCORES = {
  teamName: "Philadelphia Eagles",
  record: "4-7",
  lastGame: {
    id: "1",
    date: new Date(Date.now() - DAY).toISOString(),
    completed: true,
    result: "W",
    teamScore: 39,
    oppScore: 38,
    homeAway: "away",
    opponent: "Dallas Cowboys",
    oppAbbr: "DAL",
  },
  nextGame: {
    id: "2",
    date: new Date(Date.now() + 3 * DAY).toISOString(),
    completed: false,
    homeAway: "away",
    opponent: "Arizona Cardinals",
    oppAbbr: "ARI",
  },
  games: [],
};
const MEAT = {
  whatYouMissed: "The Eagles edged the Cowboys 39-38 in Dallas.",
  hotTakes: [{ label: "OFFENSE", rating: "A", take: "Thirty-nine points will do." }],
  waterCooler: "- One-point win in Dallas.\n- Arizona is next.",
};

test("pick a team, see its recap, and come back to it", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", e => pageErrors.push(e.message));
  const apiCalls = [];
  await page.route("**/api/**", route => {
    const url = new URL(route.request().url());
    apiCalls.push(url.pathname + url.search);
    const body =
      url.pathname === "/api/teams" ? { teams: TEAMS, failed: [] } : url.pathname === "/api/scores" ? SCORES : MEAT;
    return route.fulfill({ json: body });
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: /pick your\s*sports/i })).toBeVisible();
  await page.getByRole("button", { name: /^NFL/ }).click();
  await page.getByRole("button", { name: /^Continue/ }).click();

  await page.getByRole("searchbox", { name: /search nfl teams/i }).fill("eagl");
  await expect(page.getByRole("button", { name: /^Dallas Cowboys/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Philadelphia Eagles/ }).click();
  await page.getByRole("button", { name: "Let's Go!" }).click();

  // Team home: recap from the API, next game, hot takes
  await expect(page.getByText(MEAT.whatYouMissed)).toBeVisible();
  await expect(page.getByText("@ Arizona Cardinals")).toBeVisible();
  await expect(page.getByText("Thirty-nine points will do.")).toBeVisible();
  expect(apiCalls).toEqual(
    expect.arrayContaining([
      "/api/teams?sport=NFL",
      "/api/scores?teamId=21&sport=NFL",
      "/api/get-meat?teamId=21&sport=NFL",
    ]),
  );

  // Another tab
  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Water Cooler" }).click();
  await expect(page.getByText("Arizona is next.")).toBeVisible();

  // Picks are saved in this browser: a reload goes straight back to the team
  await page.reload();
  await expect(page.getByText(MEAT.whatYouMissed)).toBeVisible();
  await expect(page.getByRole("group", { name: "Your teams" }).getByRole("button", { name: /Eagles/ })).toBeVisible();

  expect(pageErrors).toEqual([]);
});

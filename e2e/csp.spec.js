// The site's Content-Security-Policy, in a real browser: using the app normally must never trip it.
// `vite preview` sends the same headers as Vercel (vite.config.mjs reads them from vercel.json), so a script,
// style, font or request the CSP would block on the real site is caught here first.
// The /api routes are faked (Vercel's functions don't run under `vite preview`).
// The functions passed to addInitScript/evaluate run inside the page, where window and document exist:
/* eslint-env browser */
import { test, expect } from "@playwright/test";

const DAY = 86400000;
const TEAMS = [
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
const lastGame = {
  id: "1",
  date: new Date(Date.now() - DAY).toISOString(),
  completed: true,
  result: "W",
  teamScore: 39,
  oppScore: 38,
  homeAway: "away",
  opponent: "Dallas Cowboys",
  oppAbbr: "DAL",
};
const nextGame = {
  id: "2",
  date: new Date(Date.now() + 3 * DAY).toISOString(),
  completed: false,
  homeAway: "away",
  opponent: "Arizona Cardinals",
  oppAbbr: "ARI",
};
const API = {
  "/api/teams": { teams: TEAMS, failed: [] },
  "/api/scores": { teamName: "Philadelphia Eagles", record: "4-7", lastGame, nextGame, games: [lastGame, nextGame] },
  "/api/get-meat": {
    whatYouMissed: "The Eagles edged the Cowboys 39-38 in Dallas.",
    hotTakes: [{ label: "OFFENSE", rating: "A", take: "Thirty-nine points will do." }],
    waterCooler: "- One-point win in Dallas.\n- Arizona is next.",
  },
  "/api/roster": { roster: [{ pos: "Quarterback", players: [{ id: "1", name: "Jalen Hurts", position: "QB" }] }] },
};

/** Records every CSP violation the page reports, from the very first script on each page load. */
async function watchCsp(page) {
  const fromConsole = [];
  page.on("console", m => {
    if (/Content Security Policy/i.test(m.text())) fromConsole.push(m.text());
  });
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", e =>
      window.__csp.push(`${e.violatedDirective} blocked ${e.blockedURI || "inline"} (${e.sourceFile}:${e.lineNumber})`),
    );
  });
  return {
    fromConsole,
    fromPage: () => page.evaluate(() => window.__csp),
  };
}

test("the CSP header is really sent, and using the app never violates it", async ({ page }) => {
  const csp = await watchCsp(page);
  const pageErrors = [];
  page.on("pageerror", e => pageErrors.push(e.message));
  await page.route("**/api/**", route => {
    const body = API[new URL(route.request().url()).pathname];
    return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { error: "not found" } });
  });

  // The same headers as on Vercel (otherwise this test would prove nothing)
  const home = await page.goto("/");
  const headers = home.headers();
  expect(headers["content-security-policy"]).toContain("script-src 'self'");
  expect(headers["cross-origin-opener-policy"]).toBe("same-origin");

  // First run: pick a sport and a team
  await page.getByRole("button", { name: /^NFL/ }).click();
  await page.getByRole("button", { name: /^Continue/ }).click();
  await page.getByRole("button", { name: /^Philadelphia Eagles/ }).click();
  await page.getByRole("button", { name: "Let's Go!" }).click();
  await expect(page.getByText("The Eagles edged the Cowboys 39-38 in Dallas.")).toBeVisible();

  // Every section, the streak panel and Settings
  const sections = page.getByRole("navigation", { name: "Sections" });
  for (const [tab, shows] of [
    ["Schedule", page.getByRole("heading", { name: "Eagles schedule" })],
    ["Roster", page.getByRole("button", { name: /^Quarterback/ })],
    ["Water Cooler", page.getByText("Arizona is next.")],
  ]) {
    await sections.getByRole("button", { name: tab }).click();
    await expect(shows).toBeAttached();
  }
  await page.getByRole("button", { name: /^Streak:/ }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await page.keyboard.press("Escape");

  // A plain page (legal pages have their own stylesheet), then back to the app after a reload
  const privacy = await page.goto("/privacy.html");
  expect(privacy.headers()["content-security-policy"]).toContain("default-src 'self'");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("The Eagles edged the Cowboys 39-38 in Dallas.")).toBeVisible();

  expect(await csp.fromPage()).toEqual([]);
  expect(csp.fromConsole).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test("the check itself works: an inline script is blocked and reported", async ({ page }) => {
  const csp = await watchCsp(page);
  await page.route("**/api/**", route => route.fulfill({ json: { teams: TEAMS, failed: [] } }));
  await page.goto("/");
  await page.evaluate(() => {
    window.__ran = false;
    const s = document.createElement("script");
    s.textContent = "window.__ran = true";
    document.head.appendChild(s);
  });
  await expect.poll(() => csp.fromPage()).toEqual([expect.stringMatching(/^script-src/)]);
  expect(await page.evaluate(() => window.__ran)).toBe(false);
});

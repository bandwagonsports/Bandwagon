# Bandwagon

Bandwagon ([bandwagon.news](https://bandwagon.news)) helps casual fans catch up on their teams without watching the games:
scores, schedules and rosters from ESPN, plus a short AI recap ("What You Missed", Hot Takes and Water Cooler
talking points) written by Google Gemini from the real results.

- **Frontend:** React, built with [Vite](https://vite.dev). Entry page `index.html` (project root) → `src/index.jsx`.
  Files with JSX use `.jsx`. Static files in `public/` are copied as-is, including the offline service worker `sw.js`.
  Build settings: `vite.config.mjs`; Vercel's build settings are in `vercel.json` (`framework`, `buildCommand`, `outputDirectory`).
- **API:** Vercel serverless functions in `api/`. Files starting with `_` are shared helpers, not routes.
  - `/api/scores`, `/api/roster`, `/api/teams`: ESPN data (no key needed), cached at Vercel's CDN.
  - `/api/get-meat`: the AI recap (Gemini), cached per team until the next game is over (1 hour to 1 day).
  - `/api/check`: one-click check that every league's team list still loads from ESPN.
- Saved picks and streaks live only in the visitor's browser (localStorage). There is no database or account.

## Setup

Requires **Node.js 24** (matches the Vercel project's setting; pinned in `package.json` → `engines` and in CI).

```
npm ci
```

## Running locally

The Vite dev server alone (`npm run dev`) has no `/api` routes. To run the app **and** the API together, use the
Vercel CLI (it starts Vite for you):

```
npm install -g vercel
vercel link          # once: connect this folder to the Vercel project
vercel env pull .env.local   # once: copies the project's settings into .env.local (git-ignored, never commit it)
vercel dev           # app + API at http://localhost:3000
```

Without `GEMINI_API_KEY`, everything works except recaps.

## Environment variables

Set in Vercel → Settings → Environment Variables. `.env.example` lists the names (no values).

| Name                                                                                             | Required           | What it does                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GEMINI_API_KEY`                                                                                 | Yes, for recaps    | Google AI Studio API key.                                                                                                                                                                                                                                                                                                                                                |
| `GEMINI_MODEL`                                                                                   | No                 | Primary model. Default `gemini-3.5-flash-lite`.                                                                                                                                                                                                                                                                                                                          |
| `GEMINI_FALLBACK_MODEL`                                                                          | No                 | Used when the primary is busy, rate limited or retired. Default `gemini-2.5-flash-lite`; empty turns it off.                                                                                                                                                                                                                                                             |
| `GEMINI_DAILY_LIMIT`                                                                             | No                 | Gemini calls per day for the whole site (default 900; a recap uses 2). Resets at midnight Pacific.                                                                                                                                                                                                                                                                       |
| `GEMINI_VISITOR_DAILY_LIMIT`                                                                     | No                 | Gemini calls one visitor may cause per day (default 20, about 10 recaps). An IPv6 visitor is their whole /64 network. Over it, the app says recaps resume tomorrow.                                                                                                                                                                                                      |
| `GEMINI_NETWORK_DAILY_LIMIT`                                                                     | No                 | Gemini calls one whole IPv4 /24 or IPv6 /48 network may cause per day (default 60, about 30 recaps), so a handful of addresses in one place can't use the site's budget.                                                                                                                                                                                                 |
| `GEMINI_RESERVE_PERCENT`                                                                         | No                 | Share of `GEMINI_DAILY_LIMIT` (default 25%) kept for new visitors: someone who has used at most one recap today, in a network that has too. Heavier users stop at the rest. `0` turns it off.                                                                                                                                                                            |
| `GEMINI_PREVIEW_DAILY_LIMIT`                                                                     | No                 | Calls a day that Vercel previews and local runs may take from the site's budget (default 50). Previews and Production share one site-wide count because they share one Google key.                                                                                                                                                                                       |
| `RECAP_RATE_LIMIT`                                                                               | No                 | Recap requests one visitor may make per 10 minutes (default 30).                                                                                                                                                                                                                                                                                                         |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) | Yes, in Production | Shared counters for the limits above (Upstash free tier; Vercel's Upstash integration adds the `KV_` names). **Production makes no new Gemini calls without them** (logged loudly as `REDIS UNAVAILABLE IN PRODUCTION`; recaps already cached or saved are still served), since each server would otherwise count on its own. Previews and local runs work without them. |

## Commands

| Command               | What it does                                                                                                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`        | ESLint (React hooks rules and accessibility checks); fails on any warning.                                                                                              |
| `npm run test:api`    | The older tests in `tests/*.test.mjs` (Node's built-in test runner, no network).                                                                                        |
| `npm test`            | Vitest: screens in `src/**/*.test.jsx` and API handlers in `tests/handlers/` (fake ESPN/Gemini).                                                                        |
| `npm run test:e2e`    | Playwright smoke test (`e2e/`): builds the site and clicks through it in Chrome, `/api` faked.                                                                          |
| `npm run test:all`    | All three of the above. First time on a new computer: `npx playwright install chromium`.                                                                                |
| `npm run build`       | Production build into `build/` (Vite), then the build check below.                                                                                                      |
| `npm run check:build` | After a build: fails on inline `<script>` tags (the CSP would block them), a missing `sw.js`/`assets/`, or a `sw.js` the build didn't fill in (`scripts/sw-build.mjs`). |
| `npm run preview`     | Serve the built `build/` folder locally (no `/api`).                                                                                                                    |
| `npm run format`      | Reformat everything with Prettier. `npm run format:check` only checks.                                                                                                  |
| `npm run dev`         | Vite dev server only (no `/api`; use `vercel dev` instead).                                                                                                             |

## Deploying

1. Commit and push to GitHub (`main`).
2. GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, lint, the Prettier check, all tests, the build, the build check and the Playwright smoke test.
   Other branches get the same check plus their own Vercel preview address, for testing before merging.
3. Vercel builds and deploys the push automatically (about 1–2 minutes), then it's live on bandwagon.news.
4. Check the live site, and visit `/api/check` after deploys that touch ESPN code (`badCount` should be 0).

Changes to environment variables only apply after the next deploy.

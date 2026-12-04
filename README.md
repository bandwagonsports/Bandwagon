# Bandwagon

Bandwagon ([bandwagon.news](https://bandwagon.news)) helps casual fans catch up on their teams without watching the games:
scores, schedules and rosters from ESPN, plus a short AI recap ("What You Missed", Hot Takes and Water Cooler
talking points) written by Google Gemini from the real results.

- **Frontend:** React (Create React App) in `src/`, static files in `public/` (including the offline service worker `sw.js`).
- **API:** Vercel serverless functions in `api/`. Files starting with `_` are shared helpers, not routes.
  - `/api/scores`, `/api/roster`, `/api/teams`: ESPN data (no key needed), cached at Vercel's CDN.
  - `/api/get-meat`: the AI recap (Gemini), cached 1 hour per team.
  - `/api/check`: one-click check that every league's team list still loads from ESPN.
- Saved picks and streaks live only in the visitor's browser (localStorage). There is no database or account.

## Setup

Requires **Node.js 26** (the version Vercel uses; pinned in `package.json` → `engines`).

```
npm ci
```

## Running locally

The React dev server alone has no `/api` routes. To run the app **and** the API together, use the Vercel CLI:

```
npm install -g vercel
vercel link          # once: connect this folder to the Vercel project
vercel env pull .env.local   # once: copies the project's settings into .env.local (git-ignored, never commit it)
vercel dev           # app + API at http://localhost:3000
```

Without `GEMINI_API_KEY`, everything works except recaps.

## Environment variables

Set in Vercel → Settings → Environment Variables. `.env.example` lists the names (no values).

| Name                                                 | Required        | What it does                                                                                                                                     |
| ---------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GEMINI_API_KEY`                                     | Yes, for recaps | Google AI Studio API key.                                                                                                                        |
| `GEMINI_MODEL`                                       | No              | Primary model. Default `gemini-3.5-flash-lite`.                                                                                                  |
| `GEMINI_FALLBACK_MODEL`                              | No              | Used when the primary is busy, rate limited or retired. Default `gemini-2.5-flash-lite`; empty turns it off.                                     |
| `GEMINI_DAILY_LIMIT`                                 | No              | Gemini calls per day for the whole site (default 900; a recap uses 2). Resets at midnight Pacific.                                               |
| `RECAP_RATE_LIMIT`                                   | No              | Recap requests one visitor may make per 10 minutes (default 30).                                                                                 |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | No              | Shared counters for the two limits above (Upstash free tier, added by Vercel's Upstash integration). Without them each server counts on its own. |

## Commands

| Command            | What it does                                                                   |
| ------------------ | ------------------------------------------------------------------------------ |
| `npm run lint`     | ESLint (React hooks rules and accessibility checks); fails on any warning.     |
| `npm run test:api` | All tests in `tests/` (Node's built-in test runner, no network).               |
| `npm run build`    | Production build into `build/`. Use `CI=true` to fail on warnings, as CI does. |
| `npm run format`   | Reformat everything with Prettier. `npm run format:check` only checks.         |
| `npm start`        | React dev server only (no `/api`; use `vercel dev` instead).                   |

## Deploying

1. Commit and push to GitHub (`main`).
2. GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, lint, tests and a `CI=true` build.
3. Vercel builds and deploys the push automatically (about 1–2 minutes), then it's live on bandwagon.news.
4. Check the live site, and visit `/api/check` after deploys that touch ESPN code (`badCount` should be 0).

Changes to environment variables only apply after the next deploy.

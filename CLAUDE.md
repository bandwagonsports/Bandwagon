Project rules

# Project rules

## How we work

- For any UI work, read DESIGN.md first and follow it.
- Branch per change, small and focused. Never work on main. Never push or merge: I commit and push in GitHub Desktop.
- Never read, print, or save API keys or env values. Env var NAMES only. Secrets live in Vercel, never in the repo or client bundle.
- Ask before anything that changes user-facing behavior, adds a dependency, or touches auth/payments/personal data.
- Before coding a non-trivial change: show a short plan and wait for my OK.
- Don't refactor unrelated code. Don't start local preview servers.

## Definition of done (every change)

- Tests added for the change, and verified to fail when the fix is removed. Full suite, lint, Prettier, and a CI=true build all pass.
- Error, loading, empty, and offline states handled. Network calls have timeouts.
- No new secrets, inline scripts, or CSP violations. No new dependency without checking its license, maintenance, and npm audit.
- Accessibility basics: semantic HTML, labels, keyboard use, contrast.
- Cost/abuse check for anything calling a paid API: per-visitor limits, caching, a hard daily cap, fail closed.
- End of every task: commit Summary + Description, and a plain-English phone test list for the Vercel preview.

## Stack and conventions

[Vite + React, TypeScript strict if new, Vitest + React Testing Library, Playwright smoke test, ESLint (react-hooks, jsx-a11y) as errors, Prettier, GitHub Actions CI: install, lint, typecheck, test, build.]

## Security and legal

- Validate all input server-side with allowlists. Generic error messages to clients, details in server logs.
- Security headers (CSP, HSTS, COOP/CORP, no framing). Privacy policy, terms, and accessibility statement must match actual behavior.
- Disclose AI-generated content. No claims of affiliation with brands, teams, or leagues. Flag legal questions for a lawyer rather than deciding them.

## Review cadence

- Independent review in a fresh session before each merge to main: Severity | File:line | Issue | Fix, with exact quoted lines.
- Preview test on my phone before every merge. Rollback plan: promote the last good Vercel deployment, then revert the merge.

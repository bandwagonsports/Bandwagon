# Bandwagon roadmap

Rules: one branch per change, one commit per change. Test the Vercel preview on a phone before merging. Rollback = Vercel "Promote to Production" on the last good deployment, then revert the merge in GitHub Desktop.

## Done

- Vite migration, service worker hardening, hardening 1-5 (rate limits, cost caps, Redis, headers, CSP)
- DESIGN.md and motion test, UI audit fixes (tap targets, focus, contrast shapes, reduced motion)
- Privacy page, Claude Code guardrails (secrets hook, main-branch hook, allowlist, /done-check, review agents)

## Release A: safety and legal

- [ ] Legal and content review: ESPN unofficial API terms, trademarks and a "not affiliated" notice, AI-content disclosure, privacy page vs. real behavior (including Upstash counters), accessibility claims, unconfirmed commitments such as the 5-business-day reply
- [ ] Consult a lawyer for a once-over
- [ ] Basic error and uptime monitoring
- [ ] Vercel: Deployment Protection (Standard), Preview-only Gemini key, Firewall rate-limit rule on /api/*, Upstash usage alerts
- [ ] Phone checks on the live site: fonts, tap targets, calendar shapes, Reduce Motion, airplane mode, share sheet, home-screen install, one screen-reader pass

## Release B: polish (one branch, e.g. release-polish-1)

- [x] Safe-area padding on onboarding and streak panel
- [x] Refresh DESIGN.md "Known gaps"
- [x] Reduced-motion versions for the six remaining selectors
- [ ] Success pulse, skeleton loading, recap reveal, icon cross-fades, team accent colors, share card, install prompt
- [ ] Remaining Lows from the UI audit (optional)

## Release C: upgrades (after a few clean production days)

- [ ] ESLint 10 and lucide-react 1.x together
- [ ] React 19 alone
- [ ] Remove CSP 'unsafe-inline' by moving CSS out of src/theme.js into a .css file

## Release D: features

- [ ] Notifications, accounts, new ideas

## Housekeeping

- [ ] Install Git for Windows so /done-check can read diffs
- [ ] Uninstall the claude-code-setup plugin
- [ ] Move old unprotected API copies and the stray index.html in the parent folder to a backup outside the repo
- [ ] Keep the Gemini key out of chat and the repo

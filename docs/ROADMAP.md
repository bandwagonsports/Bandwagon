# Bandwagon roadmap

Rules: one branch per change, one commit per change. Test the Vercel preview on a phone before merging. Rollback = Vercel "Promote to Production" on the last good deployment, then revert the merge in GitHub Desktop.

## Done

- Vite migration, service worker hardening, hardening 1-5 (rate limits, cost caps, Redis, headers, CSP)
- DESIGN.md and motion test, UI audit fixes (tap targets, focus, contrast shapes, reduced motion)
- Privacy page, Claude Code guardrails (secrets hook, main-branch hook, allowlist, /done-check, review agents)

## Release A: safety and legal

- [x] Legal and content review of the code and the three legal pages (privacy page vs. real behavior, accessibility claims, AI-content disclosure, "not affiliated" notice; fixed in legal-fixes-1)
- [ ] Still open from that review: skim ESPN's terms (unofficial API), and a lawyer's once-over of the legal pages, trademarks and the unconfirmed 5-business-day reply
- [ ] Basic error and uptime monitoring
- [ ] Vercel: Deployment Protection (Standard), Preview-only Gemini key, Firewall rate-limit rule on /api/*, Upstash usage alerts
- [ ] Phone checks on the live site: fonts, tap targets, calendar shapes, Reduce Motion, airplane mode, share sheet, home-screen install, one screen-reader pass

## Release B: polish (release-polish-1 to 5, then release-cleanup-1)

- [x] Safe-area padding on onboarding and streak panel
- [x] Refresh DESIGN.md "Known gaps"
- [x] Reduced-motion versions for the six remaining selectors
- [x] Success pulse, skeleton loading, recap reveal, icon cross-fades
- [x] Team accent colors, share card, install prompt, recap score check
- [x] Moved to the cleanup branch (release-cleanup-1): share sheet fits small phones (scrolls, Share button always reachable), badge letters at 7:1, a failed Champions League request marks the schedule incomplete, accessibility page updated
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

## Where we left off

**Release C order** (after a few clean production days):

1. ESLint 10 and lucide-react 1.x together
2. React 19 alone
3. Remove CSP 'unsafe-inline' (move CSS out of src/theme.js into a .css file)

**My open items**

- [ ] Send a test email to bandwagonsportsapp@gmail.com
- [ ] Skim ESPN's terms
- [ ] Vercel: Deployment Protection (Standard)
- [ ] Vercel: a Preview-only Gemini key, separate from Production
- [ ] Vercel: a Firewall rate-limit rule on /api/*
- [ ] Upstash usage alerts
- [ ] Phone checks on the live site, including the install card the day after first use

**Release D:** notifications, accounts.

**Known gaps worth revisiting** (details in DESIGN.md "Known gaps")

- Record exemption in the recap score check (a made-up score equal to the record passes)
- Soccer penalty shootouts (a shootout score in a recap is dropped)
- :has() on old Chromium (install card stays tabbable behind the share sheet and player dialog)
- iOS install detection edge cases (iPad desktop-site mode, SFSafariViewController, Brave)
- Old offline copies lacking scheduleIncomplete (service worker cache bw-api-v3; not bumped on purpose)
- Trademark and legal questions for a lawyer, including the suggested wording about the recap score check for privacy.html and terms.html
- Lawyer question: does the accessibility page's "we aim to meet WCAG 2.2 AA" wording create any obligation?
- Lawyer question: does the 5-business-day reply promise (accessibility page) create any obligation?
- Suggested wording for **privacy.html**, to go after line 71 ("A second AI pass checks recaps against the scores..."). Not yet applied; for a lawyer to review:
  > We also compare any game scores written in a recap with the real results in ESPN's data. This check runs on our server using only public game data. It uses nothing about you and sends nothing extra to Google. If a score doesn't match, that sentence is removed. If nothing is left, a short sentence built from the game data is shown instead. When you share a recap as a picture, the recap is left off the picture if its scores don't match.
- Suggested wording for **terms.html**, to go after line 34 (the same "A second AI pass..." sentence). Not yet applied; for a lawyer to review:
  > Bandwagon also checks the scores in a recap against game data and removes statements whose scores don't match. This check is limited. It doesn't catch other kinds of mistakes, so a recap can still be wrong. Please see "AI-written content" above.

**Open decision:** the header avatars in `Chrome.jsx` and the small Roster and Schedule badges still use 4.5:1 letters (`readableOn`), while the in-app team circle and the share picture use 7:1 (`badgeLetters`). Applying 7:1 there would be a small follow-up for consistency.

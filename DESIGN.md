# Bandwagon design

This documents Bandwagon's **own** design as it exists in the code today (`src/theme.js`, `src/components/*`), plus the rules new UI work must follow. It is not modeled on any other brand. "Known gaps" are places where the current code does not yet meet the rules below; they are listed, not fixed, here.

## 1. Current design (from the code)

### Colors (`C` in `src/theme.js`, the "Worn All-Star" palette)

| Token      | Hex       | Use                                                              |
| ---------- | --------- | ---------------------------------------------------------------- |
| `bg`       | `#1D2329` | Page background (`midnight` is the same value)                   |
| `bgCard`   | `#232B33` | Cards, sheets, chips, rows, icon buttons                         |
| `bgDeep`   | `#181E24` | Bottom nav bar                                                   |
| `cream`    | `#F4E8C1` | Primary text, icon color                                         |
| `tan`      | `#D2B48C` | Warm accent                                                      |
| `dusty`    | `#C9D6DF` | Secondary text, placeholders; borders at low alpha (`#C9D6DF33`) |
| `gold`     | `#F5C842` | Focus ring, links, toast, highlights, "C" rating                 |
| `red`      | `#DD2F52` | Backgrounds, dots, borders (white text on it passes WCAG AA)     |
| `blue`     | `#6C8EAD` | Backgrounds, dots, borders                                       |
| `redText`  | `#EC7B92` | Red used as **text** (lightened to reach 4.5:1)                  |
| `blueText` | `#92ABC2` | Blue used as **text**, "B" rating                                |
| `green`    | `#4ade80` | Success, "A" rating                                              |

Rules in use:

- Dark UI only. Text is `cream` or `dusty`; never the raw `red`/`blue` as text, use `redText`/`blueText`.
- `ratingColor()` maps grade letters: A green, B blueText, C gold, anything else redText.
- Team colors come from data. `readableOn(bg, fg)` nudges a team accent until it reaches 4.5:1 on its background. Use it for team-colored text that is not on a badge.
- Letters on every team badge (the in-app circle, the header circles, the Roster and Schedule badges, and the share picture) use `badgeLetters(bg, accent)`: 7:1, or the best black or white can do on a mid-tone color (never under 4.58:1).
- Decorative team color (card stripe, header line, "What You Missed" border) comes from `teamAccent(color, alternate)`: 3:1 on the dark surfaces, `dusty` when a team has no usable color. Team color never carries information by itself.
- A team color behind text is a wash capped by contrast: `washFor` (card title strip) and `headerWashFor` (header tint). Team circles are never dimmed.
- Surface depth comes from `bgDeep` (nav) < `bg` (page) < `bgCard` (raised), with a very faint SVG grain overlay (`GRAIN`, 3% opacity) on `.card`, `.chip`, `.trow`.
- Borders are `dusty` at 13-27% alpha (`33`, `22`, `44` hex suffixes). Gold at ~53% alpha (`88`) marks highlighted panels and the toast.

### Typography

- Body: **Barlow** (`BODY_FONT`), weights 400/500/600, self-hosted via `@fontsource` (no Google requests). Used for labels, pills, nav, sheet text, footer.
- Headings and big numbers: **Barlow Condensed** (`HEAD_FONT`), weights 400/700/800/900, for team names, buttons, chips, rows, scores.
- Sizes in use (px, from inline styles): 11, 12, 13 are the workhorses (about 66 uses), then 14, 15, 18, and display sizes 22, 26, 34+. Body copy in sheets is 13px at line-height 1.55. Small caps-style labels use 11px, weight 700-800, uppercase, letter-spacing .5-1px.
- Buttons: Barlow Condensed 15px weight 800.

### Layout and spacing

- Single mobile column, `max-width: 430px`, centered, `min-height: 100vh`. The bottom nav and sheets are fixed to the same 430px column.
- Spacing is a loose 2/4/6/8/10/12/14/16 px scale; 10, 12, 14, 8 are the most common. Stack gap between cards is 12px. Sheets pad 18px (24px plus safe-area at the bottom).
- Always respect `env(safe-area-inset-bottom)` for fixed bottom elements. The setup screens and the streak panel also keep clear of the top and side insets; use `max()` where existing padding is already generous.
- Corner radii: cards 14px, rows/chips 12px, buttons 11px, sheets 18px top corners, pills 100px, avatars 50%.

### Components (class names in `theme.js`)

| Class                      | What it is                                                                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.card`                    | Raised `bgCard` surface, radius 14, grain overlay                                                                                                                 |
| `.pill`                    | Small uppercase status tag, 11px bold                                                                                                                             |
| `.chip`, `.trow`           | Full-width tappable choice / team row, 2px translucent border                                                                                                     |
| `.tcard`                   | Full-width tappable team card                                                                                                                                     |
| `.btn`                     | Primary button, Barlow Condensed                                                                                                                                  |
| `.icon-btn`                | 44px round icon button                                                                                                                                            |
| `.text-btn`                | Borderless text button                                                                                                                                            |
| `.share-btn`               | Small gold inline action                                                                                                                                          |
| `.av-btn` / `.av`          | 62px-wide avatar button with 48px team circle and label                                                                                                           |
| `.bottom-nav` / `.bn-btn`  | Fixed bottom tab bar, icon over 11px label                                                                                                                        |
| `.sheet` + `.backdrop`     | Bottom sheet (max 88vh, scrolls) over a `#0008` scrim                                                                                                             |
| `.share-sheet`             | Share sheet: max `min(88vh, 88dvh)`; picture and notes scroll in `.share-body`, the Share button sits in `.share-foot` (safe-area padding) and never scrolls away |
| `.toast-region` / `.toast` | Gold-bordered toast above the nav; behavior below                                                                                                                 |
| `.install`                 | "Install Bandwagon" card at the bottom of Home; see below                                                                                                         |
| `.footer`                  | Legal links, 11-12px, dusty/cream                                                                                                                                 |
| `.sr-only`                 | Screen-reader-only text                                                                                                                                           |

Toasts: each stays 4s plus 60ms per character, never under 5s. The countdown pauses while the pointer or keyboard focus is on it, and a 44px button dismisses it. A toast can take an action button, and then never goes away by itself (no screen passes one yet). A toast is held while the streak, settings or "Your teams" panel is open, and never shows over the setup screens; it appears, with its full time, afterwards. The toast itself takes taps; only the area around it (`.toast-region`) has `pointer-events:none`.

Install card (`InstallPrompt.jsx`, rules in `src/install.js`): a non-modal `section` labelled "Install Bandwagon" in the page flow after the Home content (so a card that turns up late moves nothing above it), and never covers the nav or a button. It takes no focus when it appears, Escape on it means "Not now", and focus moves to the page if it goes away while on it. It is hidden (CSS `:has`) while any modal dialog is open. It shows only on the Home tab, with a team picked, on a later calendar day than the first day the app showed with a team, and never in an installed app. "Not now" rests it 30 days and the second one is final; Install and "Got it" are final. Chrome, Edge and Samsung Internet get an Install button (the saved `beforeinstallprompt`), iPhone and iPad Safari get Share, then Add to Home Screen steps. It fades in with `.reveal`. The small `install` note lives in `bandwagon_v1`.

Focus: `:focus-visible` shows a 3px gold outline, 2px offset. Default `button:focus` outline is removed only because `:focus-visible` replaces it.

Icons come from `lucide-react`.

### Existing motion (all in `theme.js`)

| Class / keyframe                    | Behavior                                                                         | Where used                                                    |
| ----------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `.ai` / `su`                        | Fade in + rise 12px, .3s, `forwards`, no delay (a screen's cards enter together) | Cards on Home, Roster, Schedule, Water Cooler, Wrap, My Teams |
| `.sheet`, `.toast`                  | Fade in (`fu`), .25s / .3s                                                       | Sheets, toasts                                                |
| `.bump` / `bmp`                     | Scale 1 to 1.3 to 1, .5s                                                         | Streak flame in the header when it increments                 |
| `.pulse` / `pl`                     | Opacity 1 to .4, 1.5s infinite                                                   | Loading placeholders                                          |
| `.spin` / `spin`                    | 360deg rotation, 1s linear infinite                                              | Refresh icon while busy                                       |
| `.pop` / `pop`                      | Scale 1 to 1.12 to 1, .18s ease-out                                              | Check mark on a team just picked                              |
| `.reveal` / `fu`                    | Fade in, .25s ease-out                                                           | Recap and Weekly Wrap content when it arrives, install card   |
| `.xfade`                            | Two stacked icons, opacity cross-fade .15s                                       | Roster position arrows                                        |
| `transition: all .2s`               | On `.chip`, `.trow`; `box-shadow .2s` on `.av`                                   | Press/selected feedback                                       |
| Inline `transition: width .6s ease` | Streak progress bar                                                              | `StreakDrawer.jsx`                                            |

Reduced motion: every animated class has its own reduced version. `.ai`, `.sheet` and `.toast` become a plain .15s fade, `.bump` a .2s fade with no scaling, `.pop` and `.reveal` a .15s fade, `.xfade` keeps its .15s opacity change, `.pulse` and `.spin` stand still, and `.chip`, `.trow` and `.av` keep only a .15s color or shadow change. One global `@media (prefers-reduced-motion: reduce)` rule stays as a safety net: it sets other animation and transition durations to .01ms (including the inline streak bar), runs animations once, and removes delays and smooth scroll.

### Known gaps vs. the rules below

- `.chip`/`.trow` use `transition: all`, which should name specific properties.
- The streak bar width transition is set with an **inline style**.
- The whole stylesheet is injected as `<style>{CSS}</style>` in `App.jsx`, and `vercel.json` allows `style-src 'unsafe-inline'`. Removing `unsafe-inline` means moving CSS to a real stylesheet and replacing inline-style animation hooks (use classes or data attributes).
- Tap targets under 44px: `.share-btn` (min 32), and small text and pill buttons that set no 44px size (Onboarding back, remove and filter buttons, the Roster position toggle, the Schedule view toggle and text button, the Team Home text button, and the refresh button).
- Motion here uses only `transform` and `opacity`, so the recap and Weekly Wrap reveal is a fade rather than the wipe in principle 4, and the roster arrow cross-fade has no blur (principle 3).
- Phones have no hover, so toasts can't be paused the way they can on desktop; tapping one may pause it until you tap elsewhere.
- Toast auto-dismiss is improved (pause, dismiss button, duration scales with length) but is not claimed to be strictly WCAG 2.2.1 compliant.
- The player details panel doesn't hold toasts, so one already showing can briefly overlap it.
- Page content and footer links can scroll under a visible toast.
- The record fallback in `api/_espn.js` (`recordFromGames`, used when ESPN sends no record) counts preseason games. The share picture's win/loss run already leaves them out.
- Preseason is marked by ESPN's season type, but only `?seasontype=1` returned it in December; what the default schedule returns during preseason months is unconfirmed. Confirm in August (NFL, NBA, NHL) and during spring training (MLB) that those games are marked and kept out of the run.
- The recap score check (`api/_scorecheck.js`) never treats a number pair that matches the team's record as a game score, so a made-up result that happens to equal the record (for example "lost 4-8" when the record is 4-8) passes.
- The install card stays silent (no card at all) in: iPhone and iPad browsers other than Safari (Chrome, Firefox, Edge, Opera, Google app), in-app browsers (Instagram, Facebook, Line, etc.), desktop Safari and Firefox, and Android web views. Those either can't install the app or have no install event, so no steps are shown that might not work.
- The install card is hidden behind dialogs by CSS `:has`, which Chrome 100-104 and older Samsung Internet lack (they are inside the build target). There the card is still hidden while Settings, the streak panel and "Your teams" are open (the app does not draw it), but behind the share sheet and the roster player dialog it stays in the page and its buttons stay tabbable.
- iOS detection (`isIosSafari`) can be wrong for an iPad in desktop-site mode (sends a Mac user agent), SFSafariViewController (Safari user agent, no Add to Home Screen), and Brave on iOS (looks the same as Safari). Those can be shown steps that do not apply.
- Manifest, optional gaps (not needed to install): no `screenshots` (Android Chrome shows its compact install dialog instead of the richer one), `orientation` is `portrait` (locks tablets to portrait), and no `lang`.
- Soccer penalty-shootout scores are not checked against a shootout result: ESPN's final score is the score before penalties, so a recap that writes a shootout score (for example "won 5-4 on penalties") is judged against the level score and dropped, and a level score that was settled on penalties is only described as "finished" in the fallback sentence.
- Offline copies of `/api/scores` saved before `scheduleIncomplete` existed (service worker cache `bw-api-v3`) lack that flag, so an old copy of a soccer schedule that was missing games reads as complete. Left as is (bumping the cache name would drop every saved copy); a copy is replaced the next time the team is loaded online.
- A Champions League request counts as failed on anything except a 404 (network error, timeout, unreadable JSON, 429, 403, 5xx); a 404 or an empty list (a club not in the competition) does not. Checked by hand on 12 December 2026 (one-off script, not covered by any test, and not repeated since): for each of 4 clubs not in the competition (Brentford, Getafe, Torino, FC Augsburg; West Ham and Nantes were also tried but are not in ESPN's current league lists, so they were not requested) and for 6 clubs that are (Arsenal, Liverpool, Real Madrid, Inter, Bayern Munich, Paris Saint-Germain), both `/schedule` and `/schedule?fixture=true` on `uefa.champions`. Result: every request answered 200 with an `events` list; the clubs not in the competition had an empty list (0 events), the others had games (6 finished, 2 upcoming). No 404 was seen, so the 404 case is handled but was never observed. If ESPN starts answering anything but 200 or 404 for clubs not in the competition, those clubs would show "Schedule unavailable".
- Scores written as words or with other separators ("38 to 39", "38:39") are not detected, so they are not checked.

## 2. UX and motion principles

### Principles

1. **Confirm success with a small pulse.** A completed action gets a brief, subtle scale or glow on the thing that changed (like `.bump`, but gentler). No modals, no confetti.
2. **Grow the same element instead of swapping it.** If a button becomes a form or a row becomes a detail, expand that element in place so the user keeps their place.
3. **Cross-fade icons.** Swap icons with an opacity cross-fade. Add blur only on tiny icons (about 16px or smaller), where it reads as a morph rather than mush.
4. **Mask or wipe reveals for entrances.** New content enters through a clip/mask wipe, not a bounce or slide-and-overshoot.
5. **Dim non-focal elements.** When something needs attention (a sheet, a selection), lower the opacity of everything else instead of adding more chrome.
6. **The more often an action is used, the less it animates.** Daily check-in stays near-static: at most a tiny state change and a small pulse. Rare, meaningful moments may animate more.
7. **Large, close tap targets.** Minimum 44x44px hit area for anything tappable, with enough spacing that neighbors are not mistaken for each other.
8. **Minimize choices per screen.** One primary action per screen; push the rest into sheets or secondary views.
9. **Respond in under 400ms.** Show cached content instantly, or a skeleton. Never a blank wait.
10. **No custom rubber-banding past scroll edges.** Use native scrolling and overscroll behavior only.

### Hard rules

- Every animation is **CSS only** and respects `prefers-reduced-motion` with a **reduced version** (for example: the pulse becomes a brief color or opacity change, the wipe becomes a plain fade, a loop becomes static), not just removal. The global `.01ms` rule stays only as a safety net.
- **No animation library.** CSS keyframes and transitions only.
- **No inline-style dependence.** Do not drive animation with `style={{...}}` (delays, durations, transitions). Use classes, data attributes, or CSS custom properties set from a stylesheet, so we can drop `'unsafe-inline'` from the CSP.
- **No animation that delays content or interaction.** Content is in the DOM and usable immediately; an entrance effect must never block reading, tapping, or focusing. Keep durations short (under about 300ms for entrances, 150-200ms for feedback).

### Enforcement

`src/motion.test.js` fails if any `animation` or `transition` in the stylesheet has no `prefers-reduced-motion` coverage, and if a new animation lacks its own reduced version. The test's list of blanket-only items is empty and should stay that way.

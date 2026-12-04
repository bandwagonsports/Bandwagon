# Notifications plan (not built yet)

Written December 4, 2026. This is a plan only. Nothing here is in the app yet.

## What we want

Bandwagon is a next-day and weekly catch-up app, not a live-score app. Notifications should match that:

1. **Morning recap**: the morning after your team plays, one notification:
   "Eagles won 39–38 at Dallas. Tap for what you missed."
2. **Weekly Wrap**: Sunday evening, one notification summing up your teams' week:
   "Your week: 4 wins, 1 loss. Tap for the full wrap."

What we will **not** send: live score alerts, "game starting" alerts, more than one notification per day, or any marketing.

## How it would work

Browsers have a standard for this called **Web Push**. Bandwagon already has the piece it needs on the phone (the offline helper, `public/sw.js`). The rest:

| Piece                          | What it does                                                                 | Where                               |
| ------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------- |
| "Turn on notifications" button | Asks the browser for permission, only after the user taps it                 | Settings                            |
| Subscription                   | The browser gives us a private address to send that one device notifications | Saved on our server                 |
| Small database                 | Keeps each subscription and which teams it wants                             | Vercel KV or similar (free tier)    |
| Scheduled job                  | Each morning and on Sunday evening, checks results and sends notifications   | Vercel Cron                         |
| Push keys (VAPID)              | A key pair that proves notifications come from us                            | Private key in Vercel settings only |

### Phones

- **Android (Chrome, Edge, Samsung):** works in the browser, and also when installed.
- **iPhone/iPad:** only works when Bandwagon is **added to the Home Screen** (iOS 16.4 and newer). In Safari itself it can't. The Settings button should explain this on iPhones.
- **Desktop browsers:** work.

## Privacy changes this would need

Today Bandwagon stores **nothing** about users on the server. Notifications change that:

- We would store a push subscription (a long, random address for one device) and the team IDs it follows.
- No name, email or location. A subscription can't be linked to a person by us.
- The Privacy page must be updated **before** launch to say what is stored, why, and how to delete it.
- Turning notifications off (or "Clear my data") must delete the subscription from our server, not just stop showing it.
- Subscriptions that stop working (app removed, permission revoked) are deleted automatically when a send fails.

## Costs and limits

- Sending push notifications is free.
- The database and scheduled job fit in Vercel's free tier at small scale.
- **Gemini:** notifications must not ask Gemini for anything new. The morning text uses the score only ("Eagles won 39–38 at Dallas"). The AI recap loads when the person opens the app, as it does today. This keeps us inside the free Gemini quota.
- ESPN: the job should fetch each team's schedule once per run, no matter how many people follow that team.

## Timing

- **Morning recap:** around 8 AM in the user's own time zone. The browser tells us the time zone when the user subscribes. Only for games that finished since the last morning.
- **Weekly Wrap:** Sunday around 6 PM local time, only if at least one of the user's teams played that week.
- Soccer and other sports with morning or midday games still wait for the next morning. That keeps it a catch-up app.

## Build steps (when ready)

1. Owner creates the push keys and adds the private one to Vercel's environment settings. Claude never sees or stores it.
2. Add a database (Vercel KV or similar) from the Vercel dashboard.
3. `api/subscribe.js` and `api/unsubscribe.js`: save and delete subscriptions (team IDs checked against ESPN's lists, like every other API route).
4. Settings: "Notifications" section with the on/off button, the two notification types, and the iPhone note.
5. `public/sw.js`: show the notification, and open the right team when it's tapped.
6. `api/cron-morning.js` and `api/cron-weekly.js` with Vercel Cron schedules.
7. Update the Privacy page, then test on Android, an installed iPhone app, and desktop.
8. Launch to a few people first. Check that nobody gets duplicates or middle-of-the-night alerts.

## Decisions for the owner

- [ ] Both notification types, or start with only the Weekly Wrap? (Recommended: start with Weekly Wrap only. One a week is the least annoying, and the simplest to build.)
- [ ] OK to start storing push subscriptions on the server, with the Privacy page updated to match?
- [ ] Which database: Vercel KV (simplest, on Vercel) or another provider?

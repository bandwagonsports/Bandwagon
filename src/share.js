// Sharing: the phone's share menu when there is one, otherwise copy to the clipboard.
// The link is the plain site address: no tracking codes, nothing about the user.
import { scoreLine } from "./utils.js";

export const SITE_URL = "https://www.bandwagon.news";
const FOOTER = "Caught up on Bandwagon (AI-written recap)";

// Stand-in messages (no games yet, recap still loading): nothing worth sharing
const PLACEHOLDERS = new Set([
  "No recent games to recap yet.",
  "Check back after the next game.",
  "Recap is warming up. Try again in a minute.",
  "Nothing at the cooler yet. Check back shortly.",
  "You're offline. The recap will load when you're back online.",
  "You're offline. Talking points will load when you're back online.",
  "Today's recap limit has been reached. Recaps resume tomorrow.",
  "Talking points resume tomorrow too.",
]);
export const isShareable = s => !!String(s ?? "").trim() && !PLACEHOLDERS.has(String(s).trim());

const clean = s =>
  String(s ?? "")
    .replace(/\s+\n/g, "\n")
    .trim();

/** Text for the "What you missed" recap. */
export function recapShare(team, sport, lastGame, recap) {
  const head = lastGame ? `${team.name}: ${scoreLine(lastGame, sport)}` : `${team.name} catch-up`;
  return { title: `${team.name} recap`, text: [head, clean(recap), FOOTER].filter(Boolean).join("\n\n") };
}

/** Text for one graded hot take. */
export function takeShare(team, take) {
  return {
    title: `${team.name} hot take`,
    text: `${team.name} hot take · ${take.label}: ${take.rating}\n${clean(take.take)}\n\n${FOOTER}`,
  };
}

/** Text for the talking points (one bullet per line). */
export function pointsShare(team, waterCooler) {
  const lines = clean(waterCooler)
    .split("\n")
    .filter(l => l.trim())
    .map(l => l.replace(/^\s*[-*•]\s*/, "• "));
  return {
    title: `${team.name} talking points`,
    text: `${team.name} talking points\n${lines.join("\n")}\n\n${FOOTER}`,
  };
}

/** Everything in one block, for the clipboard (where there's no separate link field). */
export const withLink = ({ text }, url = SITE_URL) => `${text}\n${url}`;

/**
 * Share or copy. Resolves to "shared", "copied", "cancelled" (user closed the share menu) or "failed".
 * `item.files` (a picture) is sent only when the browser says it can share them; otherwise it is the text as before.
 * `nav` and `doc` are only passed in tests.
 */
export async function shareOrCopy(item, { nav = globalThis.navigator, doc = globalThis.document } = {}) {
  if (nav?.share) {
    let data = { title: item.title, text: item.text, url: SITE_URL };
    if (item.files?.length && nav.canShare && nav.canShare({ ...data, files: item.files }))
      data = { ...data, files: item.files };
    if (!nav.canShare || nav.canShare(data)) {
      try {
        await nav.share(data);
        return "shared";
      } catch (e) {
        if (e?.name === "AbortError") return "cancelled"; /* else fall back to copying */
      }
    }
  }
  const all = withLink(item);
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(all);
      return "copied";
    }
  } catch {
    /* try the older way below */
  }
  try {
    // older browsers: copy from a hidden text box
    const box = doc.createElement("textarea");
    box.value = all;
    box.setAttribute("readonly", "");
    box.style.cssText = "position:fixed;opacity:0;top:0;left:0";
    doc.body.appendChild(box);
    box.select();
    const ok = doc.execCommand("copy");
    box.remove();
    return ok ? "copied" : "failed";
  } catch {
    return "failed";
  }
}

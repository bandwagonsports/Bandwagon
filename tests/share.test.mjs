// Tests for src/share.js — run with: npm run test:api (no network, no real browser)
import { test } from "node:test";
import assert from "node:assert/strict";
import { recapShare, takeShare, pointsShare, withLink, shareOrCopy, isShareable, SITE_URL } from "../src/share.js";

const eagles = { name: "Eagles", full: "Philadelphia Eagles" };
const game = {
  completed: true,
  result: "W",
  teamScore: 39,
  oppScore: 38,
  homeAway: "away",
  oppAbbr: "DAL",
  opponent: "Dallas Cowboys",
};

test("recap text: score line, recap, and an honest AI note; no tracking in the link", () => {
  const item = recapShare(eagles, "NFL", game, "  The Eagles won a thriller.  ");
  assert.equal(item.title, "Eagles recap");
  assert.match(item.text, /^Eagles: W 39–38/);
  assert.match(item.text, /The Eagles won a thriller\./);
  assert.match(item.text, /AI-written recap/);
  assert.equal(SITE_URL, "https://www.bandwagon.news");
  assert.ok(!withLink(item).includes("?"), "no query string / tracking codes");
  assert.ok(withLink(item).endsWith(SITE_URL));
});

test("hot take and talking points text", () => {
  assert.match(
    takeShare(eagles, { label: "Offense", rating: "B+", take: "Moved the ball." }).text,
    /^Eagles hot take · Offense: B\+\nMoved the ball\./,
  );
  const pts = pointsShare(eagles, "- One\n- Two\n");
  assert.match(pts.text, /^Eagles talking points\n• One\n• Two\n/);
});

test("placeholder messages are not shareable", () => {
  assert.equal(isShareable("No recent games to recap yet."), false);
  assert.equal(isShareable("Recap is warming up. Try again in a minute."), false);
  assert.equal(isShareable("Today's recap limit has been reached. Recaps resume tomorrow."), false);
  assert.equal(isShareable("Talking points resume tomorrow too."), false);
  assert.equal(isShareable(""), false);
  assert.equal(isShareable("Real recap."), true);
});

const item = { title: "T", text: "Body" };

test("uses the share menu when the browser has one, with the plain link", async () => {
  let got;
  const nav = {
    share: async d => {
      got = d;
    },
  };
  assert.equal(await shareOrCopy(item, { nav }), "shared");
  assert.deepEqual(got, { title: "T", text: "Body", url: SITE_URL });
});

test("closing the share menu is not an error and copies nothing", async () => {
  let copied = false;
  const nav = {
    share: async () => {
      throw Object.assign(new Error("x"), { name: "AbortError" });
    },
    clipboard: {
      writeText: async () => {
        copied = true;
      },
    },
  };
  assert.equal(await shareOrCopy(item, { nav }), "cancelled");
  assert.equal(copied, false);
});

test("no share menu: copies text plus link", async () => {
  let copied;
  const nav = {
    clipboard: {
      writeText: async t => {
        copied = t;
      },
    },
  };
  assert.equal(await shareOrCopy(item, { nav }), "copied");
  assert.equal(copied, `Body\n${SITE_URL}`);
});

test("nothing works: reports failed", async () => {
  const doc = {
    createElement() {
      throw new Error("no DOM");
    },
  };
  assert.equal(await shareOrCopy(item, { nav: {}, doc }), "failed");
});

// ── A picture with the text ──
const file = { name: "bandwagon-eagles.png", type: "image/png" };

test("shares the picture with the text and plain link when the browser can share files", async () => {
  let got;
  const nav = {
    canShare: d => Array.isArray(d.files),
    share: async d => {
      got = d;
    },
  };
  assert.equal(await shareOrCopy({ ...item, files: [file] }, { nav }), "shared");
  assert.deepEqual(got, { title: "T", text: "Body", url: SITE_URL, files: [file] });
});

test("a browser that can't share files gets the text only", async () => {
  let got;
  const nav = {
    canShare: d => !d.files,
    share: async d => {
      got = d;
    },
  };
  assert.equal(await shareOrCopy({ ...item, files: [file] }, { nav }), "shared");
  assert.deepEqual(got, { title: "T", text: "Body", url: SITE_URL });
});

test("a share menu with no canShare is never handed a picture it might refuse", async () => {
  let got;
  const nav = {
    share: async d => {
      got = d;
    },
  };
  await shareOrCopy({ ...item, files: [file] }, { nav });
  assert.equal(got.files, undefined);
});

test("if sharing the picture fails, the text is still copied (and closing the menu copies nothing)", async () => {
  let copied;
  const nav = {
    canShare: () => true,
    share: async () => {
      throw Object.assign(new Error("x"), { name: "NotAllowedError" });
    },
    clipboard: {
      writeText: async t => {
        copied = t;
      },
    },
  };
  assert.equal(await shareOrCopy({ ...item, files: [file] }, { nav }), "copied");
  assert.equal(copied, `Body\n${SITE_URL}`);
});

// Motion guard (see DESIGN.md, "UX and motion principles").
// 1. The stylesheet must keep a global prefers-reduced-motion safety net.
// 2. Every selector that animates or transitions needs its OWN reduced-motion override, except the
//    ones listed in BLANKET_ONLY (known gaps). That list may only shrink: adding a new animation
//    without an override fails, and fixing a listed one fails until you remove it from the list.
// 3. No NEW inline-style animation/transition (we plan to drop 'unsafe-inline' from the CSP).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CSS } from "./theme";

const BLANKET_ONLY = [".ai", ".av", ".bump", ".chip", ".pulse", ".sheet", ".spin", ".toast", ".trow"];

const INLINE_ALLOWED = {
  "components/MyTeams.jsx": 1,
  "components/RosterTab.jsx": 1,
  "components/StreakDrawer.jsx": 1,
  "components/TeamHome.jsx": 2,
  "components/WaterCoolerTab.jsx": 1,
};

// Splits "a{...}b{...@media x{...}}" into [{ head, body }] at the top level only.
function topLevelBlocks(css) {
  const out = [];
  let depth = 0;
  let head = "";
  let body = "";
  for (const ch of css) {
    if (ch === "{") {
      depth++;
      if (depth === 1) continue;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        out.push({ head: head.trim(), body });
        head = "";
        body = "";
        continue;
      }
    }
    if (depth === 0) head += ch;
    else body += ch;
  }
  return out;
}

const clean = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
const blocks = topLevelBlocks(clean);
const reduceBlocks = blocks.filter(b => /^@media[^{]*prefers-reduced-motion\s*:\s*reduce/.test(b.head));
const reduceRules = reduceBlocks.flatMap(b => topLevelBlocks(b.body));
const MOTION = /(^|[;\s])(animation(-[a-z-]+)?|transition(-[a-z-]+)?)\s*:/;

const animated = blocks
  .filter(b => !b.head.startsWith("@") && MOTION.test(b.body))
  .flatMap(b => b.head.split(",").map(s => s.trim()));

describe("motion guard: CSS", () => {
  it("has a prefers-reduced-motion block", () => {
    expect(reduceBlocks.length).toBeGreaterThan(0);
  });

  it("keeps a global net that shortens every animation and transition", () => {
    const net = reduceRules.find(r => r.head.split(",").some(s => s.trim() === "*"));
    expect(net, "missing a `*` rule inside prefers-reduced-motion").toBeTruthy();
    expect(net.body).toMatch(/animation-duration\s*:[^;]*!important/);
    expect(net.body).toMatch(/transition-duration\s*:[^;]*!important/);
  });

  it("finds the animated selectors (so this test cannot pass by parsing nothing)", () => {
    expect(animated).toEqual(expect.arrayContaining([".ai", ".bump", ".pulse", ".spin", ".chip"]));
  });

  it("every animated selector has its own reduced version, or is a listed known gap", () => {
    const specific = new Set(
      reduceRules
        .filter(r => MOTION.test(r.body))
        .flatMap(r => r.head.split(",").map(s => s.trim()))
        .filter(s => s !== "*" && !s.startsWith("*")),
    );
    const without = [...new Set(animated)].filter(s => !specific.has(s)).sort();
    expect(without).toEqual([...BLANKET_ONLY].sort());
  });
});

describe("motion guard: inline styles", () => {
  const srcDir = __dirname;
  function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
      const p = path.join(dir, e.name);
      return e.isDirectory() ? walk(p) : [p];
    });
  }
  const counts = {};
  for (const file of walk(srcDir)) {
    if (!file.endsWith(".jsx") || /\.test\.jsx$/.test(file)) continue;
    const n = (fs.readFileSync(file, "utf8").match(/\b(animation[A-Za-z]*|transition[A-Za-z]*)\s*:/g) || []).length;
    if (n) counts[path.relative(srcDir, file).split(path.sep).join("/")] = n;
  }

  it("adds no new inline animation or transition (existing ones are listed and may only shrink)", () => {
    expect(counts).toEqual(INLINE_ALLOWED);
  });
});

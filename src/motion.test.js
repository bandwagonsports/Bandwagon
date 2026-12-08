// Motion guard (see DESIGN.md, "UX and motion principles").
// 1. The stylesheet must keep a global prefers-reduced-motion safety net.
// 2. Every selector that animates or transitions needs its OWN reduced-motion override. BLANKET_ONLY
//    lists the known gaps. It is empty now and should stay that way.
// 3. No NEW inline-style animation/transition (we plan to drop 'unsafe-inline' from the CSP).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CSS } from "./theme";

const BLANKET_ONLY = [];

const INLINE_ALLOWED = {
  "components/StreakDrawer.jsx": 1,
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
    expect(animated).toEqual(
      expect.arrayContaining([".ai", ".bump", ".pulse", ".spin", ".chip", ".pop", ".reveal", ".xfade>span"]),
    );
  });

  it("keyframes move nothing but transform and opacity", () => {
    const frames = blocks.filter(b => b.head.startsWith("@keyframes"));
    expect(frames.length).toBeGreaterThan(0);
    for (const frame of frames) {
      const props = topLevelBlocks(frame.body).flatMap(step =>
        step.body
          .split(";")
          .filter(Boolean)
          .map(d => d.split(":")[0].trim()),
      );
      expect(
        props.filter(p => p !== "transform" && p !== "opacity"),
        frame.head,
      ).toEqual([]);
    }
  });

  it("only the loading placeholder and the refresh spinner loop", () => {
    const looping = blocks.filter(b => !b.head.startsWith("@") && /\binfinite\b/.test(b.body)).map(b => b.head);
    expect(looping).toEqual([".pulse", ".spin"]);
  });

  it("the success pulse, recap reveal and icon cross-fade are short", () => {
    expect(clean).toContain(".pop{animation:pop .18s ease-out}");
    expect(clean).toContain(".reveal{animation:fu .25s ease-out}");
    expect(clean).toContain("transition:opacity .15s ease}");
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

  it("entrances and sheets reduce to a short, plain fade (no movement)", () => {
    for (const sel of [".ai", ".sheet", ".toast"]) {
      const rule = reduceRules.find(r => r.head.split(",").some(s => s.trim() === sel));
      expect(rule, `${sel} needs its own reduced-motion rule`).toBeTruthy();
      expect(rule.body, sel).toMatch(/animation:\s*fu\s+\.\d+s/); // the fade-only keyframes
      expect(rule.body, sel).not.toMatch(/translate|scale|rotate/);
      expect(rule.body, sel).toMatch(/!important/); // so it beats the global .01ms net
      const secs = Number(rule.body.match(/animation:\s*fu\s+(\.\d+)s/)[1]);
      expect(secs, `${sel} reduced fade length`).toBeLessThanOrEqual(0.2);
    }
  });

  const reducedBody = sel =>
    reduceRules.find(r => r.head.split(",").some(s => s.trim() === sel) && MOTION.test(r.body))?.body;

  it.each([
    [".chip", "transition:color .15s ease,background-color .15s ease,border-color .15s ease!important"],
    [".trow", "transition:color .15s ease,background-color .15s ease,border-color .15s ease!important"],
    [".av", "transition:box-shadow .15s ease!important"],
    [".bump", "animation:fu .2s ease!important"], // a fade instead of growing
    [".pulse", "animation:none!important"], // loops stand still
    [".spin", "animation:none!important"],
    [".pop", "animation:fu .15s ease!important"], // a fade instead of growing
    [".reveal", "animation:fu .15s ease!important"],
    [".xfade>span", "transition:opacity .15s ease!important"], // already movement-free
  ])("%s has a reduced version with no movement or looping", (sel, rule) => {
    expect(reducedBody(sel)?.trim()).toBe(rule);
  });

  it("no entrance takes longer than 300ms", () => {
    const longest = [...clean.matchAll(/animation:\s*[a-z]+\s+(\.?\d*\.?\d+)(m?s)\b/g)]
      .filter(m => !/infinite/.test(clean.slice(m.index, m.index + 80))) // loops are loading states
      .map(m => (m[2] === "ms" ? Number(m[1]) : Number(m[1]) * 1000));
    expect(Math.max(...longest)).toBeLessThanOrEqual(500); // .bump (the streak flame) is the longest, at .5s
    const entrance = clean.match(/\.ai\{[^}]*animation:\s*su\s+(\.\d+)s/);
    expect(Number(entrance[1])).toBeLessThanOrEqual(0.3);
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

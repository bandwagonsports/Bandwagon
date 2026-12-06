// Fills in the build details in build/sw.js (the offline helper, copied from public/sw.js by Vite).
// public/sw.js has one marker line:   const BUILD = { version: "dev", assets: [] }; // __BW_BUILD__
// After `vite build` it holds a version made from this build's files, and this build's own JS/CSS.
// Plain Node only (no extra packages), so it runs the same on Vercel and locally.
// If anything is wrong (marker missing, files missing) the build fails with a clear message.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const MARKER = /^const BUILD = .*; \/\/ __BW_BUILD__.*$/m;

/** A short version from the build's file names (their hashes change with the code), plus any extra text. */
export function buildVersion(files, extra = "") {
  const h = createHash("sha256");
  for (const f of [...files].sort()) h.update(f + "\n");
  h.update(extra);
  return h.digest("hex").slice(0, 12);
}

/** Put `{ version, assets }` into the service worker code. Throws if the marker line isn't there exactly once. */
export function injectBuildInfo(code, { version, assets }) {
  const found = code.match(new RegExp(MARKER.source, "gm")) || [];
  if (found.length !== 1)
    throw new Error(`sw.js must have exactly one "const BUILD = {...}; // __BW_BUILD__" line (found ${found.length})`);
  const info = JSON.stringify({ version, assets });
  return code.replace(MARKER, () => `const BUILD = ${info}; // __BW_BUILD__ filled in by scripts/sw-build.mjs`);
}

/** The build's own /assets/ files that index.html loads (its JS and CSS). */
export const ownAssets = html =>
  [...new Set([...html.matchAll(/\s(?:src|href)="(\/assets\/[^"]+)"/g)].map(m => m[1]))].sort();

/** The fonts a stylesheet loads: its .woff2 files (every browser the app supports uses woff2, so .woff is skipped). */
export const fontAssets = css =>
  [...new Set([...css.matchAll(/url\(\s*["']?(\/assets\/[^)"']+\.woff2)["']?\s*\)/g)].map(m => m[1]))].sort();

/**
 * Everything saved at install: index.html's own JS/CSS, plus the fonts those stylesheets load. Without the
 * fonts, an update would delete the old build's saved fonts and the text would show in a fallback face
 * until the next online visit. `readText(path)` returns a build file's text (e.g. "/assets/index-X.css").
 */
export function installAssets(html, readText) {
  const own = ownAssets(html);
  const fonts = own.filter(a => a.endsWith(".css")).flatMap(a => fontAssets(readText(a)));
  return [...new Set([...own, ...fonts])].sort();
}

/** Read the BUILD line back out of a built sw.js (used by scripts/check-build.mjs). Throws if not filled in. */
export function readBuildInfo(code) {
  const m = code.match(/^const BUILD = (\{.*\}); \/\/ __BW_BUILD__ filled in/m);
  if (!m) throw new Error("sw.js build details were not filled in (no filled __BW_BUILD__ line)");
  return JSON.parse(m[1]);
}

/** Vite plugin: after `vite build` has written everything, fill in build/sw.js. */
export function swBuildPlugin() {
  let outDir;
  return {
    name: "bandwagon-sw-build",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const swFile = path.join(outDir, "sw.js");
      const htmlFile = path.join(outDir, "index.html");
      if (!existsSync(swFile)) throw new Error(`sw-build: ${swFile} is missing (public/sw.js not copied?)`);
      const assets = installAssets(readFileSync(htmlFile, "utf8"), p => readFileSync(path.join(outDir, p), "utf8"));
      if (!assets.length) throw new Error("sw-build: build/index.html loads no /assets/ files");
      const missing = assets.filter(a => !existsSync(path.join(outDir, a)));
      if (missing.length) throw new Error(`sw-build: files in index.html but not in the build: ${missing.join(", ")}`);
      const code = readFileSync(swFile, "utf8");
      const version = buildVersion(assets, code);
      writeFileSync(swFile, injectBuildInfo(code, { version, assets }));
      // Read it back: the file on disk must really carry this build's details
      const back = readBuildInfo(readFileSync(swFile, "utf8"));
      if (back.version !== version || JSON.stringify(back.assets) !== JSON.stringify(assets))
        throw new Error(`sw-build: build/sw.js wasn't filled in correctly (got version ${back.version})`);
      console.log(`sw-build: build/sw.js version ${version}, ${assets.length} files saved at install`);
    },
  };
}

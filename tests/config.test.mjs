// Tests for the deploy settings in vercel.json and package.json. Run with: npm run test:api
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const header = (source, key) => vercel.headers.find(h => h.source === source)?.headers.find(x => x.key === key)?.value;

test("Vercel builds with Vite into build/ (set here, so main and this branch can differ)", () => {
  assert.equal(vercel.framework, "vite");
  assert.equal(vercel.buildCommand, "npm run build");
  assert.equal(vercel.outputDirectory, "build");
  // The build check runs inside the build itself, so Vercel's build fails if build/sw.js isn't filled in
  assert.equal(pkg.scripts.build, "vite build && node scripts/check-build.mjs");
});

test("CSP: scripts only from this site, never inline", () => {
  const csp = header("/(.*)", "Content-Security-Policy");
  const scriptSrc = csp
    .split(";")
    .map(s => s.trim())
    .find(s => s.startsWith("script-src"));
  assert.equal(scriptSrc, "script-src 'self'");
  assert.doesNotMatch(csp, /unsafe-eval/);
});

test("service worker is always re-checked; Vite's hashed /assets/ files are cached for good", () => {
  assert.equal(header("/sw.js", "Cache-Control"), "no-cache");
  assert.match(header("/assets/(.*)", "Cache-Control"), /immutable/);
});

test("Node version matches the Vercel project (24.x)", () => {
  assert.equal(pkg.engines.node, "24.x");
});

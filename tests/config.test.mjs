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

test("security headers: HTTPS only, no cross-site window or file sharing, no ad-tracking topics", () => {
  assert.equal(header("/(.*)", "Strict-Transport-Security"), "max-age=63072000; includeSubDomains");
  assert.equal(header("/(.*)", "Cross-Origin-Opener-Policy"), "same-origin");
  assert.equal(header("/(.*)", "Cross-Origin-Resource-Policy"), "same-origin");
  const perms = header("/(.*)", "Permissions-Policy");
  for (const p of ["browsing-topics=()", "interest-cohort=()", "camera=()", "geolocation=()"])
    assert.ok(perms.includes(p), p);
  assert.equal(header("/(.*)", "X-Frame-Options"), "DENY");
  assert.match(header("/(.*)", "Content-Security-Policy"), /frame-ancestors 'none'/);
});

test("vite preview (used by the Playwright test) sends the same headers as Vercel, so CSP is really tested", async () => {
  const { default: config } = await import("../vite.config.mjs");
  for (const { key, value } of vercel.headers.find(h => h.source === "/(.*)").headers)
    assert.equal(config.preview?.headers?.[key], value, key);
  assert.equal(config.server?.headers, undefined, "not in `npm run dev` (Vite's live reload needs inline scripts)");
});

test("service worker is always re-checked; Vite's hashed /assets/ files are cached for good", () => {
  assert.equal(header("/sw.js", "Cache-Control"), "no-cache");
  assert.match(header("/assets/(.*)", "Cache-Control"), /immutable/);
});

test("recaps: Vercel allows more time than the recap's own deadline, with room to spare", async () => {
  const { RECAP_DEADLINE_MS, GEMINI_TIMEOUT_MS } = await import("../api/get-meat.js");
  const maxDuration = vercel.functions?.["api/get-meat.js"]?.maxDuration;
  assert.equal(GEMINI_TIMEOUT_MS, 15_000);
  assert.ok(Number.isInteger(maxDuration) && maxDuration <= 60, "60 s or less works on every Vercel plan");
  assert.ok(RECAP_DEADLINE_MS + 10_000 <= maxDuration * 1000, "at least 10 s spare after the recap deadline");
  // Before Gemini: two Redis checks (1 s each) and two ESPN steps (8 s each) must leave time for one full request
  assert.ok(2 * 1_000 + 2 * 8_000 + GEMINI_TIMEOUT_MS <= RECAP_DEADLINE_MS);
});

test("rewrites: only the app's own pages go to index.html; /api/ and /assets/ are never rewritten", () => {
  // Vercel finds the api/ functions and built files before applying rewrites. So the only rewrite needed is
  // "everything else is the app", and it must never catch /api/ (a mistyped API address must stay a plain 404,
  // not turn into the app's HTML) or /assets/ (a missing file must 404, not be cached as HTML).
  assert.deepEqual(vercel.rewrites, [{ source: "/((?!api/|assets/).*)", destination: "/" }]);
  const spa = new RegExp(`^${vercel.rewrites[0].source}$`);
  for (const path of ["/api/scores", "/api/nope", "/api/", "/api/scores/x", "/assets/index-abc.js", "/assets/x.css"])
    assert.equal(spa.test(path), false, path);
  for (const path of ["/", "/settings", "/teams/nfl", "/api", "/apix", "/assetsy"])
    assert.equal(spa.test(path), true, path);
  for (const r of vercel.rewrites)
    assert.notEqual(r.destination, r.source.replace("(.*)", "$1"), "no do-nothing rewrites");
});

test("GitHub checks run with read-only access", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ci, /^permissions:\r?\n {2}contents: read\r?$/m);
  assert.doesNotMatch(ci, /: write\b/);
});

test("Node version matches the Vercel project (24.x)", () => {
  assert.equal(pkg.engines.node, "24.x");
});

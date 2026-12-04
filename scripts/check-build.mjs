// After `npm run build`: fails if build/index.html has any inline <script> (the CSP would block it,
// leaving a blank page), or if the service worker or Vite's assets folder are missing.
// Run with: npm run check:build
import { readFileSync, existsSync, readdirSync } from "node:fs";

const problems = [];
const html = readFileSync("build/index.html", "utf8");
const scripts = html.match(/<script\b[^>]*>/gi) || [];
const inline = scripts.filter(tag => !/\ssrc=/i.test(tag));
if (inline.length) problems.push(`inline <script> tags in build/index.html: ${inline.join(" ")}`);
if (!scripts.length) problems.push("build/index.html has no <script src> at all");
if (!existsSync("build/sw.js")) problems.push("build/sw.js is missing");
if (!existsSync("build/assets") || !readdirSync("build/assets").length) problems.push("build/assets/ is empty");

if (problems.length) {
  console.error("Build check failed:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log(`Build check passed: ${scripts.length} script tag(s), all external; sw.js and assets/ present.`);

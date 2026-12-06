// After `npm run build`: fails if build/index.html has any inline <script> (the CSP would block it,
// leaving a blank page), if the service worker or Vite's assets folder are missing, or if build/sw.js
// wasn't filled in with this build's version and files (scripts/sw-build.mjs).
// Run with: npm run check:build
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { readBuildInfo, installAssets } from "./sw-build.mjs";

const problems = [];
const html = readFileSync("build/index.html", "utf8");
const scripts = html.match(/<script\b[^>]*>/gi) || [];
const inline = scripts.filter(tag => !/\ssrc=/i.test(tag));
if (inline.length) problems.push(`inline <script> tags in build/index.html: ${inline.join(" ")}`);
if (!scripts.length) problems.push("build/index.html has no <script src> at all");
if (!existsSync("build/assets") || !readdirSync("build/assets").length) problems.push("build/assets/ is empty");

let sw = "";
if (!existsSync("build/sw.js")) problems.push("build/sw.js is missing");
else {
  try {
    const info = readBuildInfo(readFileSync("build/sw.js", "utf8"));
    if (!/^[0-9a-f]{12}$/.test(info.version)) problems.push(`build/sw.js has a bad version: ${info.version}`);
    const want = installAssets(html, p => readFileSync(`build${p}`, "utf8"));
    if (JSON.stringify(info.assets) !== JSON.stringify(want))
      problems.push(`build/sw.js files ${info.assets.join(", ")} don't match index.html's ${want.join(", ")}`);
    const missing = info.assets.filter(a => !existsSync(`build${a}`));
    if (missing.length) problems.push(`build/sw.js lists files that aren't in build/: ${missing.join(", ")}`);
    sw = ` sw.js version ${info.version} saves ${info.assets.length} files at install.`;
  } catch (e) {
    problems.push(e.message);
  }
}

if (problems.length) {
  console.error("Build check failed:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log(`Build check passed: ${scripts.length} script tag(s), all external; assets/ present.${sw}`);

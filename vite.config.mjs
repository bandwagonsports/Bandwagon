// Vite build settings (replaced Create React App). The API in api/ is built by Vercel separately.
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { swBuildPlugin } from "./scripts/sw-build.mjs";

// The security headers Vercel sends on every page (vercel.json), so `vite preview` (and the Playwright test,
// which runs against it) enforces the same Content-Security-Policy as the real site.
const vercel = JSON.parse(readFileSync(new URL("./vercel.json", import.meta.url), "utf8"));
const siteHeaders = Object.fromEntries(
  vercel.headers.find(h => h.source === "/(.*)").headers.map(h => [h.key, h.value]),
);

export default defineConfig({
  // Only for `vite preview` (the built site), not `npm run dev`: Vite's live reload needs inline scripts
  preview: { headers: siteHeaders },
  // swBuildPlugin: fills in build/sw.js (offline helper) with this build's version and files
  plugins: [react(), swBuildPlugin()],
  build: {
    // Same folder CRA used, so vercel.json and .gitignore stay the same
    outDir: "build",
    // The code already needs these browsers (it uses Array.at and Object.hasOwn): Safari 15.4+, Chrome/Edge 100+, Firefox 100+
    target: ["es2022", "safari15.4", "chrome100", "edge100", "firefox100"],
    sourcemap: false,
  },
});

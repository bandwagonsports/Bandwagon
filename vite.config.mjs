// Vite build settings (replaced Create React App). The API in api/ is built by Vercel separately.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { swBuildPlugin } from "./scripts/sw-build.mjs";

export default defineConfig({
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

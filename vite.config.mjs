// Vite build settings (replaced Create React App). The API in api/ is built by Vercel separately.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    // Same folder CRA used, so vercel.json and .gitignore stay the same
    outDir: "build",
    // The code already needs these browsers (it uses Array.at and Object.hasOwn): Safari 15.4+, Chrome/Edge 100+, Firefox 100+
    target: ["es2022", "safari15.4", "chrome100", "edge100", "firefox100"],
    sourcemap: false,
  },
});

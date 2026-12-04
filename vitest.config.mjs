// Vitest settings: React component tests (src/**/*.test.jsx, in a fake browser called jsdom) and
// API handler tests (tests/handlers, in plain Node). Run with: npm test
// The older Node tests in tests/*.test.mjs still run with `npm run test:api`; e2e/ is Playwright's.
import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.mjs";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ["src/**/*.test.{js,jsx}", "tests/handlers/**/*.test.js"],
      environment: "jsdom",
      setupFiles: ["./src/test/setup.js"],
      restoreMocks: true,
      unstubGlobals: true,
      unstubEnvs: true,
    },
  }),
);

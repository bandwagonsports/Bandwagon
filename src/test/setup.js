// Runs before every Vitest file. Adds DOM matchers (toBeInTheDocument, ...) and resets the page between tests.
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// Only the React tests run in jsdom; the API handler tests run in plain Node and skip all of this.
if (typeof window !== "undefined") {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });
  // jsdom doesn't implement these; the app calls them when changing screens
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView ??= function () {};
}

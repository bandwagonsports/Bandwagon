import React, { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { watchForUpdates } from "./sw-update";

// Fonts are bundled with the site (no requests to Google). Same weights as the old Google Fonts link.
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/400.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800.css";
import "@fontsource/barlow-condensed/900.css";

const root = createRoot(document.getElementById("root"));
root.render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// Offline support (public/sw.js). Only on the real site, so local test builds never get stuck on old files.
// After a deploy, the new version is picked up the next time the app comes back on screen (src/sw-update.js).
if ("serviceWorker" in navigator && import.meta.env.PROD && window.location.protocol === "https:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then(registration =>
        watchForUpdates({
          serviceWorker: navigator.serviceWorker,
          document,
          registration,
          reload: () => window.location.reload(),
        }),
      )
      .catch(() => {});
  });
}

// A small card at the bottom of Home offering to install Bandwagon (rules in src/install.js).
// Not a dialog: it sits in the page, never covers the bottom nav, and never takes keyboard focus by itself.
// Escape (while focus is on the card) means "Not now". When it goes away with focus on it, focus moves to the page.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Share } from "lucide-react";
import { C } from "../theme";
import {
  clearInstallEvent,
  getInstallEvent,
  installDue,
  isIosSafari,
  isStandalone,
  markDone,
  markNotNow,
  subscribeInstall,
} from "../install";

/**
 * `show`: the app's own checks (Home tab, a team picked, no panel open). `install` / `setInstall`: the saved
 * note (storage.js). `today`: the current dayKey.
 */
export default function InstallPrompt({ show, install, setInstall, today }) {
  const boxRef = useRef(null);
  const event = useSyncExternalStore(subscribeInstall, getInstallEvent, () => null);
  const [ios] = useState(isIosSafari);
  const [standalone] = useState(isStandalone);

  const mode = event ? "prompt" : ios ? "ios" : null;
  const visible = show && !!mode && !standalone && installDue({ install, today, hasTeam: true });

  // The card is about to go away: if focus is on it, hand focus to the page rather than lose it
  function leave() {
    if (boxRef.current?.contains(document.activeElement))
      document.querySelector("main")?.focus({ preventScroll: true });
  }
  function notNow() {
    leave();
    setInstall(i => markNotNow(i, today));
  }
  function gotIt() {
    leave();
    setInstall(markDone);
  }
  // Escape while focus is on the card means "Not now" (a listener here, as the section isn't an interactive element)
  useEffect(() => {
    const box = boxRef.current;
    if (!visible || !box) return;
    const onKey = e => {
      if (e.key === "Escape") notNow();
    };
    box.addEventListener("keydown", onKey);
    return () => box.removeEventListener("keydown", onKey);
  });

  async function installNow() {
    const saved = getInstallEvent();
    if (!saved) return;
    leave();
    clearInstallEvent(); // a saved event works once; the browser sends a new one if it wants to
    try {
      await saved.prompt();
      const choice = await saved.userChoice;
      setInstall(i => (choice?.outcome === "accepted" ? markDone(i) : markNotNow(i, today)));
    } catch {
      // The browser refused or failed: the saved event is already used up, so the card goes and nothing is saved
    }
  }

  if (!visible) return null;

  return (
    <section ref={boxRef} className="install reveal" aria-label="Install Bandwagon">
      {mode === "prompt" ? (
        <>
          <h2>Install Bandwagon</h2>
          <p>Add it to your device to open your teams in one tap, like any other app.</p>
        </>
      ) : (
        <>
          <h2>Add Bandwagon to your Home Screen</h2>
          <p>
            Tap the Share button <Share size={14} aria-hidden="true" style={{ verticalAlign: "-2px" }} />, then{" "}
            <strong>Add to Home Screen</strong>.
          </p>
        </>
      )}
      <div className="install-actions">
        {mode === "prompt" ? (
          <button className="btn" onClick={installNow} style={{ background: C.gold, color: C.midnight }}>
            Install
          </button>
        ) : (
          <button className="btn" onClick={gotIt} style={{ background: C.gold, color: C.midnight }}>
            Got it
          </button>
        )}
        <button
          className="btn"
          onClick={notNow}
          style={{ background: "transparent", color: C.cream, border: `1px solid ${C.dusty}55` }}
        >
          Not now
        </button>
      </div>
    </section>
  );
}

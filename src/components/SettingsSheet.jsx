// Settings: edit sports/teams, About, links, and "Clear my data" (with a confirm step).
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { C, HEAD_FONT } from "../theme";
import { CONTACT_EMAIL } from "../data";
import { useDialog } from "./common";

export default function SettingsSheet({ onClose, onEditTeams, onManageTeams, onClearData, returnFocusRef }) {
  const boxRef = useRef(null);
  const closeRef = useRef(null);
  const cancelRef = useRef(null);
  const clearRef = useRef(null);
  const [confirming, setConfirming] = useState(false);
  const shownStep = useRef(confirming);
  useDialog({ onClose, initialFocusRef: closeRef, returnFocusRef, containerRef: boxRef, trap: true });

  // Move focus to the new buttons when the confirm step opens or closes, and only then. (Comparing with the
  // step last focused, not "skip the first run": React's StrictMode runs this twice on open, and the second
  // run used to move focus from Close to "Clear my data".)
  useEffect(() => {
    if (shownStep.current === confirming) return;
    shownStep.current = confirming;
    (confirming ? cancelRef : clearRef).current?.focus();
  }, [confirming]);

  return (
    <>
      <div className="backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby="settings-title" className="sheet">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 id="settings-title" style={{ fontSize: 22, fontWeight: 900, color: C.cream }}>
            Settings
          </h2>
          <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close settings">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <h3>YOUR TEAMS</h3>
        <p style={{ marginBottom: 10 }}>
          Add sports and teams, or change the order of the bar at the top. Tip: hold a team at the top to reorder it.
        </p>
        <button className="btn" onClick={onEditTeams} style={{ background: C.gold, color: C.midnight, width: "100%" }}>
          Add sports &amp; teams
        </button>
        {onManageTeams && (
          <button
            className="btn"
            onClick={onManageTeams}
            style={{
              marginTop: 8,
              background: "transparent",
              color: C.cream,
              border: `1px solid ${C.dusty}55`,
              width: "100%",
            }}
          >
            Reorder or remove teams
          </button>
        )}

        <h3>ABOUT</h3>
        <p>
          Bandwagon is your next-day catch-up on the teams you follow: what you missed, what's next, and something to
          say at the water cooler. Scores and schedules come from ESPN. Recaps and hot takes are written by AI (Google
          Gemini) and may contain mistakes.
        </p>

        <h3>LINKS</h3>
        <p style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
          <a href={`mailto:${CONTACT_EMAIL}`}>Contact us</a>
          <a href="/privacy">Privacy Policy</a>
          <a href="/terms">Terms of Use</a>
          <a href="/accessibility">Accessibility</a>
        </p>

        <h3>YOUR DATA</h3>
        <p style={{ marginBottom: 10 }}>
          Your teams, streak, install-reminder note and offline copies of scores and recaps are saved only in this
          browser, on this device.
        </p>
        {!confirming ? (
          <button
            ref={clearRef}
            className="btn"
            onClick={() => setConfirming(true)}
            style={{ background: "transparent", color: C.redText, border: `1px solid ${C.red}88`, width: "100%" }}
          >
            Clear my data
          </button>
        ) : (
          <div style={{ border: `1px solid ${C.red}88`, borderRadius: 12, padding: 14, background: C.bgDeep }}>
            <p style={{ color: C.cream, marginBottom: 12 }}>
              Delete your teams, streak, install-reminder note and saved scores from this device? This can't be undone.
            </p>
            <div style={{ display: "flex", gap: 10 }}>
              <button
                ref={cancelRef}
                className="btn"
                onClick={() => setConfirming(false)}
                style={{
                  flex: 1,
                  background: "transparent",
                  color: C.cream,
                  border: `1px solid ${C.dusty}55`,
                  fontFamily: HEAD_FONT,
                }}
              >
                Cancel
              </button>
              <button className="btn" onClick={onClearData} style={{ flex: 1, background: C.red, color: "#fff" }}>
                Yes, clear it
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

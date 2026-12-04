// Small shared pieces: loading shimmer, team circle, footer, toast, dialog keyboard handling.
import { useEffect, useRef } from "react";
import { C, readableOn } from "../theme";
import { CONTACT_EMAIL } from "../data";
import { Share2 } from "lucide-react";
import { shareOrCopy } from "../share";

export function Shimmer({ lines = 3 }) {
  return (
    // spans (not divs) so it can sit inside a button, e.g. a My Teams card
    <span className="blk" style={{ padding: "14px 0", flex: 1 }} aria-hidden="true">
      {Array.from({ length: lines }).map((_, i) => (
        <span
          key={i}
          className="pulse blk"
          style={{
            height: 14,
            borderRadius: 6,
            background: C.bgDeep,
            marginBottom: 10,
            width: i === lines - 1 ? "60%" : "100%",
          }}
        />
      ))}
    </span>
  );
}

export const teamAbbr = t => (t.abbr || t.name.substring(0, 3)).toUpperCase();

/** Team color circle (or rounded square) with a 3-letter abbreviation. Decorative: the team name is always shown as text nearby. */
export function TeamMark({ t, size = 40, square = false, style }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: square ? size * 0.27 : "50%",
        background: t.color,
        color: readableOn(t.color, t.accent),
        fontSize: size < 36 ? 10 : 12,
        fontWeight: 900,
        ...style,
      }}
    >
      {teamAbbr(t)}
    </span>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <p>Not affiliated with or endorsed by the NFL, NBA, MLB, NHL, FIFA, or ESPN.</p>
      <p>Recaps and hot takes are AI-generated and may contain errors.</p>
      <nav aria-label="Footer">
        <a href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        <a href="/accessibility">Accessibility</a>
      </nav>
    </footer>
  );
}

/**
 * Small "Share" button. `getItem` builds { title, text } when tapped; `onDone(message)` shows the result
 * (e.g. "Copied to clipboard"). Nothing is shown when the share menu was just closed.
 */
export function ShareButton({ getItem, onDone, label = "Share", what, style }) {
  async function go() {
    const result = await shareOrCopy(getItem());
    if (result === "copied") onDone?.("Copied. Paste it anywhere.");
    else if (result === "failed") onDone?.("Couldn't share. Try again.");
  }
  return (
    <button
      className="text-btn share-btn"
      onClick={go}
      aria-label={what ? `${label} ${what}` : undefined}
      style={style}
    >
      <Share2 size={14} aria-hidden="true" /> {label}
    </button>
  );
}

/** Screen readers announce whatever appears inside (role="status"); sighted users see a short toast. */
export function Toast({ message }) {
  return (
    <div role="status" aria-live="polite" className="toast-region">
      {message && <div className="toast">{message}</div>}
    </div>
  );
}

/**
 * Keyboard behavior for a dialog that is mounted only while open:
 * focus moves in on open, Escape closes, focus returns to the opener on close.
 * With `trap`, Tab and Shift+Tab stay inside the dialog.
 */
export function useDialog({ onClose, initialFocusRef, returnFocusRef, containerRef, trap = false }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = returnFocusRef?.current || document.activeElement;
    initialFocusRef?.current?.focus();
    const onKey = e => {
      if (e.key === "Escape") {
        closeRef.current();
        return;
      }
      if (trap && e.key === "Tab" && containerRef?.current) {
        const items = containerRef.current.querySelectorAll(
          'button:not([disabled]), a[href], input, [tabindex]:not([tabindex="-1"])',
        );
        if (!items.length) return;
        const first = items[0],
          last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus();
    };
    // Intentionally empty: this runs once per open (the dialog unmounts on close). Re-running it would
    // move focus back to the first field and re-save the opener mid-dialog. The refs are stable objects
    // read at keypress time, onClose goes through closeRef, and `trap` never changes while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

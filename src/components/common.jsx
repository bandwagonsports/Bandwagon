// Small shared pieces: loading shimmer, team circle, footer, toast, dialog keyboard handling.
import { useEffect, useRef, useState } from "react";
import { C, badgeLetters } from "../theme";
import { CONTACT_EMAIL } from "../data";
import { Share2 } from "lucide-react";
import { shareOrCopy } from "../share";

/** Placeholder bars while content loads. `label` is read by screen readers in their place. */
export function Shimmer({ lines = 3, label }) {
  return (
    <>
      {label && <span className="sr-only">{label}</span>}
      {/* spans (not divs) so it can sit inside a button, e.g. a My Teams card */}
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
    </>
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
        color: badgeLetters(t.color, t.accent),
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
      <p>Not affiliated with or endorsed by any team, league, ESPN or Google.</p>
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

/** How long a toast stays: 4s to notice it plus 60ms per character to read it, and never under 5s. */
export const toastDuration = text => Math.max(5000, 4000 + text.length * 60);

/**
 * A short message above the bottom nav. Screen readers announce the text (role="status"); the buttons sit
 * outside that region so they aren't read out with it. It goes away by itself, but the countdown stops
 * while the pointer or keyboard focus is on it, and a toast with an `action` ({ label, onClick }) stays
 * until it is used or dismissed (WCAG 2.2.1).
 */
export function Toast({ message, action, onDismiss }) {
  const boxRef = useRef(null);
  const textRef = useRef(null);
  const cameFromRef = useRef(null); // what had focus before it moved into the toast
  const timeLeft = useRef(0);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const sticky = !!action;

  useEffect(() => {
    // The message can be elements, not just a string, so measure what was actually rendered
    if (message) timeLeft.current = toastDuration(textRef.current.textContent);
    else {
      // A removed toast sends no "pointer left" or "blur", which would leave the next one paused
      setHovered(false);
      setFocused(false);
    }
  }, [message]);

  useEffect(() => {
    if (!message || sticky || paused) return;
    const started = Date.now();
    const id = setTimeout(() => dismissRef.current(), timeLeft.current);
    return () => {
      clearTimeout(id);
      timeLeft.current -= Date.now() - started;
    };
  }, [message, sticky, paused]);

  function close() {
    // If focus is on a button that is about to disappear, put it back where it was
    if (boxRef.current.contains(document.activeElement)) {
      const back = cameFromRef.current?.isConnected ? cameFromRef.current : document.querySelector("main");
      back?.focus({ preventScroll: true });
    }
    onDismiss();
  }

  return (
    <div className="toast-region">
      <div
        ref={boxRef}
        className={message ? "toast" : undefined}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={e => {
          if (!boxRef.current.contains(e.relatedTarget)) cameFromRef.current = e.relatedTarget;
          setFocused(true);
        }}
        onBlur={e => {
          if (!boxRef.current.contains(e.relatedTarget)) setFocused(false);
        }}
      >
        <div ref={textRef} role="status" aria-live="polite" className="toast-text">
          {message}
        </div>
        {message && action && (
          <button
            className="toast-btn toast-action"
            onClick={() => {
              close();
              action.onClick();
            }}
          >
            {action.label}
          </button>
        )}
        {message && (
          <button className="toast-btn" onClick={close} aria-label="Dismiss message">
            <span aria-hidden="true">✕</span>
          </button>
        )}
      </div>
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
        // Focus can fall outside (the focused button was removed, e.g. "Check In Today"): bring it back
        if (!containerRef.current.contains(document.activeElement)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && document.activeElement === first) {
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

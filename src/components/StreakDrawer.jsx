// Streak + badges panel, opened from the flame button in the header.
import { useRef } from "react";
import { C, BODY_FONT, HEAD_FONT } from "../theme";
import { BADGES } from "../data";
import { useDialog } from "./common";

export default function StreakDrawer({ streak, checkedIn, onCheckIn, onClose, returnFocusRef }) {
  const closeRef = useRef(null);
  const boxRef = useRef(null);
  useDialog({ onClose, initialFocusRef: closeRef, returnFocusRef, containerRef: boxRef, trap: true });

  const nextBadge = BADGES.find(b => streak < b.days) || null;
  const pct = nextBadge ? Math.min((streak / nextBadge.days) * 100, 100) : 100;
  const small = { fontSize: 11, color: C.dusty, fontFamily: BODY_FONT };

  return (
    <>
      <div style={{ position: "fixed", inset: 0, zIndex: 90 }} onClick={onClose} aria-hidden="true" />
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="streak-title"
        style={{
          position: "fixed",
          // The header grows by the top inset, so the panel moves down with it
          top: "calc(64px + env(safe-area-inset-top))",
          right: "max(calc(12px + env(safe-area-inset-right)), calc(50% - 203px))",
          zIndex: 100,
          width: 290,
          maxWidth: "calc(100vw - 24px - env(safe-area-inset-left) - env(safe-area-inset-right))",
          maxHeight: "calc(100vh - 150px - env(safe-area-inset-top) - env(safe-area-inset-bottom))",
          overflowY: "auto",
          background: C.bgCard,
          border: `1px solid ${C.dusty}33`,
          borderRadius: 16,
          padding: 18,
          boxShadow: "0 8px 40px #000c",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            marginBottom: 14,
            gap: 10,
          }}
        >
          <div style={{ flex: 1 }}>
            <h2 id="streak-title" style={{ fontSize: 17, fontWeight: 900, color: C.cream, marginBottom: 3 }}>
              <span aria-hidden="true">🔥 </span>Winning Streak
            </h2>
            <div style={small}>{checkedIn ? "Checked in today. See you tomorrow!" : "Tap below to check in."}</div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div
              style={{
                fontSize: 34,
                fontWeight: 900,
                lineHeight: 1,
                color: checkedIn ? C.gold : C.cream,
                textShadow: checkedIn ? "0 0 14px #F5C84288" : "none",
              }}
            >
              {streak}
            </div>
            <div style={small}>days</div>
          </div>
          <button
            ref={closeRef}
            onClick={onClose}
            aria-label="Close streak panel"
            style={{
              width: 44,
              height: 44,
              flexShrink: 0,
              borderRadius: 12,
              border: `1px solid ${C.dusty}44`,
              background: C.bgDeep,
              color: C.cream,
              fontSize: 15,
              lineHeight: 1,
              cursor: "pointer",
            }}
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        {nextBadge && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <span style={small}>
                Next: <span aria-hidden="true">{nextBadge.emoji} </span>
                {nextBadge.label}
              </span>
              <span style={small}>
                {streak} of {nextBadge.days} days
              </span>
            </div>
            <div style={{ height: 5, borderRadius: 3, background: C.bgDeep, overflow: "hidden" }}>
              <div
                style={{
                  height: "100%",
                  width: `${pct}%`,
                  borderRadius: 3,
                  background: C.gold,
                  transition: "width .6s ease",
                }}
              />
            </div>
          </div>
        )}
        <h3 style={{ ...small, fontWeight: 700, letterSpacing: 0.5, marginBottom: 10 }}>YOUR BADGES</h3>
        <ul style={{ display: "flex", flexDirection: "column", gap: 8, listStyle: "none" }}>
          {BADGES.map(b => {
            const earned = streak >= b.days;
            const left = b.days - streak;
            return (
              // Locked badges are dimmed via the emoji + border only, so their text stays readable
              <li
                key={b.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "9px 12px",
                  borderRadius: 10,
                  background: earned ? "#2a2100" : C.bgDeep,
                  border: `1px solid ${earned ? C.gold + "55" : C.dusty + "18"}`,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    fontSize: 22,
                    flexShrink: 0,
                    opacity: earned ? 1 : 0.35,
                    filter: earned ? "none" : "grayscale(1)",
                  }}
                >
                  {b.emoji}
                </span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 800, color: earned ? C.gold : C.dusty }}>{b.label}</div>
                  <div style={{ ...small, marginTop: 1 }}>{b.desc}</div>
                </div>
                {earned ? (
                  <span style={{ fontSize: 12, color: C.gold, fontWeight: 700 }}>
                    <span aria-hidden="true">✓</span>
                    <span className="sr-only">Earned</span>
                  </span>
                ) : (
                  <span style={small}>
                    {left} more day{left === 1 ? "" : "s"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {!checkedIn && (
          <button
            onClick={onCheckIn}
            className="btn"
            style={{ marginTop: 14, width: "100%", background: C.gold, color: C.midnight, fontFamily: HEAD_FONT }}
          >
            Check In Today
          </button>
        )}
      </div>
    </>
  );
}

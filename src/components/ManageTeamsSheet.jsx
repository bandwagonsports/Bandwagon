// "Your teams" panel: change the order of the team bar, remove teams, or jump to adding more.
// Opened by holding a team circle at the top, or from Settings.
import { useEffect, useRef } from "react";
import { X, ChevronUp, ChevronDown, Trash2, Plus } from "lucide-react";
import { C, BODY_FONT } from "../theme";
import { sportLabel } from "../data";
import { useDialog, TeamMark } from "./common";

export default function ManageTeamsSheet({ teams, highlightKey, onMove, onRemove, onAdd, onClose, returnFocusRef }) {
  const boxRef = useRef(null);
  const doneRef = useRef(null);
  const rowRefs = useRef({});
  useDialog({ onClose, initialFocusRef: doneRef, returnFocusRef, containerRef: boxRef, trap: true });

  // Bring the team that was held into view
  useEffect(() => {
    rowRefs.current[highlightKey]?.scrollIntoView?.({ block: "nearest" });
  }, [highlightKey]);

  const only = teams.length === 1;

  function remove(key, index) {
    onRemove(key);
    // Keep keyboard focus nearby: the next team's remove button, or Done if none is left
    requestAnimationFrame(() => {
      const next = teams[index + 1]?.key || teams[index - 1]?.key;
      const btn = next && rowRefs.current[next]?.querySelector("[data-remove]");
      (btn || doneRef.current)?.focus();
    });
  }

  const arrow = (label, Icon, disabled, onClick) => (
    <button
      className="icon-btn"
      aria-label={label}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onClick();
      }}
      style={{ opacity: disabled ? 0.3 : 1, cursor: disabled ? "default" : "pointer" }}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );

  return (
    <>
      <div className="backdrop" onClick={onClose} aria-hidden="true" />
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="manage-title"
        aria-describedby="manage-help"
        className="sheet"
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
          <h2 id="manage-title" style={{ fontSize: 22, fontWeight: 900, color: C.cream }}>
            Your teams
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <p id="manage-help" style={{ marginBottom: 14 }}>
          Use the arrows to change the order of the bar at the top, or remove a team.
        </p>

        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {teams.map((x, i) => {
            const name = x.t.full || x.t.name;
            const hl = x.key === highlightKey;
            return (
              <li
                key={x.key}
                ref={el => {
                  rowRefs.current[x.key] = el;
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 8px",
                  marginBottom: 6,
                  borderRadius: 12,
                  background: C.bgDeep,
                  border: `1px solid ${hl ? C.gold + "99" : C.dusty + "22"}`,
                }}
              >
                <TeamMark t={x.t} size={34} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  {/* Up to two lines, so the 44px buttons beside it don't squeeze the name on a 360px phone */}
                  <span
                    className="blk"
                    style={{
                      fontSize: 15,
                      fontWeight: 800,
                      color: C.cream,
                      overflow: "hidden",
                      display: "-webkit-box",
                      WebkitBoxOrient: "vertical",
                      WebkitLineClamp: 2,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {name}
                  </span>
                  <span className="blk" style={{ fontSize: 11, color: C.dusty, fontFamily: BODY_FONT }}>
                    {sportLabel(x.sp)}
                  </span>
                </span>
                {arrow(`Move ${name} up`, ChevronUp, i === 0, () => onMove(x.key, -1))}
                {arrow(`Move ${name} down`, ChevronDown, i === teams.length - 1, () => onMove(x.key, 1))}
                <button
                  data-remove
                  className="icon-btn"
                  aria-label={`Remove ${name}`}
                  aria-disabled={only || undefined}
                  onClick={() => {
                    if (!only) remove(x.key, i);
                  }}
                  style={{
                    color: C.redText,
                    opacity: only ? 0.3 : 1,
                    cursor: only ? "default" : "pointer",
                  }}
                >
                  <Trash2 size={17} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
        {only && (
          <p style={{ fontSize: 12, marginTop: 4 }}>
            You need at least one team. Add another before removing this one.
          </p>
        )}

        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button
            className="btn"
            onClick={onAdd}
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              background: "transparent",
              color: C.cream,
              border: `1px solid ${C.dusty}55`,
            }}
          >
            <Plus size={17} aria-hidden="true" /> Add teams
          </button>
          <button
            ref={doneRef}
            className="btn"
            onClick={onClose}
            style={{ flex: 1, background: C.gold, color: C.midnight }}
          >
            Done
          </button>
        </div>
      </div>
    </>
  );
}

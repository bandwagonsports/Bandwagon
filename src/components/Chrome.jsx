// App frame: header (streak, settings, team switcher), bottom tab bar, and the "Updated · Refresh" line.
import { forwardRef, useEffect, useRef } from "react";
import { Home, CalendarDays, Users, MessageCircle, Settings, RefreshCw, LayoutGrid, Plus, WifiOff } from "lucide-react";
import { C, GRAIN, BODY_FONT, badgeLetters, headerWashFor } from "../theme";
import { sportLabel } from "../data";
import { timeAgo } from "../utils";
import { teamAbbr } from "./common";

export const Header = forwardRef(function Header(
  {
    tint,
    edge,
    streak,
    checkedIn,
    bumping,
    streakOpen,
    onStreak,
    onSettings,
    settingsBtnRef,
    teams,
    curKey,
    onPick,
    onAdd,
    onManage,
  },
  streakBtnRef,
) {
  return (
    <header
      style={{
        padding: "calc(16px + env(safe-area-inset-top)) 16px 12px",
        background: `linear-gradient(160deg, ${tint}${headerWashFor(tint)} 0%, ${C.bg} 70%)`,
        // The team's accent line; a plain divider on the "All" view
        borderBottom: edge ? `2px solid ${edge}` : `1px solid ${C.dusty}22`,
        position: "relative",
      }}
    >
      <div style={{ position: "absolute", inset: 0, background: GRAIN, pointerEvents: "none" }} />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 14,
          position: "relative",
          gap: 8,
        }}
      >
        <span className="pill" style={{ background: C.red, color: "#fff", fontSize: 12, padding: "4px 12px" }}>
          BANDWAGON
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            ref={streakBtnRef}
            onClick={onStreak}
            aria-haspopup="dialog"
            aria-expanded={streakOpen}
            aria-label={`Streak: ${streak} day${streak === 1 ? "" : "s"}${checkedIn ? ", checked in today" : ", tap to check in"}. Show badges`}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              height: 44,
              background: checkedIn ? "#1c2200" : C.bgCard,
              border: `1px solid ${checkedIn ? C.gold + "77" : C.dusty + "44"}`,
              borderRadius: 22,
              padding: "0 14px",
              cursor: "pointer",
              boxShadow: checkedIn ? "0 0 10px #F5C84244" : "none",
            }}
          >
            <span aria-hidden="true" className={bumping ? "bump" : ""} style={{ fontSize: 15 }}>
              🔥
            </span>
            <span aria-hidden="true" style={{ fontSize: 18, fontWeight: 900, color: checkedIn ? C.gold : C.cream }}>
              {streak}
            </span>
            <span
              aria-hidden="true"
              style={{ fontSize: 11, color: checkedIn ? C.gold : C.dusty, fontFamily: BODY_FONT, fontWeight: 600 }}
            >
              {checkedIn ? "done" : "streak"}
            </span>
          </button>
          <button
            ref={settingsBtnRef}
            className="icon-btn"
            onClick={onSettings}
            aria-haspopup="dialog"
            aria-label="Settings"
          >
            <Settings size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      {teams.length > 0 && (
        <TeamSwitcher teams={teams} curKey={curKey} onPick={onPick} onAdd={onAdd} onManage={onManage} />
      )}
    </header>
  );
});

/**
 * Press-and-hold detection for the team circles. Holding ~half a second calls onLong;
 * moving the finger (scrolling the row) or letting go early cancels it.
 * Returns pointer handlers plus a flag so the click that follows a long press is ignored.
 */
function useLongPress(onLong, ms = 500) {
  const timer = useRef(null);
  const start = useRef(null);
  const fired = useRef(false);
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);
  return {
    wasLong: () => {
      const f = fired.current;
      fired.current = false;
      return f;
    },
    bind: arg => ({
      onPointerDown: e => {
        if (e.button !== 0) return;
        // Taken now: by the time the timer fires, React has emptied e.currentTarget
        const el = e.currentTarget;
        fired.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        cancel();
        timer.current = setTimeout(() => {
          fired.current = true;
          timer.current = null;
          if (navigator.vibrate) navigator.vibrate(15);
          onLong(arg, el);
        }, ms);
      },
      onPointerMove: e => {
        const s = start.current;
        if (timer.current && s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel();
      },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onContextMenu: e => e.preventDefault(), // stop the phone's own long-press menu
    }),
  };
}

/** Row of team circles. "All" (the My Teams overview) appears when there are 2+ teams.
 *  "+ Add" at the end opens the team picker; holding a team opens the reorder/remove panel. */
function TeamSwitcher({ teams, curKey, onPick, onAdd, onManage }) {
  const multi = teams.length > 1;
  const ring = color => `0 0 0 2px ${C.bg}, 0 0 0 4px ${color}`;
  const press = useLongPress((key, el) => onManage && onManage(key, el));
  return (
    <div
      role="group"
      aria-label="Your teams"
      // Padding (cancelled by the negative margin, so nothing moves) leaves room for the 5px focus ring,
      // which a scrolling container would otherwise clip.
      style={{
        display: "flex",
        gap: 6,
        overflowX: "auto",
        padding: "8px 6px 8px",
        margin: "-4px -4px -6px",
        position: "relative",
      }}
    >
      {multi && (
        <button className="av-btn" onClick={() => onPick("all")} aria-pressed={curKey === "all"}>
          <span
            className="av"
            aria-hidden="true"
            style={{
              background: curKey === "all" ? C.gold : C.bgDeep,
              color: curKey === "all" ? C.midnight : C.cream,
              border: `1px solid ${C.dusty}44`,
              boxShadow: curKey === "all" ? ring(C.gold) : "none",
            }}
          >
            <LayoutGrid size={20} />
          </span>
          <span className="av-label" style={{ color: curKey === "all" ? C.gold : C.dusty }}>
            All
          </span>
        </button>
      )}
      {teams.map(x => {
        const on = x.key === curKey;
        return (
          <button
            key={x.key}
            className="av-btn"
            {...press.bind(x.key)}
            onClick={() => {
              if (!press.wasLong()) onPick(x.key);
            }}
            aria-pressed={on}
          >
            <span
              className="av"
              aria-hidden="true"
              style={{
                background: x.t.color,
                color: badgeLetters(x.t.color, x.t.accent),
                boxShadow: on ? ring(C.gold) : "none",
              }}
            >
              {teamAbbr(x.t)}
            </span>
            <span className="av-label" style={{ color: on ? C.gold : C.dusty }}>
              {x.t.name}
              <span className="sr-only"> ({sportLabel(x.sp)})</span>
            </span>
          </button>
        );
      })}
      {onAdd && (
        <button className="av-btn" onClick={onAdd} aria-label="Add teams">
          <span
            className="av"
            aria-hidden="true"
            style={{ background: "transparent", color: C.dusty, border: `2px dashed ${C.dusty}66` }}
          >
            <Plus size={20} />
          </span>
          <span className="av-label" aria-hidden="true" style={{ color: C.dusty }}>
            Add
          </span>
        </button>
      )}
    </div>
  );
}

const TAB_ICONS = { Home: Home, Schedule: CalendarDays, Roster: Users, "Water Cooler": MessageCircle };

export function BottomNav({ tabs, active, onChange }) {
  return (
    <nav aria-label="Sections" className="bottom-nav">
      {tabs.map(tab => {
        const Icon = TAB_ICONS[tab];
        const on = tab === active;
        return (
          <button
            key={tab}
            className="bn-btn"
            onClick={() => onChange(tab)}
            aria-current={on ? "page" : undefined}
            style={{ color: on ? C.gold : C.dusty }}
          >
            <Icon size={21} strokeWidth={on ? 2.5 : 2} aria-hidden="true" />
            {tab}
          </button>
        );
      })}
    </nav>
  );
}

/** "Updated 3 min ago · Scores via ESPN" + a Refresh button. Offline: "Offline, showing last saved". */
export function UpdatedBar({ at, busy, offline, stale, onRefresh, now }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        marginBottom: 12,
        fontFamily: BODY_FONT,
        fontSize: 11,
        color: C.dusty,
      }}
    >
      {offline ? (
        <span role="status" style={{ display: "flex", alignItems: "center", gap: 6, color: C.gold, fontWeight: 700 }}>
          <WifiOff size={13} aria-hidden="true" />
          Offline, showing last saved{at ? ` (${timeAgo(at, now)})` : ""}
        </span>
      ) : stale ? (
        // Online, but the server is having trouble: the saved copy is shown (public/sw.js)
        <span role="status" style={{ color: C.gold, fontWeight: 700 }}>
          Showing last saved{at ? ` (${timeAgo(at, now)})` : ""}. Server trouble, try Refresh later.
        </span>
      ) : (
        <span>{busy ? "Updating…" : at ? `Updated ${timeAgo(at, now)}` : "Loading…"} · Scores via ESPN</span>
      )}
      <button
        className="text-btn"
        onClick={onRefresh}
        disabled={busy}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          color: busy ? C.dusty : C.cream,
          fontSize: 12,
          fontWeight: 600,
          padding: "6px 2px",
          cursor: busy ? "default" : "pointer",
        }}
      >
        <RefreshCw size={14} aria-hidden="true" className={busy ? "spin" : ""} />
        Refresh
      </button>
    </div>
  );
}

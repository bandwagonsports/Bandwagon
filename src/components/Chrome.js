// App frame: header (streak, settings, team switcher), bottom tab bar, and the "Updated · Refresh" line.
import { forwardRef } from "react";
import { Home, CalendarDays, Users, MessageCircle, Settings, RefreshCw, LayoutGrid } from "lucide-react";
import { C, GRAIN, BODY_FONT, readableOn } from "../theme";
import { sportLabel } from "../data";
import { timeAgo } from "../utils";
import { teamAbbr } from "./common";

export const Header = forwardRef(function Header(
  { tint, streak, checkedIn, bumping, streakOpen, onStreak, onSettings, settingsBtnRef, teams, curKey, onPick }, streakBtnRef
) {
  return (
    <header style={{ padding: "calc(16px + env(safe-area-inset-top)) 16px 12px", background: `linear-gradient(160deg, ${tint}cc 0%, ${C.bg} 70%)`, borderBottom: `1px solid ${C.dusty}22`, position: "relative" }}>
      <div style={{ position: "absolute", inset: 0, background: GRAIN, pointerEvents: "none" }} />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, position: "relative", gap: 8 }}>
        <span className="pill" style={{ background: C.red, color: "#fff", fontSize: 12, padding: "4px 12px" }}>BANDWAGON</span>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button ref={streakBtnRef} onClick={onStreak} aria-haspopup="dialog" aria-expanded={streakOpen}
            aria-label={`Streak: ${streak} day${streak === 1 ? "" : "s"}${checkedIn ? ", checked in today" : ", tap to check in"}. Show badges`}
            style={{ display: "flex", alignItems: "center", gap: 6, height: 36, background: checkedIn ? "#1c2200" : C.bgCard, border: `1px solid ${checkedIn ? C.gold + "77" : C.dusty + "44"}`, borderRadius: 18, padding: "0 14px", cursor: "pointer", boxShadow: checkedIn ? "0 0 10px #F5C84244" : "none" }}>
            <span aria-hidden="true" className={bumping ? "bump" : ""} style={{ fontSize: 15 }}>🔥</span>
            <span aria-hidden="true" style={{ fontSize: 18, fontWeight: 900, color: checkedIn ? C.gold : C.cream }}>{streak}</span>
            <span aria-hidden="true" style={{ fontSize: 11, color: checkedIn ? C.gold : C.dusty, fontFamily: BODY_FONT, fontWeight: 600 }}>{checkedIn ? "done" : "streak"}</span>
          </button>
          <button ref={settingsBtnRef} className="icon-btn" onClick={onSettings} aria-haspopup="dialog" aria-label="Settings">
            <Settings size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      {teams.length > 0 && <TeamSwitcher teams={teams} curKey={curKey} onPick={onPick} />}
    </header>
  );
});

/** Row of team circles. "All" (the My Teams overview) appears when there are 2+ teams. */
function TeamSwitcher({ teams, curKey, onPick }) {
  const multi = teams.length > 1;
  const ring = color => `0 0 0 2px ${C.bg}, 0 0 0 4px ${color}`;
  return (
    <div role="group" aria-label="Your teams" style={{ display: "flex", gap: 6, overflowX: "auto", padding: "4px 2px 2px", position: "relative" }}>
      {multi && (
        <button className="av-btn" onClick={() => onPick("all")} aria-pressed={curKey === "all"}>
          <span className="av" aria-hidden="true" style={{ background: curKey === "all" ? C.gold : C.bgDeep, color: curKey === "all" ? C.midnight : C.cream, border: `1px solid ${C.dusty}44`, boxShadow: curKey === "all" ? ring(C.gold) : "none" }}>
            <LayoutGrid size={20} />
          </span>
          <span className="av-label" style={{ color: curKey === "all" ? C.gold : C.dusty }}>All</span>
        </button>
      )}
      {teams.map(x => {
        const on = x.key === curKey;
        return (
          <button key={x.key} className="av-btn" onClick={() => onPick(x.key)} aria-pressed={on}>
            <span className="av" aria-hidden="true" style={{ background: x.t.color, color: readableOn(x.t.color, x.t.accent), boxShadow: on ? ring(C.gold) : "none", opacity: on || curKey === "all" ? 1 : 0.75 }}>
              {teamAbbr(x.t)}
            </span>
            <span className="av-label" style={{ color: on ? C.gold : C.dusty }}>{x.t.name}<span className="sr-only"> ({sportLabel(x.sp)})</span></span>
          </button>
        );
      })}
    </div>
  );
}

const TAB_ICONS = { "Home": Home, "Schedule": CalendarDays, "Roster": Users, "Water Cooler": MessageCircle };

export function BottomNav({ tabs, active, onChange }) {
  return (
    <nav aria-label="Sections" className="bottom-nav">
      {tabs.map(tab => {
        const Icon = TAB_ICONS[tab];
        const on = tab === active;
        return (
          <button key={tab} className="bn-btn" onClick={() => onChange(tab)} aria-current={on ? "page" : undefined} style={{ color: on ? C.gold : C.dusty }}>
            <Icon size={21} strokeWidth={on ? 2.5 : 2} aria-hidden="true" />
            {tab}
          </button>
        );
      })}
    </nav>
  );
}

/** "Updated 3 min ago · Scores via ESPN" + a Refresh button. */
export function UpdatedBar({ at, busy, onRefresh, now }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12, fontFamily: BODY_FONT, fontSize: 11, color: C.dusty }}>
      <span>{busy ? "Updating…" : at ? `Updated ${timeAgo(at, now)}` : "Loading…"} · Scores via ESPN</span>
      <button className="text-btn" onClick={onRefresh} disabled={busy}
        style={{ display: "flex", alignItems: "center", gap: 5, color: busy ? C.dusty : C.cream, fontSize: 12, fontWeight: 600, padding: "6px 2px", cursor: busy ? "default" : "pointer" }}>
        <RefreshCw size={14} aria-hidden="true" className={busy ? "spin" : ""} />
        Refresh
      </button>
    </div>
  );
}

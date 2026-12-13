// Schedule: one team's record + month calendar, or (for "All") a combined list of recent and upcoming games.
import { useMemo, useState } from "react";
import { List, CalendarDays, Check, X } from "lucide-react";
import { C, BODY_FONT, badgeLetters } from "../theme";
import { sportLabel } from "../data";
import { dayKey, daysFrom, friendlyDate, gameWhen, gameTime, scoreLine, matchup, resultLetter } from "../utils";
import { Shimmer, TeamMark, teamAbbr } from "./common";

let lastView = "list"; // remembered across team switches while the page is open

const NOT_LOADED = "Upcoming matches didn't load. Try Refresh."; // soccer fixtures failed: not the same as none

/**
 * Calendar marker for a game. The shape says the result, so it never depends on color alone:
 * check = win, cross = loss, empty ring = upcoming, filled dot = draw. Decorative: the day button's
 * label already says it in words.
 */
function Mark({ kind }) {
  const box = { display: "flex", alignItems: "center", justifyContent: "center", width: 10, height: 10, marginTop: 2 };
  return (
    <span aria-hidden="true" data-mark={kind} style={box}>
      {kind === "win" && <Check size={10} strokeWidth={4} color={C.green} />}
      {kind === "loss" && <X size={10} strokeWidth={4} color={C.red} />}
      {kind === "upcoming" && (
        <span style={{ width: 8, height: 8, borderRadius: "50%", border: `2px solid ${C.blue}` }} />
      )}
      {kind === "draw" && <span style={{ width: 6, height: 6, borderRadius: "50%", background: C.gold }} />}
    </span>
  );
}

export default function ScheduleTab({ team, tc, ta, scores, scoresLoading, scoresError, now }) {
  const [view, setView] = useState(lastView);
  const [monthOffset, setMonthOffset] = useState(0);
  const [selDate, setSelDate] = useState(null);

  const viewDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const monthStr = viewDate.toLocaleString("en-US", { month: "long" });
  const dim = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 0).getDate();
  const fdow = viewDate.getDay();
  const todayKey = dayKey(now);
  const gamesByDay = useMemo(() => {
    const map = {};
    (scores?.games || []).forEach(g => {
      if (g.date && !g.canceled) map[dayKey(gameWhen(g))] = g;
    });
    return map;
  }, [scores]);
  const small = { fontSize: 11, color: C.dusty, fontFamily: BODY_FONT };

  return (
    <div>
      {/* Record banner */}
      <div
        className="card ai"
        style={{
          marginBottom: 14,
          padding: "14px 16px",
          border: `1px solid ${C.dusty}22`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div>
          {/* Label says what the record covers ("THIS SEASON", "WORLD CUP RESULTS") */}
          <div style={{ ...small, fontWeight: 700, letterSpacing: 0.5, marginBottom: 4 }}>
            {(scores?.recordLabel || "This season").toUpperCase()}
          </div>
          {scoresLoading ? (
            <Shimmer lines={1} label="Loading record…" />
          ) : (
            <>
              <div
                style={{
                  fontSize: scores?.record ? 32 : 20,
                  fontWeight: 900,
                  color: C.cream,
                  letterSpacing: scores?.record ? -1 : 0,
                }}
              >
                {scores?.record || (scoresError ? "—" : "No results yet")}
              </div>
              {scores?.standing && (
                <div style={{ fontSize: 12, color: C.tan, fontFamily: BODY_FONT, marginTop: 2 }}>{scores.standing}</div>
              )}
              {scores?.lastGame && (
                <div style={{ ...small, marginTop: 2 }}>
                  Last: {scoreLine(scores.lastGame, team.sport)} · {friendlyDate(scores.lastGame.date, { now })}
                </div>
              )}
            </>
          )}
        </div>
        <div
          aria-hidden="true"
          style={{
            width: 52,
            height: 52,
            borderRadius: 13,
            background: tc,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 11,
            fontWeight: 900,
            color: badgeLetters(tc, ta),
            boxShadow: `0 0 14px ${tc}66`,
          }}
        >
          {teamAbbr(team)}
        </div>
      </div>

      {/* List / Calendar switch (the choice is remembered while the app is open) */}
      <div
        role="group"
        aria-label="Schedule view"
        style={{
          display: "flex",
          background: C.bgDeep,
          borderRadius: 12,
          padding: 3,
          marginBottom: 14,
          border: `1px solid ${C.dusty}22`,
        }}
      >
        {[
          ["list", "List", List],
          ["calendar", "Calendar", CalendarDays],
        ].map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => {
              setView(id);
              lastView = id;
            }}
            aria-pressed={view === id}
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "8px 0",
              borderRadius: 9,
              border: "none",
              cursor: "pointer",
              fontFamily: BODY_FONT,
              fontSize: 13,
              fontWeight: 700,
              background: view === id ? C.bgCard : "transparent",
              color: view === id ? C.gold : C.dusty,
              boxShadow: view === id ? "0 1px 6px #0006" : "none",
            }}
          >
            <Icon size={15} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {view === "list" && (
        <GameList
          games={scores?.games || []}
          incomplete={!!scores?.scheduleIncomplete}
          sport={team.sport}
          loading={scoresLoading}
          now={now}
        />
      )}

      {view === "calendar" && (
        <>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <h2 aria-live="polite" style={{ fontSize: 22, fontWeight: 900, letterSpacing: -0.5, color: C.cream }}>
              {monthStr} {viewDate.getFullYear()}
            </h2>
            <div style={{ display: "flex", gap: 8 }}>
              {[
                ["‹", -1, "Previous month"],
                ["›", 1, "Next month"],
              ].map(([sym, step, label]) => (
                <button
                  key={sym}
                  onClick={() => {
                    setMonthOffset(o => o + step);
                    setSelDate(null);
                  }}
                  aria-label={label}
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    border: `1px solid ${C.dusty}33`,
                    background: C.bgCard,
                    color: C.cream,
                    fontSize: 18,
                    cursor: "pointer",
                  }}
                >
                  <span aria-hidden="true">{sym}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Calendar — game dots pulled from scores API */}
          <div className="card" style={{ padding: 14, marginBottom: 14 }}>
            <div
              aria-hidden="true"
              style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 2, marginBottom: 8 }}
            >
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(d => (
                <div key={d} style={{ ...small, textAlign: "center", fontWeight: 600 }}>
                  {d}
                </div>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 3 }}>
              {Array.from({ length: fdow }).map((_, i) => (
                <div key={"e" + i} />
              ))}
              {Array.from({ length: dim }).map((_, i) => {
                const day = i + 1;
                const key = dayKey(new Date(viewDate.getFullYear(), viewDate.getMonth(), day));
                const isT = key === todayKey;
                const game = gamesByDay[key];
                const markKind = !game
                  ? null
                  : !game.completed
                    ? "upcoming"
                    : game.result === "W"
                      ? "win"
                      : game.result === "L"
                        ? "loss"
                        : "draw";
                const dayLabel = [
                  `${monthStr} ${day}`,
                  isT ? "today" : null,
                  !game
                    ? "no game"
                    : !game.completed
                      ? `upcoming game ${game.homeAway === "home" ? "vs" : "at"} ${game.opponent}`
                      : `${game.result === "W" ? "win" : game.result === "L" ? "loss" : "game"} ${game.homeAway === "home" ? "vs" : "at"} ${game.opponent}`,
                ]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <button
                    key={day}
                    type="button"
                    className="cal-cell"
                    aria-label={dayLabel}
                    aria-pressed={selDate === day}
                    style={{
                      // No team tint: the number and the result markers must stay readable for every team
                      background: isT || selDate === day ? C.bgDeep : "transparent",
                      border: isT ? `1px solid ${C.gold}` : "1px solid transparent",
                    }}
                    onClick={() => setSelDate(selDate === day ? null : day)}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        fontSize: 12,
                        fontWeight: isT ? 800 : 400,
                        fontFamily: BODY_FONT,
                        color: isT ? C.gold : C.cream,
                      }}
                    >
                      {day}
                    </span>
                    {markKind && <Mark kind={markKind} />}
                  </button>
                );
              })}
            </div>
            <div aria-hidden="true" style={{ display: "flex", gap: 14, marginTop: 12, justifyContent: "center" }}>
              {[
                ["win", "Win"],
                ["loss", "Loss"],
                ["upcoming", "Upcoming"],
              ].map(([kind, l]) => (
                <div key={l} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <Mark kind={kind} />
                  <span style={small}>{l}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Tapped date detail */}
          {selDate &&
            (() => {
              const g = gamesByDay[dayKey(new Date(viewDate.getFullYear(), viewDate.getMonth(), selDate))];
              return (
                <div className="card ai" aria-live="polite" style={{ padding: 15, border: `1px solid ${C.gold}44` }}>
                  <div style={{ fontSize: 12, color: C.dusty, fontFamily: BODY_FONT, marginBottom: 6 }}>
                    {monthStr} {selDate}
                  </div>
                  {g ? (
                    <>
                      <div style={{ fontSize: 18, fontWeight: 900, color: C.cream, marginBottom: 4 }}>{matchup(g)}</div>
                      <div style={{ fontSize: 12, color: C.tan, fontFamily: BODY_FONT }}>
                        {g.completed ? scoreLine(g, team.sport) : gameTime(g, now)}
                        {g.competition ? ` · ${g.competition}` : ""}
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT }}>No game this day.</div>
                  )}
                </div>
              );
            })()}
        </>
      )}
    </div>
  );
}

/** One team's games as a list: what's coming up, then results (newest first). Shows 8 of each, with "Show more". */
function GameList({ games, incomplete, sport, loading, now }) {
  const [moreUp, setMoreUp] = useState(false);
  const [moreDone, setMoreDone] = useState(false);
  if (loading) return <Shimmer lines={4} label="Loading schedule…" />;
  const real = games.filter(g => g.date);
  const upcoming = real.filter(g => !g.completed);
  const results = real.filter(g => g.completed).reverse();
  const resultColor = r => (r === "W" ? C.green : r === "L" ? C.redText : C.gold);

  const section = (title, list, more, setMore, empty) => (
    <section style={{ marginBottom: 18 }}>
      <h2
        style={{
          fontSize: 11,
          fontWeight: 800,
          color: C.dusty,
          letterSpacing: 1,
          marginBottom: 8,
          fontFamily: BODY_FONT,
        }}
      >
        {title}
      </h2>
      {list.length ? (
        <>
          <ul className="card" style={{ listStyle: "none", border: `1px solid ${C.dusty}22` }}>
            {(more ? list : list.slice(0, 8)).map((g, i) => (
              <li
                key={g.id || i}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "11px 14px",
                  borderTop: i ? `1px solid ${C.dusty}18` : "none",
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: C.cream }}>{matchup(g)}</div>
                  <div style={{ fontSize: 12, color: C.dusty, fontFamily: BODY_FONT }}>
                    {g.completed ? friendlyDate(g.date, { now }) : gameTime(g, now)}
                    {g.stage ? ` · ${g.stage}` : ""}
                    {g.canceled ? " · Postponed" : ""}
                  </div>
                </div>
                {g.completed && g.teamScore != null && (
                  <span style={{ fontSize: 15, fontWeight: 900, color: resultColor(g.result), flexShrink: 0 }}>
                    {resultLetter(g.result, sport)} {g.teamScore}–{g.oppScore}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {list.length > 8 && (
            <button
              className="text-btn"
              onClick={() => setMore(m => !m)}
              style={{ color: C.gold, fontSize: 13, fontWeight: 700, padding: "10px 2px" }}
            >
              {more ? "Show fewer" : `Show all ${list.length}`}
            </button>
          )}
        </>
      ) : (
        <p
          className="card"
          style={{ padding: 14, fontSize: 13, color: C.dusty, fontFamily: BODY_FONT, border: `1px solid ${C.dusty}22` }}
        >
          {empty}
        </p>
      )}
    </section>
  );

  return (
    <div>
      {section(
        "COMING UP",
        upcoming,
        moreUp,
        setMoreUp,
        incomplete ? NOT_LOADED : "No upcoming games on the schedule.",
      )}
      {section("RESULTS", results, moreDone, setMoreDone, "No results yet this season.")}
    </div>
  );
}

/** "All" schedule: every team's games from the past week and the next two weeks, in one list. */
export function AllSchedule({ teams, scoresMap, now }) {
  const rows = [];
  teams.forEach(x =>
    (scoresMap[x.key]?.data?.games || []).forEach(g => {
      if (!g.date || g.canceled) return;
      const n = daysFrom(gameWhen(g), now);
      if (g.completed ? n >= -7 && n <= 0 : n >= 0 && n <= 14) rows.push({ x, g });
    }),
  );
  const recent = rows.filter(r => r.g.completed).sort((a, b) => new Date(b.g.date) - new Date(a.g.date));
  const upcoming = rows.filter(r => !r.g.completed).sort((a, b) => new Date(a.g.date) - new Date(b.g.date));
  const loading = teams.some(x => !scoresMap[x.key]?.data && !scoresMap[x.key]?.error);
  const incomplete = teams.some(x => scoresMap[x.key]?.data?.scheduleIncomplete);

  const section = (title, list, empty) => (
    <section style={{ marginBottom: 18 }}>
      <h2
        style={{
          fontSize: 11,
          fontWeight: 800,
          color: C.dusty,
          letterSpacing: 1,
          marginBottom: 8,
          fontFamily: BODY_FONT,
        }}
      >
        {title}
      </h2>
      {list.length ? (
        <ul className="card" style={{ listStyle: "none", border: `1px solid ${C.dusty}22` }}>
          {list.map(({ x, g }, i) => (
            <li
              key={x.key + g.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "11px 14px",
                borderTop: i ? `1px solid ${C.dusty}18` : "none",
              }}
            >
              <TeamMark t={x.t} size={32} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 800, color: C.cream }}>
                  {x.t.name} <span style={{ fontWeight: 600, color: C.tan }}>{matchup(g)}</span>
                </div>
                <div style={{ fontSize: 12, color: C.dusty, fontFamily: BODY_FONT }}>
                  {g.competition || sportLabel(x.sp)} · {g.completed ? friendlyDate(g.date, { now }) : gameTime(g, now)}
                </div>
              </div>
              {g.completed && (
                <span
                  style={{
                    fontSize: 15,
                    fontWeight: 900,
                    color: g.result === "W" ? C.green : g.result === "L" ? C.redText : C.gold,
                    flexShrink: 0,
                  }}
                >
                  {resultLetter(g.result, x.sp)} {g.teamScore}–{g.oppScore}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p
          className="card"
          style={{ padding: 14, fontSize: 13, color: C.dusty, fontFamily: BODY_FONT, border: `1px solid ${C.dusty}22` }}
        >
          {empty}
        </p>
      )}
    </section>
  );

  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 900, letterSpacing: -0.5, color: C.cream, marginBottom: 12 }}>Schedule</h1>
      {loading && !rows.length ? (
        <Shimmer lines={4} label="Loading schedules…" />
      ) : (
        <>
          {section(
            "COMING UP · NEXT 2 WEEKS",
            upcoming,
            incomplete ? NOT_LOADED : "No games for your teams in the next two weeks.",
          )}
          {section("RESULTS · LAST 7 DAYS", recent, "No games for your teams in the past week.")}
          <p style={{ fontSize: 12, color: C.dusty, fontFamily: BODY_FONT }}>
            Pick a team above to see its full calendar.
          </p>
        </>
      )}
    </div>
  );
}

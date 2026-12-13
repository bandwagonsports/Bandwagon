// "All" view: one card per team with record, last result and next game. Uses scores only (no AI), so it's quick.
import { ChevronRight } from "lucide-react";
import { C, BODY_FONT, teamAccent } from "../theme";
import { sportLabel } from "../data";
import { friendlyDate, gameTime, scoreLine, matchup, seasonNote } from "../utils";
import { TeamMark, Shimmer } from "./common";
import WeeklyWrap from "./WeeklyWrap";

export default function MyTeams({ teams, scoresMap, onOpen, onToast, now }) {
  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 900, letterSpacing: -0.5, color: C.cream, marginBottom: 12 }}>My Teams</h1>
      <WeeklyWrap teams={teams} scoresMap={scoresMap} now={now} onToast={onToast} />
      <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: 10 }}>
        {teams.map(x => (
          <li key={x.key} className="ai">
            <TeamCard x={x} s={scoresMap[x.key]} onOpen={onOpen} now={now} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function TeamCard({ x, s, onOpen, now }) {
  const d = s?.data;
  const note = seasonNote(x.sp, d);
  const small = { fontSize: 12, color: C.dusty, fontFamily: BODY_FONT };
  const resultColor = r => (r === "W" ? C.green : r === "L" ? C.redText : C.gold);
  return (
    <button
      className="card tcard"
      onClick={() => onOpen(x.key)}
      style={{ borderLeft: `4px solid ${teamAccent(x.t.color, x.t.accent)}` }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <TeamMark t={x.t} size={42} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="blk" style={{ fontSize: 19, fontWeight: 900, lineHeight: 1.1 }}>
            {x.t.name}
          </span>
          <span className="blk" style={small}>
            {sportLabel(x.sp)}
            {d?.record ? ` · ${d.record}` : ""}
          </span>
          {d?.standing && (
            <span className="blk" style={{ ...small, color: C.tan }}>
              {d.standing}
            </span>
          )}
        </span>
        <ChevronRight size={18} color={C.dusty} aria-hidden="true" />
      </span>
      {!d && !s?.error && <Shimmer lines={2} label="Loading scores…" />}
      {!d && s?.error && (
        <span className="blk" style={{ ...small, marginTop: 10 }}>
          Couldn't load scores. Try Refresh.
        </span>
      )}
      {d && (
        <span
          className="blk"
          style={{
            marginTop: 10,
            display: "grid",
            gridTemplateColumns: "auto 1fr",
            columnGap: 10,
            rowGap: 4,
            fontFamily: BODY_FONT,
            fontSize: 13,
          }}
        >
          {d.lastGame && (
            <>
              <span style={small}>Last</span>
              <span style={{ color: C.cream }}>
                <span style={{ fontWeight: 700, color: resultColor(d.lastGame.result) }}>
                  {scoreLine(d.lastGame, x.sp)}
                </span>
                <span style={small}> · {friendlyDate(d.lastGame.date, { now })}</span>
              </span>
            </>
          )}
          <span style={small}>Next</span>
          {d.nextGame ? (
            <span style={{ color: C.cream }}>
              {matchup(d.nextGame)}
              <span style={small}>
                {" "}
                · {gameTime(d.nextGame, now)}
                {d.nextGame.competition ? ` · ${d.nextGame.competition}` : ""}
              </span>
            </span>
          ) : (
            <span style={{ color: C.tan }}>{note}</span>
          )}
        </span>
      )}
    </button>
  );
}

/** Shown on Roster / Water Cooler while "All" is selected: those are per-team pages. */
export function PickTeam({ teams, what, onPick }) {
  return (
    <div className="card" style={{ padding: 18, border: `1px solid ${C.dusty}22` }}>
      <h1 style={{ fontSize: 20, fontWeight: 900, color: C.cream, marginBottom: 4 }}>Pick a team</h1>
      <p style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT, marginBottom: 14 }}>
        Choose whose {what} to see.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {teams.map(x => (
          <button
            key={x.key}
            className="trow"
            style={{ marginBottom: 0, gap: 12, color: C.cream }}
            onClick={() => onPick(x.key)}
          >
            <TeamMark t={x.t} size={32} />
            <span style={{ fontSize: 16, fontWeight: 800 }}>{x.t.name}</span>
            <span style={{ fontSize: 12, color: C.dusty, fontFamily: BODY_FONT }}>{sportLabel(x.sp)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

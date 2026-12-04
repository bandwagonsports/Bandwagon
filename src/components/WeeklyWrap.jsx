// Weekly Wrap card: your teams' last 7 days at a glance, plus what's coming up. Scores only, no AI.
import { C, BODY_FONT } from "../theme";
import { gameTime, matchup, scoreLine } from "../utils";
import { weeklyWrap, wrapShare } from "../wrap";
import { TeamMark, Shimmer, ShareButton } from "./common";

const WORD = { W: "Win", L: "Loss", D: "Draw", T: "Tie" };

export default function WeeklyWrap({ teams, scoresMap, now, onToast }) {
  const w = weeklyWrap(teams, scoresMap, now);
  const color = r => (r === "W" ? C.green : r === "L" ? C.redText : C.gold);
  const small = { fontSize: 12, color: C.dusty, fontFamily: BODY_FONT };
  const multi = teams.length > 1;

  return (
    <section
      aria-labelledby="wrap-title"
      className="card ai"
      style={{ border: `1px solid ${C.gold}44`, marginBottom: 14 }}
    >
      <div
        style={{
          padding: "11px 15px 8px",
          background: `linear-gradient(90deg, ${C.gold}33, transparent)`,
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <h2 id="wrap-title" className="pill" style={{ background: C.gold, color: C.midnight }}>
          WEEKLY WRAP
        </h2>
        <span style={small}>{w.range}</span>
      </div>

      <div style={{ padding: "8px 15px 12px" }}>
        {w.loading && !w.totals.games ? (
          <Shimmer lines={2} />
        ) : (
          <>
            <p style={{ fontSize: 22, fontWeight: 900, color: C.cream, lineHeight: 1.15, marginBottom: 10 }}>
              {w.totals.games ? w.summary : multi ? "Quiet week. None of your teams played." : "Quiet week. No games."}
            </p>

            {/* One line per team (only when following several, or when the one team played) */}
            {(multi || w.totals.games > 0) && (
              <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: 7, marginBottom: 10 }}>
                {w.rows.map(({ x, results }) => (
                  <li key={x.key} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <TeamMark t={x.t} size={26} />
                    <span
                      style={{
                        fontSize: 14,
                        fontWeight: 800,
                        color: C.cream,
                        minWidth: 0,
                        flexShrink: 1,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {x.t.name}
                    </span>
                    <span style={{ display: "flex", gap: 4, marginLeft: "auto", flexShrink: 0 }}>
                      {results.length ? (
                        results.map(({ g, letter }) => (
                          <span
                            key={g.id}
                            title={scoreLine(g, x.sp)}
                            style={{
                              minWidth: 24,
                              height: 24,
                              padding: "0 5px",
                              borderRadius: 6,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: 12,
                              fontWeight: 900,
                              fontFamily: BODY_FONT,
                              background: color(letter) + "26",
                              color: color(letter),
                              border: `1px solid ${color(letter)}55`,
                            }}
                          >
                            <span aria-hidden="true">{letter}</span>
                            <span className="sr-only">
                              {WORD[letter]} {g.teamScore} to {g.oppScore} {matchup(g)}.
                            </span>
                          </span>
                        ))
                      ) : (
                        <span style={small}>Didn't play</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {w.best && (
              <p style={{ ...small, color: C.tan, marginBottom: 4 }}>
                <span style={{ fontWeight: 700, color: C.cream }}>Best win: </span>
                {multi ? `${w.best.x.t.name} ` : ""}
                {w.best.line}
              </p>
            )}
            <p style={small}>
              <span style={{ fontWeight: 700, color: C.cream }}>Coming up: </span>
              {w.upcoming ? (
                <>
                  {w.upcoming} game{w.upcoming === 1 ? "" : "s"} in the next 7 days. Next:{" "}
                  {multi ? `${w.next.x.t.name} ` : ""}
                  {matchup(w.next.g)}, {gameTime(w.next.g, now)}.
                </>
              ) : (
                "No games in the next 7 days."
              )}
            </p>

            {w.totals.games > 0 && (
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 2, marginBottom: -8 }}>
                <ShareButton what="weekly wrap" onDone={onToast} getItem={() => wrapShare(w)} />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

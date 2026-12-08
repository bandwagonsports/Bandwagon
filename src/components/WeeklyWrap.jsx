// Weekly Wrap card: your teams' Tuesday-to-Monday week at a glance, plus what's coming up. Scores only, no AI.
import { C, BODY_FONT } from "../theme";
import { daysFrom, friendlyDate, gameTime, gameWhen, matchup, scoreLine } from "../utils";
import { weeklyWrap, wrapHeadline, wrapShare } from "../wrap";
import { TeamMark, Shimmer, ShareButton } from "./common";

const WORD = { W: "Win", L: "Loss", D: "Draw", T: "Tie" };

/** What a team's row says when it has no result yet this week. */
function waiting({ left, live, missing, unavailable }, now) {
  if (live) return "Live now";
  if (unavailable) return "Schedule unavailable";
  if (missing) return "Result unavailable";
  if (!left.length) return "No games this week";
  // An older game still without a result mustn't hide the team's next one
  const next = left.find(g => daysFrom(gameWhen(g), now) >= 0);
  if (!next) return "Awaiting result";
  const when = gameWhen(next);
  const days = daysFrom(when, now);
  if (days < 2) return days ? "Plays tomorrow" : "Plays today";
  return `Plays ${friendlyDate(when, { now })}`;
}

/** What's missing for a team that does have results, so it's clear which team a warning is about. */
function gap({ results, missing, overdue, unavailable }) {
  if (!results.length) return null;
  if (unavailable) return "Schedule unavailable";
  if (missing) return "Result unavailable";
  return overdue ? "Awaiting result" : null;
}

/** Why the week can't be summed up yet. */
function problem(w, multi) {
  if (!w.rows.some(r => r.unavailable)) return "Some results are missing.";
  return multi ? "Couldn't load every schedule." : "Couldn't load the full schedule.";
}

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
        {/* Always on the page, so screen readers hear the headline when loading finishes */}
        <div role="status">
          {w.status === "loading" ? (
            <span className="sr-only">Loading this week's games.</span>
          ) : (
            <div className="reveal">
              <p style={{ fontSize: 22, fontWeight: 900, color: C.cream, lineHeight: 1.15, marginBottom: 10 }}>
                {wrapHeadline(w, multi)}
              </p>
              {w.status === "unknown" && <p style={{ ...small, marginBottom: 10 }}>{problem(w, multi)} Try Refresh.</p>}
            </div>
          )}
        </div>
        {w.status === "loading" ? (
          <Shimmer lines={2} />
        ) : (
          <div className="reveal">
            {/* One line per team (a lone team only once it has played, is live, or is missing a result) */}
            {(multi || w.totals.games > 0 || w.rows.some(r => r.live || r.missing)) && (
              <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: 7, marginBottom: 10 }}>
                {w.rows.map(row => {
                  const { x, results } = row;
                  const note = gap(row);
                  return (
                    <li
                      key={x.key}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        columnGap: 10,
                        flexWrap: note ? "wrap" : "nowrap",
                      }}
                    >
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
                          <span style={small}>{waiting(row, now)}</span>
                        )}
                      </span>
                      {note && <span style={{ ...small, flexBasis: "100%", textAlign: "right" }}>{note}</span>}
                    </li>
                  );
                })}
              </ul>
            )}

            {w.best && (
              <p style={{ ...small, color: C.tan, marginBottom: 4 }}>
                <span style={{ fontWeight: 700, color: C.cream }}>Best win: </span>
                {multi ? `${w.best.x.t.name} ` : ""}
                {w.best.line}
              </p>
            )}
            {/* "No games" is only said when nothing is left this week either, and every schedule loaded */}
            {w.status !== "unknown" && (w.upcoming > 0 || w.status === "final" || w.status === "quiet") && (
              <p style={small}>
                <span style={{ fontWeight: 700, color: C.cream }}>Coming up: </span>
                {w.upcoming ? (
                  <>
                    {w.upcoming} game{w.upcoming === 1 ? "" : "s"} after Monday, within 7 days. Next:{" "}
                    {multi ? `${w.next.x.t.name} ` : ""}
                    {matchup(w.next.g)}, {gameTime(w.next.g, now)}.
                  </>
                ) : (
                  "No games in the next 7 days."
                )}
              </p>
            )}

            {w.totals.games > 0 && (
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 2, marginBottom: -8 }}>
                <ShareButton what="weekly wrap" onDone={onToast} getItem={() => wrapShare(w)} />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

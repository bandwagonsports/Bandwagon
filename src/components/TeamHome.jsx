// One team's Home: What You Missed (AI recap), Up Next, and a Hot Takes preview.
import { useRef, useState } from "react";
import { Share2 } from "lucide-react";
import { C, BODY_FONT, ratingColor, washFor, teamAccent, RED_PILL_BG } from "../theme";
import { friendlyDate, gameTime, scoreLine, matchup, seasonNote } from "../utils";
import { Shimmer } from "./common";
import ShareCardSheet from "./ShareCardSheet";
import { isShareable } from "../share";

export default function TeamHome({
  team,
  sport,
  tc,
  scores,
  scoresLoading,
  scoresError,
  meat,
  meatLoading,
  onSeeTakes,
  onToast,
  now,
}) {
  const small = { fontSize: 11, color: C.dusty, fontFamily: BODY_FONT };
  const note = seasonNote(sport, scores);
  const [sharing, setSharing] = useState(false);
  const shareRef = useRef(null);
  return (
    <div>
      {/* What You Missed */}
      <div className="ai" style={{ marginBottom: 12 }}>
        <div className="card" style={{ border: `1px solid ${teamAccent(team.color, team.accent)}` }}>
          <div
            style={{
              padding: "11px 15px 8px",
              background: `linear-gradient(90deg, ${tc}${washFor(tc)}, transparent)`,
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <h2 className="pill" style={{ background: RED_PILL_BG, color: C.redText }}>
              WHAT YOU MISSED
            </h2>
            {scores?.lastGame && (
              <span style={small}>
                {scoreLine(scores.lastGame, sport)} · {friendlyDate(scores.lastGame.date, { now })}
              </span>
            )}
          </div>
          <div style={{ padding: "10px 15px 15px" }}>
            {meatLoading ? (
              <Shimmer lines={3} label="Loading recap…" />
            ) : (
              <div className="reveal">
                <p style={{ fontSize: 13, lineHeight: 1.65, color: C.cream, fontFamily: BODY_FONT }}>
                  {meat?.whatYouMissed || "No recap yet. Check back after the next game."}
                </p>
                {isShareable(meat?.whatYouMissed) && (
                  <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4, marginBottom: -8 }}>
                    <button
                      ref={shareRef}
                      className="text-btn share-btn"
                      onClick={() => setSharing(true)}
                      aria-haspopup="dialog"
                      aria-label={`Share ${team.name} recap`}
                    >
                      <Share2 size={14} aria-hidden="true" /> Share
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {sharing && (
        <ShareCardSheet
          team={team}
          sport={sport}
          scores={scores}
          recap={meat?.whatYouMissed}
          now={now}
          onClose={() => setSharing(false)}
          onDone={onToast}
          returnFocusRef={shareRef}
        />
      )}

      {/* Up Next */}
      <div className="ai" style={{ marginBottom: 12 }}>
        <div className="card" style={{ border: `1px solid ${C.dusty}22` }}>
          <div style={{ padding: "11px 15px 7px" }}>
            <h2 className="pill" style={{ background: C.blue + "33", color: C.blueText }}>
              UP NEXT
            </h2>
          </div>
          <div
            style={{ padding: "8px 15px 15px", display: "flex", justifyContent: "space-between", alignItems: "center" }}
          >
            {scoresLoading ? (
              <Shimmer lines={2} label="Loading next game…" />
            ) : scores?.nextGame ? (
              <>
                <div>
                  <div style={{ fontSize: 20, fontWeight: 900, color: C.cream }}>{matchup(scores.nextGame)}</div>
                  <div style={{ fontSize: 12, color: C.dusty, fontFamily: BODY_FONT, marginTop: 2 }}>
                    {gameTime(scores.nextGame, now)}
                    {scores.nextGame.competition ? ` · ${scores.nextGame.competition}` : ""}
                  </div>
                </div>
                <div
                  aria-hidden="true"
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 11,
                    background: C.bgDeep,
                    border: `1px solid ${C.dusty}33`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 11,
                    fontWeight: 800,
                    color: C.dusty,
                  }}
                >
                  {scores.nextGame.oppAbbr}
                </div>
              </>
            ) : scoresError ? (
              <div style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT }}>
                Couldn't load the schedule. Try Refresh.
              </div>
            ) : (
              <div>
                <div style={{ fontSize: 17, fontWeight: 900, color: C.cream }}>{note}</div>
                <div style={{ fontSize: 12, color: C.dusty, fontFamily: BODY_FONT, marginTop: 2 }}>
                  {scores?.scheduleIncomplete
                    ? "Upcoming matches didn't load. Try Refresh."
                    : sport === "FIFA"
                      ? "The next matches will show up here when they're scheduled."
                      : "Games will show up here once the new schedule is out."}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Hot Takes preview — links to Water Cooler */}
      {meat?.hotTakes && (
        <div className="ai" style={{ marginBottom: 12 }}>
          <div className="card" style={{ border: `1px solid ${C.dusty}22` }}>
            <div
              style={{
                padding: "11px 15px 7px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <h2 className="pill" style={{ background: C.gold + "33", color: C.gold }}>
                HOT TAKES
              </h2>
              <button
                className="text-btn"
                onClick={onSeeTakes}
                style={{ fontSize: 11, color: C.dusty, padding: "4px 2px" }}
              >
                See full breakdown <span aria-hidden="true">→</span>
              </button>
            </div>
            <div style={{ padding: "6px 15px 14px" }}>
              {meat.hotTakes.slice(0, 2).map((item, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "7px 0",
                    borderBottom: i === 0 ? `1px solid ${C.dusty}18` : "none",
                  }}
                >
                  <span className="pill" style={{ background: C.bgDeep, color: C.dusty, flexShrink: 0 }}>
                    {item.label}
                  </span>
                  <span style={{ fontSize: 18, fontWeight: 900, color: ratingColor(item.rating), flexShrink: 0 }}>
                    {item.rating}
                  </span>
                  <span style={{ fontSize: 12, color: C.tan, fontFamily: BODY_FONT, lineHeight: 1.4 }}>
                    {item.take}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

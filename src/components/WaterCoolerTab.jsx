// Water Cooler: the full set of graded hot takes plus talking points, from the AI recap.
import { C, BODY_FONT, ratingColor } from "../theme";
import { Shimmer, ShareButton } from "./common";
import { takeShare, pointsShare, isShareable } from "../share";

export default function WaterCoolerTab({ team, meat, meatLoading, onToast }) {
  const muted = { fontSize: 13, color: C.dusty, fontFamily: BODY_FONT };
  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 900, marginBottom: 4, letterSpacing: -0.5, color: C.cream }}>
        Water Cooler
      </h1>
      <p style={{ ...muted, marginBottom: 18 }}>
        Everything worth knowing today. <span aria-hidden="true">☕</span>
      </p>

      {/* Hot Takes — full set */}
      <h2
        style={{
          fontSize: 11,
          fontWeight: 800,
          color: C.dusty,
          letterSpacing: 1,
          marginBottom: 10,
          fontFamily: BODY_FONT,
        }}
      >
        HOT TAKES
      </h2>
      {meatLoading ? (
        <Shimmer lines={5} label="Loading hot takes…" />
      ) : meat?.hotTakes ? (
        meat.hotTakes.map((item, i) => (
          <div
            key={i}
            className="ai card"
            style={{
              marginBottom: 10,
              padding: 16,
              border: `1px solid ${C.dusty}22`,
              borderLeft: `4px solid ${ratingColor(item.rating)}`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 7 }}>
              <span className="pill" style={{ background: C.bgDeep, color: C.dusty }}>
                {item.label}
              </span>
              <span style={{ fontSize: 24, fontWeight: 900, color: ratingColor(item.rating), letterSpacing: -1 }}>
                {item.rating}
              </span>
            </div>
            <p style={{ fontSize: 13, fontFamily: BODY_FONT, lineHeight: 1.55, color: C.cream }}>{item.take}</p>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 2, marginBottom: -8 }}>
              <ShareButton what={`hot take: ${item.label}`} onDone={onToast} getItem={() => takeShare(team, item)} />
            </div>
          </div>
        ))
      ) : (
        <div className="card" style={{ padding: 16, border: `1px solid ${C.dusty}22`, marginBottom: 10 }}>
          <p style={muted}>Hot takes load after a recent game. Check back soon.</p>
        </div>
      )}

      {/* Divider */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "18px 0 14px" }}>
        <div style={{ flex: 1, height: 1, background: C.dusty + "22" }} />
        <h2 style={{ fontSize: 11, color: C.dusty, fontFamily: BODY_FONT, fontWeight: 700, letterSpacing: 1 }}>
          TALKING POINTS
        </h2>
        <div style={{ flex: 1, height: 1, background: C.dusty + "22" }} />
      </div>

      {/* Water Cooler bullets from Gemini */}
      {meatLoading ? (
        <Shimmer lines={3} label="Loading talking points…" />
      ) : meat?.waterCooler ? (
        <div className="card" style={{ padding: 16, border: `1px solid ${C.dusty}22`, marginBottom: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <span aria-hidden="true" style={{ fontSize: 18 }}>
              🎓
            </span>
            <span style={{ fontSize: 11, fontWeight: 700, color: C.gold, letterSpacing: 1, fontFamily: BODY_FONT }}>
              THE PROFESSOR'S BRIEF
            </span>
          </div>
          {meat.waterCooler
            .split("\n")
            .filter(l => l.trim())
            .map((line, i) => (
              <p
                key={i}
                style={{ fontSize: 13, lineHeight: 1.6, color: C.cream, fontFamily: BODY_FONT, marginBottom: 8 }}
              >
                {line.replace(/^\s*[-*•]\s*/, "• ")}
              </p>
            ))}
          {isShareable(meat.waterCooler) && (
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: -8 }}>
              <ShareButton what="talking points" onDone={onToast} getItem={() => pointsShare(team, meat.waterCooler)} />
            </div>
          )}
        </div>
      ) : (
        <div className="card" style={{ padding: 16, border: `1px solid ${C.dusty}22` }}>
          <p style={muted}>Water cooler content loads with game data.</p>
        </div>
      )}

      <div
        className="card"
        style={{
          padding: 13,
          marginTop: 4,
          border: `1px solid ${C.dusty}22`,
          display: "flex",
          gap: 10,
          alignItems: "center",
        }}
      >
        <span aria-hidden="true" style={{ fontSize: 18 }}>
          🔄
        </span>
        <div style={{ fontSize: 12, color: C.dusty, fontFamily: BODY_FONT }}>
          Recaps update after games. Check in daily to keep your streak alive.
        </div>
      </div>
    </div>
  );
}

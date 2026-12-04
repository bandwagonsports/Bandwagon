// Roster grouped by position (in depth-chart order), loaded when the tab is opened.
import { useEffect, useState } from "react";
import { C, BODY_FONT, readableOn } from "../theme";
import { sportLabel, isSoccer } from "../data";

const cache = new Map(); // "NFL:21" -> roster response, kept while the page is open

export default function RosterTab({ teamKey, team, sport, tc, ta }) {
  const [data, setData]       = useState(() => cache.get(teamKey) || null);
  const [loading, setLoading] = useState(!cache.has(teamKey));
  const [error, setError]     = useState(null);
  const [openPos, setOpenPos] = useState(null);

  useEffect(() => {
    if (cache.has(teamKey)) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/roster?teamId=${team.id}&sport=${sport}`);
        if (!res.ok) throw new Error("bad status");
        const json = await res.json();
        cache.set(teamKey, json);
        if (!cancelled) setData(json);
      } catch {
        if (!cancelled) setError("Could not load roster. Try again.");
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [teamKey, team.id, sport]);

  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 900, marginBottom: 4, letterSpacing: -0.5, color: C.cream }}>{team.name} Roster</h1>
      <p style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT, marginBottom: 18 }}>{isSoccer(sport) ? "Squad by position" : `${sportLabel(sport)} depth chart`} — tap a position to expand.</p>

      {loading && (
        <div style={{ padding: "40px 20px", textAlign: "center" }}>
          <div className="pulse" style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT }}>Loading roster...</div>
        </div>
      )}

      {error && (
        <div className="card" style={{ padding: 16, border: `1px solid ${C.red}44`, textAlign: "center" }}>
          <div role="alert" style={{ fontSize: 13, color: C.redText, fontFamily: BODY_FONT }}>{error}</div>
        </div>
      )}

      {data?.roster && data.roster.map((group, gi) => (
        <div key={gi} style={{ marginBottom: 8 }}>
          <button onClick={() => setOpenPos(openPos === gi ? null : gi)} aria-expanded={openPos === gi}
            style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", background: openPos === gi ? "#0d1e2a" : C.bgCard, border: `1px solid ${openPos === gi ? C.blue + "55" : C.dusty + "22"}`, borderRadius: 10, padding: "7px 12px", cursor: "pointer", marginBottom: openPos === gi ? 5 : 0 }}>
            <span style={{ fontSize: 14, fontWeight: 800, color: openPos === gi ? C.blueText : C.cream }}>{group.pos} <span className="sr-only">({group.players.length} players)</span></span>
            <span aria-hidden="true" style={{ fontSize: 11, color: C.dusty }}>{openPos === gi ? "▲" : "▼"}</span>
          </button>
          {openPos === gi && group.players.map((p, pi) => (
            <div key={p.id || pi} className="ai card" style={{ padding: "11px 14px", marginBottom: 6, border: `1px solid ${C.dusty}22`, animationDelay: `${pi * 0.04}s` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 9, background: tc, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 900, color: readableOn(tc, ta), flexShrink: 0 }}>
                  {p.number ? `#${p.number}` : group.pos.substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: C.cream }}>{p.name || "Unknown"}</div>
                  <div style={{ fontSize: 11, color: C.dusty, fontFamily: BODY_FONT }}>
                    {p.position}{p.age ? ` · Age ${p.age}` : ""}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ))}

      {!loading && !error && (!data?.roster || data.roster.length === 0) && (
        <div className="card" style={{ padding: 20, textAlign: "center", border: `1px solid ${C.dusty}22` }}>
          <div style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT }}>No roster data available for this team yet.</div>
        </div>
      )}
    </div>
  );
}

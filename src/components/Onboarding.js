// First-run screens: pick sports, then pick teams for each sport. Also used later from Settings to edit picks.
import { C, BODY_FONT, HEAD_FONT, readableOn } from "../theme";
import { SPORTS, TEAMS } from "../data";

export function SportsScreen({ selSports, onToggle, onContinue }) {
  const n = selSports.length;
  return (
    <main style={{ padding: "60px 22px 40px", flex: 1, display: "flex", flexDirection: "column" }}>
      <span className="pill" style={{ background: C.gold, color: C.midnight, marginBottom: 14, display: "inline-block", alignSelf: "flex-start" }}>BANDWAGON</span>
      <h1 style={{ fontSize: 40, fontWeight: 900, letterSpacing: -1, lineHeight: 1, marginBottom: 10, color: C.cream }}>Pick your<br/>sports.</h1>
      <p style={{ fontSize: 14, color: C.dusty, fontFamily: BODY_FONT, marginBottom: 28 }}>We will keep you in the loop — no stats required.</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, flex: 1 }}>
        {SPORTS.map(s => {
          const on = selSports.includes(s.id);
          return (
            <button key={s.id} type="button" className="chip" onClick={() => onToggle(s.id)} aria-pressed={on}
              style={{ borderColor: on ? C.gold : C.dusty + "44", background: on ? "#2a2100" : C.bgCard, boxShadow: on ? "0 0 14px #F5C84244" : "none", color: on ? C.gold : C.dusty }}>
              <span className="blk" aria-hidden="true" style={{ fontSize: 26, marginBottom: 4 }}>{s.emoji}</span>
              <span className="blk" style={{ fontSize: 14, fontWeight: 700 }}>{s.label}</span>
              {on && <span className="blk" aria-hidden="true" style={{ fontSize: 11, marginTop: 3, fontFamily: BODY_FONT }}>Selected</span>}
            </button>
          );
        })}
      </div>
      <button onClick={() => n > 0 && onContinue()} disabled={n === 0}
        style={{ marginTop: 24, width: "100%", padding: 15, borderRadius: 14, border: "none", fontFamily: HEAD_FONT, fontSize: 18, fontWeight: 800, cursor: n > 0 ? "pointer" : "default", background: n > 0 ? C.gold : C.bgCard, color: n > 0 ? C.midnight : C.dusty }}>
        {n > 0 ? `Continue — ${n} sport${n > 1 ? "s" : ""}` : "Select at least one"}
      </button>
    </main>
  );
}

export function TeamsScreen({ selSports, selTeams, step, setStep, onToggle, onBack, onDone }) {
  const sid = selSports[step];
  const sp = SPORTS.find(x => x.id === sid);
  const last = step >= selSports.length - 1;
  if (!sp) return null;
  return (
    <main style={{ padding: "60px 22px 40px", flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 22 }}>
        <button onClick={onBack} style={{ background: C.bgCard, border: `1px solid ${C.dusty}44`, color: C.cream, borderRadius: 10, padding: "7px 13px", cursor: "pointer", fontFamily: BODY_FONT, fontSize: 13 }}>Back</button>
        <span className="pill" style={{ background: C.bgCard, color: C.dusty, border: `1px solid ${C.dusty}33` }}><span className="sr-only">Sport </span>{step + 1} <span aria-hidden="true">/</span><span className="sr-only">of</span> {selSports.length}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        <h1 style={{ fontSize: 36, fontWeight: 900, letterSpacing: -1, marginBottom: 4, color: C.cream }}><span aria-hidden="true">{sp.emoji} </span>{sp.label}</h1>
        <p style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT, marginBottom: 20 }}>Choose your team(s)</p>
        <div style={{ overflowY: "auto", maxHeight: "58vh" }}>
          {(TEAMS[sid] || []).map(tm => {
            const on = (selTeams[sid] || []).includes(tm.id);
            return (
              <button key={tm.id} type="button" className="trow" onClick={() => onToggle(sid, tm.id)} aria-pressed={on}
                style={{ borderColor: on ? C.gold : C.dusty + "33", background: on ? "#2a2100" : C.bgCard, boxShadow: on ? "0 0 10px #F5C84233" : "none" }}>
                <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 9, background: tm.color, display: "flex", alignItems: "center", justifyContent: "center", marginRight: 12, fontSize: 11, fontWeight: 900, color: readableOn(tm.color, tm.accent), flexShrink: 0 }}>
                  {tm.name.substring(0, 3).toUpperCase()}
                </span>
                <span className="blk">
                  <span className="blk" style={{ fontSize: 17, fontWeight: 800, color: on ? C.gold : C.cream }}>{tm.name}</span>
                  <span className="blk" style={{ fontSize: 11, color: C.dusty, fontFamily: BODY_FONT }}>{tm.city}</span>
                </span>
                {on && <span aria-hidden="true" style={{ marginLeft: "auto", width: 22, height: 22, borderRadius: "50%", background: C.gold, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: C.midnight, fontWeight: 900 }}>✓</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
        {step > 0 && (
          <button onClick={() => setStep(step - 1)} style={{ flex: 1, padding: 13, borderRadius: 13, border: `2px solid ${C.dusty}44`, background: "transparent", color: C.cream, fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: HEAD_FONT }}>Prev</button>
        )}
        <button onClick={() => last ? onDone() : setStep(step + 1)}
          style={{ flex: 2, padding: 13, borderRadius: 13, border: "none", background: C.gold, color: C.midnight, fontSize: 17, fontWeight: 800, cursor: "pointer", fontFamily: HEAD_FONT }}>
          {last ? "Let's Go!" : "Next Sport"}
        </button>
      </div>
    </main>
  );
}

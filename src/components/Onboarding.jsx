// Setup screens: pick sports, then pick teams (full ESPN lists, with search).
// First run walks through every chosen sport. Adding later (`adding`) opens one sport at a time from the picker.
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { C, BODY_FONT, HEAD_FONT } from "../theme";
import { GROUPS, LEAGUE_LABELS } from "../data";
import { fetchJSONWithTimeout } from "../net";
import { TeamMark, Shimmer } from "./common";

// Keeps the setup screens clear of the notch and rounded edges (the bottom, below the footer, is in App.jsx).
// max() rather than adding the inset, so phones without a notch look the same.
const screenPadding = (top, bottom) => ({
  paddingTop: `max(${top}px, calc(env(safe-area-inset-top) + 16px))`,
  paddingRight: "max(22px, env(safe-area-inset-right))",
  paddingBottom: bottom,
  paddingLeft: "max(22px, env(safe-area-inset-left))",
});

/** When adding teams, each new screen takes the focus, which would otherwise be lost. First run is left alone. */
function useStepFocus(ref, on) {
  useEffect(() => {
    if (on) ref.current?.focus();
  }, [ref, on]);
}

/** "Done" in the top corner: back to the app with the teams picked so far. Hidden on first run (onDone not passed). */
function DoneButton({ onDone, large }) {
  if (!onDone) return null;
  return (
    <button
      onClick={onDone}
      style={{
        marginLeft: "auto",
        background: C.gold,
        border: "none",
        color: C.midnight,
        borderRadius: 10,
        padding: "7px 15px",
        minHeight: large ? 44 : undefined,
        cursor: "pointer",
        fontFamily: HEAD_FONT,
        fontSize: 14,
        fontWeight: 800,
      }}
    >
      Done
    </button>
  );
}

export function SportsScreen({ groups, onToggle, onContinue, onDone, adding, picks, onOpen }) {
  const n = groups.length;
  const startRef = useRef(null); // the heading, or the sport just come back from
  useStepFocus(startRef, !!adding);
  return (
    <main style={{ ...screenPadding(60, 40), flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
        <span className="pill" style={{ background: C.gold, color: C.midnight }}>
          BANDWAGON
        </span>
        <DoneButton onDone={onDone} large={!!adding} />
      </div>
      <h1
        ref={adding && !adding.sport ? startRef : undefined}
        tabIndex={adding ? -1 : undefined}
        style={{ fontSize: 40, fontWeight: 900, letterSpacing: -1, lineHeight: 1, marginBottom: 10, color: C.cream }}
      >
        {adding ? "Pick a" : "Pick your"}
        <br />
        {adding ? "sport." : "sports."}
      </h1>
      <p style={{ fontSize: 14, color: C.dusty, fontFamily: BODY_FONT, marginBottom: 28 }}>
        {adding ? "Choose a sport to see its teams." : "We will keep you in the loop — no stats required."}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, flex: 1, alignContent: "start" }}>
        {GROUPS.map(s => {
          // Adding: a sport is a way into its list (marked if you follow teams there), not a tick box
          const count = adding ? picks.filter(p => s.leagues.includes(p.sport)).length : 0;
          const on = adding ? count > 0 : groups.includes(s.id);
          return (
            <button
              key={s.id}
              ref={adding?.sport === s.id ? startRef : undefined}
              type="button"
              className="chip"
              onClick={() => (adding ? onOpen(s.id) : onToggle(s.id))}
              aria-pressed={adding ? undefined : on}
              style={{
                borderColor: on ? C.gold : C.dusty + "44",
                background: on ? "#2a2100" : C.bgCard,
                boxShadow: on ? "0 0 14px #F5C84244" : "none",
                color: on ? C.gold : C.dusty,
              }}
            >
              <span className="blk" aria-hidden="true" style={{ fontSize: 26, marginBottom: 4 }}>
                {s.emoji}
              </span>
              <span className="blk" style={{ fontSize: 14, fontWeight: 700 }}>
                {s.label}
              </span>
              {on && (
                <span
                  className="blk"
                  aria-hidden={adding ? undefined : "true"}
                  style={{ fontSize: 11, marginTop: 3, fontFamily: BODY_FONT }}
                >
                  {adding ? `${count} picked` : "Selected"}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!adding && (
        <button
          onClick={() => n > 0 && onContinue()}
          disabled={n === 0}
          style={{
            marginTop: 24,
            width: "100%",
            padding: 15,
            borderRadius: 14,
            border: "none",
            fontFamily: HEAD_FONT,
            fontSize: 18,
            fontWeight: 800,
            cursor: n > 0 ? "pointer" : "default",
            background: n > 0 ? C.gold : C.bgCard,
            color: n > 0 ? C.midnight : C.dusty,
          }}
        >
          {n > 0 ? `Continue — ${n} sport${n > 1 ? "s" : ""}` : "Select at least one"}
        </button>
      )}
    </main>
  );
}

// Team lists, kept while the page is open: "NFL" -> [teams], "SOCCER" -> [all club teams]
const listCache = new Map();

/** Lowercase, accents removed ("Atlético" matches "atletico"). */
const fold = s =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

function useTeamList(groupId) {
  const [state, setState] = useState(() => ({ teams: listCache.get(groupId) || null, error: false }));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // No sport to show (e.g. the last one was just unticked): ask for nothing, never "?sport=undefined"
    if (!groupId) {
      setState({ teams: null, error: false });
      return;
    }
    if (listCache.has(groupId)) {
      setState({ teams: listCache.get(groupId), error: false });
      return;
    }
    let cancelled = false;
    setState({ teams: null, error: false });
    fetchJSONWithTimeout(`/api/teams?sport=${encodeURIComponent(groupId)}`)
      .then(({ res, data: d }) => {
        if (!res.ok) throw new Error("bad status");
        if (cancelled) return;
        if (!d.failed?.length) listCache.set(groupId, d.teams); // don't keep a partial list
        setState({ teams: d.teams, error: false });
      })
      .catch(() => {
        if (!cancelled) setState({ teams: null, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [groupId, attempt]);
  return { ...state, retry: () => setAttempt(a => a + 1) };
}

export function TeamsScreen({
  groups,
  picks,
  step,
  setStep,
  onToggle,
  onBack,
  onDone,
  canFinishEarly,
  adding,
  onAnotherSport,
}) {
  const headingRef = useRef(null);
  useStepFocus(headingRef, !!adding);
  const group = GROUPS.find(g => g.id === groups[step]);
  const last = step >= groups.length - 1;
  const [query, setQuery] = useState("");
  const [league, setLeague] = useState(null); // soccer only: which league's clubs to list
  // The row just picked, so only its check mark pulses (not every picked row each time the list redraws)
  const [justPicked, setJustPicked] = useState(null);
  const { teams, error, retry } = useTeamList(group?.id);

  // New sport step: clear the search and go back to the first league
  const groupLeagues = group?.leagues;
  useEffect(() => {
    setQuery("");
    setLeague(groupLeagues?.[0] || null);
  }, [groupLeagues]);

  const multiLeague = (group?.leagues.length || 0) > 1;
  const picked = picks.filter(p => group?.leagues.includes(p.sport));
  const pickedKeys = new Set(picks.map(p => `${p.sport}:${p.id}`));

  const shown = useMemo(() => {
    if (!teams) return [];
    const q = fold(query.trim());
    if (q) return teams.filter(t => fold(`${t.full} ${t.name} ${t.city} ${t.abbr}`).includes(q)); // search covers every league
    return multiLeague ? teams.filter(t => t.sport === league) : teams;
  }, [teams, query, league, multiLeague]);

  if (!group) return null;
  return (
    <main style={{ ...screenPadding(48, 32), flex: 1, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
        <button
          onClick={onBack}
          style={{
            background: C.bgCard,
            border: `1px solid ${C.dusty}44`,
            color: C.cream,
            borderRadius: 10,
            padding: "7px 13px",
            minHeight: adding ? 44 : undefined,
            cursor: "pointer",
            fontFamily: BODY_FONT,
            fontSize: 13,
          }}
        >
          Back
        </button>
        {!adding && (
          <span className="pill" style={{ background: C.bgCard, color: C.dusty, border: `1px solid ${C.dusty}33` }}>
            <span className="sr-only">Sport </span>
            {step + 1} <span aria-hidden="true">/</span>
            <span className="sr-only">of</span> {groups.length}
          </span>
        )}
        {canFinishEarly && !last && <DoneButton onDone={onDone} />}
      </div>
      <h1
        ref={headingRef}
        tabIndex={adding ? -1 : undefined}
        style={{ fontSize: 34, fontWeight: 900, letterSpacing: -1, marginBottom: 4, color: C.cream }}
      >
        <span aria-hidden="true">{group.emoji} </span>
        {group.label}
      </h1>
      <p style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT, marginBottom: 14 }} aria-live="polite">
        {picked.length ? `${picked.length} picked` : "Choose your team(s)"}
      </p>

      {/* Picked teams in this sport (tap to remove) — handy when they're in different soccer leagues */}
      {picked.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {picked.map(p => (
            <button
              key={p.sport + p.id}
              onClick={() => onToggle(p)}
              aria-label={`Remove ${p.full}`}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 8px 5px 5px",
                borderRadius: 20,
                border: `1px solid ${C.gold}66`,
                background: "#2a2100",
                color: C.gold,
                cursor: "pointer",
                fontFamily: BODY_FONT,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              <TeamMark t={p} size={22} />
              {p.name}
              <X size={13} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      {/* Search */}
      <label style={{ position: "relative", display: "block", marginBottom: 10 }}>
        <span className="sr-only">Search {group.label} teams</span>
        <Search
          size={16}
          color={C.dusty}
          aria-hidden="true"
          style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }}
        />
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={multiLeague ? "Search all clubs" : "Search teams"}
          autoComplete="off"
          spellCheck="false"
          style={{
            width: "100%",
            padding: "11px 12px 11px 36px",
            borderRadius: 12,
            border: `1px solid ${C.dusty}44`,
            background: C.bgCard,
            color: C.cream,
            fontFamily: BODY_FONT,
            fontSize: 15,
          }}
        />
      </label>

      {/* Soccer: one league at a time (search looks through all of them) */}
      {multiLeague && !query.trim() && (
        <div
          role="group"
          aria-label="League"
          // Padding (cancelled by the negative margin) leaves room for the 5px focus ring
          style={{ display: "flex", gap: 6, overflowX: "auto", padding: "6px 6px 10px", margin: "-6px -6px 2px" }}
        >
          {group.leagues.map(l => (
            <button
              key={l}
              onClick={() => setLeague(l)}
              aria-pressed={league === l}
              style={{
                flexShrink: 0,
                padding: "6px 12px",
                borderRadius: 16,
                cursor: "pointer",
                fontFamily: BODY_FONT,
                fontSize: 12,
                fontWeight: 700,
                whiteSpace: "nowrap",
                border: `1px solid ${league === l ? C.gold : C.dusty + "44"}`,
                background: league === l ? C.gold : C.bgCard,
                color: league === l ? C.midnight : C.dusty,
              }}
            >
              {LEAGUE_LABELS[l]}
            </button>
          ))}
        </div>
      )}

      {/* Padding (cancelled by the negative margin) leaves room for the 5px focus ring on the rows */}
      <div style={{ overflowY: "auto", maxHeight: "52vh", flex: 1, padding: 6, margin: -6 }}>
        {error && (
          <div className="card" style={{ padding: 16, textAlign: "center", border: `1px solid ${C.red}44` }}>
            <p role="alert" style={{ fontSize: 13, color: C.redText, fontFamily: BODY_FONT, marginBottom: 10 }}>
              Couldn't load the teams. Check your connection.
            </p>
            <button className="btn" onClick={retry} style={{ background: C.gold, color: C.midnight }}>
              Try again
            </button>
          </div>
        )}
        {!error && !teams && (
          <div className="card" style={{ padding: "0 16px", border: `1px solid ${C.dusty}22` }}>
            <Shimmer lines={6} label="Loading teams…" />
          </div>
        )}
        {teams && !shown.length && (
          <p style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT, padding: 20, textAlign: "center" }}>
            No teams match “{query.trim()}”.
          </p>
        )}
        {shown.map(tm => {
          const on = pickedKeys.has(`${tm.sport}:${tm.id}`);
          return (
            <button
              key={tm.sport + tm.id}
              type="button"
              className="trow"
              onClick={() => {
                setJustPicked(on ? null : tm.sport + tm.id);
                onToggle(tm);
              }}
              aria-pressed={on}
              style={{
                borderColor: on ? C.gold : C.dusty + "33",
                background: on ? "#2a2100" : C.bgCard,
                boxShadow: on ? "0 0 10px #F5C84233" : "none",
              }}
            >
              <TeamMark t={tm} size={34} square style={{ marginRight: 12 }} />
              <span className="blk" style={{ minWidth: 0 }}>
                <span className="blk" style={{ fontSize: 17, fontWeight: 800, color: on ? C.gold : C.cream }}>
                  {tm.full}
                </span>
                {tm.city && tm.city !== tm.full && (
                  <span className="blk" style={{ fontSize: 11, color: C.dusty, fontFamily: BODY_FONT }}>
                    {tm.city}
                  </span>
                )}
              </span>
              {on && (
                <span
                  aria-hidden="true"
                  className={justPicked === tm.sport + tm.id ? "pop" : undefined}
                  onAnimationEnd={() => setJustPicked(null)}
                  style={{
                    marginLeft: "auto",
                    width: 22,
                    height: 22,
                    flexShrink: 0,
                    borderRadius: "50%",
                    background: C.gold,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 12,
                    color: C.midnight,
                    fontWeight: 900,
                  }}
                >
                  ✓
                </span>
              )}
            </button>
          );
        })}
      </div>

      {onAnotherSport && (
        <button
          onClick={onAnotherSport}
          style={{
            marginTop: 16,
            padding: 13,
            borderRadius: 13,
            border: `2px solid ${C.dusty}44`,
            background: "transparent",
            color: C.cream,
            fontSize: 15,
            fontWeight: 700,
            cursor: "pointer",
            fontFamily: HEAD_FONT,
          }}
        >
          Add another sport
        </button>
      )}

      <div style={{ display: "flex", gap: 10, marginTop: onAnotherSport ? 10 : 16 }}>
        {step > 0 && (
          <button
            onClick={() => setStep(step - 1)}
            style={{
              flex: 1,
              padding: 13,
              borderRadius: 13,
              border: `2px solid ${C.dusty}44`,
              background: "transparent",
              color: C.cream,
              fontSize: 15,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: HEAD_FONT,
            }}
          >
            Prev
          </button>
        )}
        <button
          onClick={() => (last ? onDone() : setStep(step + 1))}
          style={{
            flex: 2,
            padding: 13,
            borderRadius: 13,
            border: "none",
            background: C.gold,
            color: C.midnight,
            fontSize: 17,
            fontWeight: 800,
            cursor: "pointer",
            fontFamily: HEAD_FONT,
          }}
        >
          {adding ? "Done" : last ? "Let's Go!" : "Next Sport"}
        </button>
      </div>
    </main>
  );
}

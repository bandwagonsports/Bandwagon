// Roster grouped by position (in depth-chart order), loaded when the tab is opened.
// Search filters across every position; tapping a player opens a card with ESPN's details.
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { C, BODY_FONT, HEAD_FONT, badgeLetters } from "../theme";
import { sportLabel, isSoccer } from "../data";
import { fetchJSONWithTimeout } from "../net";
import { useDialog, Shimmer } from "./common";

const cache = new Map(); // "NFL:21" -> full roster response, kept while the page is open

const fold = s =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export default function RosterTab({ teamKey, team, sport, tc, ta }) {
  const [data, setData] = useState(() => cache.get(teamKey) || null);
  const [loading, setLoading] = useState(!cache.has(teamKey));
  const [error, setError] = useState(null);
  const [openPos, setOpenPos] = useState(null);
  const [query, setQuery] = useState("");
  const [player, setPlayer] = useState(null); // { p, group } shown in the detail card
  const [attempt, setAttempt] = useState(0); // "Try again" bumps this to load again
  const openerRef = useRef(null);

  useEffect(() => {
    if (cache.has(teamKey)) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const { res, data: json } = await fetchJSONWithTimeout(`/api/roster?teamId=${team.id}&sport=${sport}`);
        if (!res.ok) throw new Error("bad status");
        // Keep only a full, fresh roster for the rest of the visit. An empty one (ESPN having a bad moment,
        // marked X-Bandwagon-Partial) or the offline saved copy is shown, but asked for again next time.
        const complete =
          Array.isArray(json?.roster) &&
          json.roster.length > 0 &&
          res.headers.get("X-Bandwagon-Partial") !== "1" &&
          res.headers.get("X-Bandwagon-Offline") !== "1";
        if (complete) cache.set(teamKey, json);
        if (!cancelled) setData(json);
      } catch {
        if (!cancelled) setError("Could not load roster.");
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [teamKey, team.id, sport, attempt]);

  const retry = () => setAttempt(a => a + 1);
  const retryButton = (
    <button
      className="btn"
      onClick={retry}
      style={{ marginTop: 10, background: C.gold, color: C.midnight, fontFamily: HEAD_FONT }}
    >
      Try again
    </button>
  );

  const groups = data?.roster || [];
  const q = fold(query.trim());
  // Searching: every matching player, still grouped by position and in depth order
  const matches = q
    ? groups
        .map(g => ({
          ...g,
          players: g.players.filter(p =>
            fold(`${p.name} ${p.number ?? ""} ${p.position} ${p.positionName ?? ""}`).includes(q),
          ),
        }))
        .filter(g => g.players.length)
    : null;
  const total = matches ? matches.reduce((n, g) => n + g.players.length, 0) : 0;

  function openPlayer(e, p, group) {
    openerRef.current = e.currentTarget;
    setPlayer({ p, group });
  }

  const row = (p, group, pi) => (
    <button
      key={p.id || pi}
      className="ai card"
      onClick={e => openPlayer(e, p, group)}
      aria-haspopup="dialog"
      style={{
        display: "flex",
        width: "100%",
        textAlign: "left",
        alignItems: "center",
        gap: 10,
        padding: "11px 14px",
        marginBottom: 6,
        border: `1px solid ${C.dusty}22`,
        cursor: "pointer",
        color: C.cream,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 32,
          height: 32,
          borderRadius: 9,
          background: tc,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 11,
          fontWeight: 900,
          color: badgeLetters(tc, ta),
          flexShrink: 0,
        }}
      >
        {p.number ? `#${p.number}` : group.substring(0, 2).toUpperCase()}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="blk" style={{ fontSize: 15, fontWeight: 800 }}>
          {p.name || "Unknown"}
        </span>
        <span className="blk" style={{ fontSize: 11, color: C.dusty, fontFamily: BODY_FONT }}>
          {p.position}
          {p.age ? ` · Age ${p.age}` : ""}
        </span>
      </span>
      {p.injury && (
        <span className="pill" style={{ background: C.red + "33", color: C.redText, flexShrink: 0 }}>
          {p.injury}
        </span>
      )}
    </button>
  );

  return (
    <div>
      <h1 style={{ fontSize: 26, fontWeight: 900, marginBottom: 4, letterSpacing: -0.5, color: C.cream }}>
        {team.name} Roster
      </h1>
      <p style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT, marginBottom: 14 }}>
        {isSoccer(sport) ? "Squad by position" : `${sportLabel(sport)} depth chart`} — tap a position to expand, or a
        player for details.
      </p>

      {groups.length > 0 && (
        <label style={{ position: "relative", display: "block", marginBottom: 14 }}>
          <span className="sr-only">Search players</span>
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
            placeholder="Search by name, number or position"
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
      )}

      {/* On a card: the bars are too close to the page color to see without one */}
      {loading && (
        <div className="card" style={{ padding: "0 16px", border: `1px solid ${C.dusty}22` }}>
          <Shimmer lines={6} label="Loading roster..." />
        </div>
      )}

      {error && (
        <div className="card" style={{ padding: 16, border: `1px solid ${C.red}44`, textAlign: "center" }}>
          <div role="alert" style={{ fontSize: 13, color: C.redText, fontFamily: BODY_FONT }}>
            {error}
          </div>
          {retryButton}
        </div>
      )}

      {/* Search results */}
      {matches && (
        <div>
          <p aria-live="polite" style={{ fontSize: 12, color: C.dusty, fontFamily: BODY_FONT, marginBottom: 10 }}>
            {total ? `${total} player${total === 1 ? "" : "s"} found` : `No players match “${query.trim()}”.`}
          </p>
          {matches.map(g => (
            <div key={g.pos} style={{ marginBottom: 10 }}>
              <h2
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  color: C.dusty,
                  letterSpacing: 1,
                  marginBottom: 6,
                  fontFamily: BODY_FONT,
                }}
              >
                {g.pos.toUpperCase()}
              </h2>
              {g.players.map((p, pi) => row(p, g.pos, pi))}
            </div>
          ))}
        </div>
      )}

      {/* Positions (collapsed) */}
      {!matches &&
        groups.map((group, gi) => (
          <div key={gi} style={{ marginBottom: 8 }}>
            <button
              onClick={() => setOpenPos(openPos === gi ? null : gi)}
              aria-expanded={openPos === gi}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: openPos === gi ? "#0d1e2a" : C.bgCard,
                border: `1px solid ${openPos === gi ? C.blue + "55" : C.dusty + "22"}`,
                borderRadius: 10,
                padding: "7px 12px",
                cursor: "pointer",
                marginBottom: openPos === gi ? 5 : 0,
              }}
            >
              <span style={{ fontSize: 14, fontWeight: 800, color: openPos === gi ? C.blueText : C.cream }}>
                {group.pos} <span className="sr-only">({group.players.length} players)</span>
              </span>
              <span aria-hidden="true" style={{ fontSize: 11, color: C.dusty }}>
                {group.players.length}{" "}
                <span className="xfade">
                  <span className={openPos === gi ? undefined : "on"}>▼</span>
                  <span className={openPos === gi ? "on" : undefined}>▲</span>
                </span>
              </span>
            </button>
            {openPos === gi && group.players.map((p, pi) => row(p, group.pos, pi))}
          </div>
        ))}

      {!loading && !error && groups.length === 0 && (
        <div className="card" style={{ padding: 20, textAlign: "center", border: `1px solid ${C.dusty}22` }}>
          <div style={{ fontSize: 13, color: C.dusty, fontFamily: BODY_FONT }}>
            No roster data available for this team yet.
          </div>
          {retryButton}
        </div>
      )}

      {player && (
        <PlayerSheet
          p={player.p}
          group={player.group}
          team={team}
          tc={tc}
          ta={ta}
          onClose={() => setPlayer(null)}
          returnFocusRef={openerRef}
        />
      )}
    </div>
  );
}

/** Player card: only facts ESPN's roster provides. */
function PlayerSheet({ p, group, team, tc, ta, onClose, returnFocusRef }) {
  const boxRef = useRef(null);
  const closeRef = useRef(null);
  useDialog({ onClose, initialFocusRef: closeRef, returnFocusRef, containerRef: boxRef, trap: true });

  const facts = [
    ["Position", p.positionName || p.position],
    ["Number", p.number ? `#${p.number}` : null],
    ["Age", p.age],
    ["Height", p.height],
    ["Weight", p.weight],
    ["Experience", p.experience],
    ["College", p.college],
    ["Born", p.born],
    ["Nationality", p.nationality],
    ["Bats", p.bats],
    ["Throws", p.throws],
    ["Shoots", p.shoots],
    ["Injury status", p.injury],
  ].filter(([, v]) => v != null && v !== "");

  return (
    <>
      <div className="backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby="player-title" className="sheet">
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
          <span
            aria-hidden="true"
            style={{
              width: 52,
              height: 52,
              borderRadius: 14,
              background: tc,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 16,
              fontWeight: 900,
              color: badgeLetters(tc, ta),
              flexShrink: 0,
            }}
          >
            {p.number ? `#${p.number}` : group.substring(0, 2).toUpperCase()}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id="player-title" style={{ fontSize: 22, fontWeight: 900, color: C.cream, lineHeight: 1.1 }}>
              {p.name}
            </h2>
            <p style={{ marginTop: 2 }}>
              {team.full || team.name} · {group}
            </p>
          </div>
          <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close player details">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "auto 1fr",
            columnGap: 16,
            rowGap: 8,
            fontFamily: BODY_FONT,
            fontSize: 14,
          }}
        >
          {facts.map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <dt style={{ color: C.dusty }}>{k}</dt>
              <dd style={{ color: k === "Injury status" ? C.redText : C.cream, fontWeight: 600 }}>{v}</dd>
            </div>
          ))}
        </dl>
        <p style={{ marginTop: 16, fontSize: 11 }}>Player info from ESPN.</p>
      </div>
    </>
  );
}

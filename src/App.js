import { useState, useEffect, useMemo, useCallback, useRef } from "react";

// ─── Worn All-Star Palette ────────────────────────────────────────────────
const C = {
  bg:      "#1D2329",
  bgCard:  "#232B33",
  bgDeep:  "#181E24",
  cream:   "#F4E8C1",
  tan:     "#D2B48C",
  red:     "#DD2F52",   // backgrounds, dots, borders (a hair darker so white text on it passes WCAG AA)
  blue:    "#6C8EAD",   // backgrounds, dots, borders
  redText: "#EC7B92",   // red/blue used as TEXT: lightened just enough for 4.5:1 contrast
  blueText:"#92ABC2",
  gold:    "#F5C842",
  midnight:"#1D2329",
  dusty:   "#C9D6DF",
};

const GRAIN = `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.03'/%3E%3C/svg%3E")`;

// ─── Teams & Leagues ──────────────────────────────────────────────────────
// id = ESPN team ID (must match api/_teams.js; verify at /api/check after deploying)

const SPORTS = [
  { id: "NFL",  label: "NFL",      emoji: "🏈" },
  { id: "NBA",  label: "NBA",      emoji: "🏀" },
  { id: "MLB",  label: "MLB",      emoji: "⚾"  },
  { id: "NHL",  label: "NHL",      emoji: "🏒" },
  { id: "FIFA", label: "World Cup",emoji: "🌍" },
];

const TEAMS = {
  NFL: [
    { id: "21", name: "Eagles",   city: "Philadelphia",  color: "#004C54", accent: "#A5ACAF" },
    { id: "6", name: "Cowboys",  city: "Dallas",        color: "#003594", accent: "#869397" },
    { id: "12", name: "Chiefs",   city: "Kansas City",   color: "#E31837", accent: "#FFB81C" },
    { id: "25", name: "49ers",    city: "San Francisco", color: "#AA0000", accent: "#B3995D" },
    { id: "9", name: "Packers",  city: "Green Bay",     color: "#203731", accent: "#FFB612" },
    { id: "2", name: "Bills",    city: "Buffalo",       color: "#00338D", accent: "#C60C30" },
    { id: "17", name: "Patriots", city: "New England",   color: "#002244", accent: "#C60C30" },
    { id: "19", name: "Giants",   city: "NY Giants",     color: "#0B2265", accent: "#A71930" },
  ],
  NBA: [
    { id: "13", name: "Lakers",   city: "Los Angeles",   color: "#552583", accent: "#FDB927" },
    { id: "2", name: "Celtics",  city: "Boston",        color: "#007A33", accent: "#BA9653" },
    { id: "9", name: "Warriors", city: "Golden State",  color: "#1D428A", accent: "#FFC72C" },
    { id: "20", name: "76ers",    city: "Philadelphia",  color: "#006BB6", accent: "#F58426" },
    { id: "14", name: "Heat",     city: "Miami",         color: "#98002E", accent: "#F9A01B" },
    { id: "4", name: "Bulls",    city: "Chicago",       color: "#CE1141", accent: "#cccccc" },
    { id: "7", name: "Nuggets",  city: "Denver",        color: "#0E2240", accent: "#FEC524" },
    { id: "15", name: "Bucks",    city: "Milwaukee",     color: "#00471B", accent: "#EEE1C6" },
  ],
  MLB: [
    { id: "10", name: "Yankees",  city: "New York",      color: "#003087", accent: "#E4002C" },
    { id: "2", name: "Red Sox",  city: "Boston",        color: "#BD3039", accent: "#aaaaaa" },
    { id: "19", name: "Dodgers",  city: "Los Angeles",   color: "#005A9C", accent: "#EF3E42" },
    { id: "18", name: "Astros",   city: "Houston",       color: "#002D62", accent: "#EB6E1F" },
    { id: "15", name: "Braves",   city: "Atlanta",       color: "#CE1141", accent: "#aaaaaa" },
    { id: "16", name: "Cubs",     city: "Chicago",       color: "#0E3386", accent: "#CC3433" },
    { id: "22", name: "Phillies", city: "Philadelphia",  color: "#E81828", accent: "#002D72" },
    { id: "26", name: "Giants",   city: "San Francisco", color: "#FD5A1E", accent: "#27251F" },
  ],
  NHL: [
    { id: "1", name: "Bruins",      city: "Boston",     color: "#7a5c00", accent: "#FFB81C" },
    { id: "13", name: "Rangers",     city: "New York",   color: "#0038A8", accent: "#CE1126" },
    { id: "16", name: "Penguins",    city: "Pittsburgh", color: "#333333", accent: "#FCB514" },
    { id: "21", name: "Maple Leafs", city: "Toronto",    color: "#003E7E", accent: "#aaccee" },
    { id: "17", name: "Avalanche",   city: "Colorado",   color: "#6F263D", accent: "#aaaacc" },
    { id: "5", name: "Red Wings",   city: "Detroit",    color: "#CE1126", accent: "#cccccc" },
  ],
  FIFA: [
    { id: "660",    name: "USA",       city: "Host Nation",   color: "#002868", accent: "#BF0A30" },
    { id: "205",    name: "Brazil",    city: "5x Champions",  color: "#009C3B", accent: "#FFDF00" },
    { id: "478",    name: "France",    city: "Defending",     color: "#002395", accent: "#ED2939" },
    { id: "202",    name: "Argentina", city: "2022 Champs",   color: "#74ACDF", accent: "#FFFFFF" },
    { id: "481",   name: "Germany",   city: "4x Champions",  color: "#000000", accent: "#DD0000" },
    { id: "164",  name: "Spain",     city: "La Roja",       color: "#AA151B", accent: "#F1BF00" },
    { id: "448",    name: "England",   city: "Three Lions",   color: "#012169", accent: "#FFFFFF" },
    { id: "203",   name: "Mexico",    city: "El Tri",        color: "#006847", accent: "#FFFFFF" },
  ],
};

const BADGES = [
  { id: "rookie",  emoji: "🧢", label: "Rookie",        desc: "First check-in",  days: 1   },
  { id: "hat",     emoji: "🎩", label: "Hat Trick",     desc: "3-day streak",    days: 3   },
  { id: "home",    emoji: "🏟", label: "Home Game",     desc: "7-day streak",    days: 7   },
  { id: "run",     emoji: "🔥", label: "On a Run",      desc: "14-day streak",   days: 14  },
  { id: "season",  emoji: "🎟", label: "Season Ticket", desc: "30-day streak",   days: 30  },
  { id: "film",    emoji: "📼", label: "Film Junkie",   desc: "50-day streak",   days: 50  },
  { id: "champ",   emoji: "🏆", label: "Champion",      desc: "180-day streak",  days: 180 },
  { id: "goat",    emoji: "🐐", label: "GOAT",          desc: "365-day streak",  days: 365 },
];

function ratingColor(r) {
  if (!r) return C.dusty;
  if (r[0] === "A") return "#4ade80";
  if (r[0] === "B") return C.blueText;
  if (r[0] === "C") return C.gold;
  return C.redText;
}

// ─── Contrast helpers (WCAG AA = 4.5:1 for normal text) ───────────────────
function hexRgb(h) {
  h = h.replace("#", "");
  if (h.length === 3) h = h.split("").map(c => c + c).join("");
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}
function luminance(h) {
  const [r, g, b] = hexRgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function mixHex(a, b, t) {
  const A = hexRgb(a), B = hexRgb(b);
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
// Team accent text on the team color: keeps the accent when it's readable, otherwise nudges it
// lighter or darker (whichever needs the smaller change) until it reaches 4.5:1.
const readableCache = {};
function readableOn(bg, fg) {
  const k = bg + fg;
  if (readableCache[k]) return readableCache[k];
  let best = fg;
  if (contrast(fg, bg) < 4.5) {
    best = null;
    for (let t = 0.05; t <= 1.0001 && !best; t += 0.05) {
      for (const target of ["#ffffff", "#000000"]) {
        const c = mixHex(fg, target, t);
        if (contrast(c, bg) >= 4.5) { best = c; break; }
      }
    }
    best = best || (contrast("#ffffff", bg) > contrast("#000000", bg) ? "#ffffff" : "#000000");
  }
  return (readableCache[k] = best);
}

function formatDate(dateStr) {
  if (!dateStr) return "TBD";
  try {
    return new Date(dateStr).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  } catch { return dateStr; }
}

// "W 27–20 vs DAL"
function scoreLine(g) {
  if (!g) return "";
  if (g.teamScore == null) return "Upcoming";
  return `${g.result ? g.result + " " : ""}${g.teamScore}–${g.oppScore} ${g.homeAway === "home" ? "vs" : "@"} ${g.oppAbbr}`;
}

// Local-time YYYY-MM-DD key (used for calendar matching and streak days)
function dayKey(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

// ─── Saved state (browser localStorage; falls back silently if unavailable) ──
const STORE_KEY = "bandwagon_v1";
function loadSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null") || {};
    const selSports = (raw.selSports || []).filter(s => TEAMS[s]);
    const selTeams = {};
    selSports.forEach(s => {
      selTeams[s] = ((raw.selTeams || {})[s] || []).filter(id => TEAMS[s].some(t => t.id === id));
    });
    let streak = Number(raw.streak) || 0;
    const last = raw.lastCheckIn || null;
    const yest = new Date(); yest.setDate(yest.getDate() - 1);
    const checkedIn = last === dayKey(new Date());
    if (last && !checkedIn && last !== dayKey(yest)) streak = 0; // missed a day
    const hasTeams = selSports.some(s => selTeams[s].length > 0);
    return { selSports, selTeams, streak, lastCheckIn: last, checkedIn, screen: hasTeams ? "app" : "sports" };
  } catch {
    return { selSports: [], selTeams: {}, streak: 0, lastCheckIn: null, checkedIn: false, screen: "sports" };
  }
}

function Shimmer({ lines = 3 }) {
  return (
    <div style={{ padding: "14px 0" }}>
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="pulse" style={{ height: 14, borderRadius: 6, background: C.bgDeep, marginBottom: 10, width: i === lines - 1 ? "60%" : "100%" }} />
      ))}
    </div>
  );
}

// ─── CSS ──────────────────────────────────────────────────────────────────
const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
::-webkit-scrollbar{display:none}
body{background:${C.bg}}
button{font:inherit;color:inherit}
button:focus{outline:none}
button:focus-visible,a:focus-visible{outline:3px solid ${C.gold};outline-offset:2px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.blk{display:block}
.card{background:${C.bgCard};border-radius:14px;overflow:hidden;position:relative}
.card::after{content:'';position:absolute;inset:0;background:${GRAIN};pointer-events:none;border-radius:14px}
.pill{display:inline-block;padding:3px 10px;border-radius:100px;font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;font-family:'Barlow',sans-serif}
.tab-btn{flex:1;padding:10px 2px 8px;text-align:center;font-size:11px;font-weight:700;letter-spacing:.3px;text-transform:uppercase;font-family:'Barlow',sans-serif;border:none;background:transparent;cursor:pointer}
.sw-btn{flex-shrink:0;padding:6px 13px;border-radius:20px;border:none;cursor:pointer;font-family:'Barlow Condensed',sans-serif;font-size:13px;font-weight:800;white-space:nowrap;transition:all .2s}
.chip{display:block;width:100%;padding:12px;border-radius:12px;cursor:pointer;text-align:center;border:2px solid ${C.dusty}33;background:${C.bgCard};transition:all .2s;position:relative;overflow:hidden;font-family:'Barlow Condensed',sans-serif}
.chip::after{content:'';position:absolute;inset:0;background:${GRAIN};pointer-events:none}
.trow{display:flex;width:100%;text-align:left;align-items:center;padding:13px 14px;border-radius:12px;cursor:pointer;border:2px solid ${C.dusty}33;background:${C.bgCard};margin-bottom:8px;transition:all .2s;position:relative;overflow:hidden;font-family:'Barlow Condensed',sans-serif}
.trow::after{content:'';position:absolute;inset:0;background:${GRAIN};pointer-events:none}
.cal-cell{width:100%;aspect-ratio:1;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:8px;cursor:pointer;padding:0}
.footer{padding:22px 20px 28px;border-top:1px solid ${C.dusty}22;text-align:center;font-family:'Barlow',sans-serif;font-size:11px;line-height:1.6;color:${C.dusty}}
.footer nav{display:flex;justify-content:center;gap:18px;margin-top:8px}
.footer a{color:${C.cream};text-decoration:underline;text-underline-offset:2px;font-size:12px}
.ai{animation:su .3s ease forwards;opacity:0}
@keyframes su{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
.bump{animation:bmp .5s ease}
@keyframes bmp{0%{transform:scale(1)}40%{transform:scale(1.3)}100%{transform:scale(1)}}
.pulse{animation:pl 1.5s ease-in-out infinite}
@keyframes pl{0%,100%{opacity:1}50%{opacity:0.4}}
`;

const TABS = ["Home", "Schedule", "Roster", "Water Cooler"];

// ─── Footer (shown on every screen) ───────────────────────────────────────
const CONTACT_EMAIL = "bandwagonsportsapp@gmail.com";

function Footer() {
  return (
    <footer className="footer">
      <p>Not affiliated with or endorsed by the NFL, NBA, MLB, NHL, FIFA, or ESPN.</p>
      <p>Recaps and hot takes are AI-generated and may contain errors.</p>
      <nav aria-label="Footer">
        <a href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
        <a href="#">Privacy</a>
        <a href="#">Terms</a>
      </nav>
    </footer>
  );
}

// ─── Component ────────────────────────────────────────────────────────────
export default function Bandwagon() {
  // ── Saved state (read once)
  const [saved] = useState(loadSaved);

  // ── Onboarding state
  const [screen,    setScreen]    = useState(saved.screen);
  const [selSports, setSelSports] = useState(saved.selSports);
  const [selTeams,  setSelTeams]  = useState(saved.selTeams);
  const [sportStep, setSportStep] = useState(0);

  // ── App state
  const [activeTab,  setActiveTab]  = useState("Home");
  const [activeKey,  setActiveKey]  = useState(null);
  const [streakOpen, setStreakOpen] = useState(false);
  const [bumping,    setBumping]    = useState(false);
  const [streak,     setStreak]     = useState(saved.streak);
  const [checkedIn,  setCheckedIn]  = useState(saved.checkedIn);
  const [lastCheckIn,setLastCheckIn]= useState(saved.lastCheckIn);
  const [openPos,    setOpenPos]    = useState(null);
  const [selDate,    setSelDate]    = useState(null);
  const [monthOffset,setMonthOffset]= useState(0);

  // ── API data state
  const [meat,         setMeat]         = useState(null);   // Gemini agent output
  const [meatLoading,  setMeatLoading]  = useState(false);
  const [scores,       setScores]       = useState(null);   // record, last/next game, full schedule
  const [scoresLoading,setScoresLoading]= useState(false);
  const [scoresError,  setScoresError]  = useState(false);
  const [roster,       setRoster]       = useState(null);   // on-demand roster
  const [rosterLoading,setRosterLoading]= useState(false);
  const [rosterError,  setRosterError]  = useState(null);

  // ── Persist picks + streak
  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ selSports, selTeams, streak, lastCheckIn }));
    } catch {}
  }, [selSports, selTeams, streak, lastCheckIn]);

  // ── Derived team info
  const allTeams = [];
  selSports.forEach(sp => {
    (selTeams[sp] || []).forEach(tid => {
      const t = (TEAMS[sp] || []).find(x => x.id === tid);
      if (t) allTeams.push({ sp, tid, t, key: `${sp}:${tid}` });
    });
  });

  const curKey = activeKey || (allTeams[0] ? allTeams[0].key : null);
  const cur    = allTeams.find(x => x.key === curKey) || allTeams[0] || null;
  const team   = cur?.t || null;
  const sport  = cur?.sp || selSports[0] || "NFL";
  const tc     = team?.color  || C.bgDeep;
  const ta     = team?.accent || C.gold;

  // ── Fetch recap content (Gemini) when team changes
  useEffect(() => {
    if (!team) return;
    let cancelled = false;
    async function loadMeat() {
      setMeatLoading(true);
      setMeat(null);
      try {
        const res = await fetch(`/api/get-meat?teamId=${team.id}&sport=${sport}`);
        if (!res.ok) throw new Error("bad status");
        const data = await res.json();
        if (!cancelled) setMeat(data);
      } catch {
        if (!cancelled) setMeat({ whatYouMissed: "Recap is warming up. Try again in a minute.", hotTakes: null, waterCooler: "Nothing at the cooler yet. Check back shortly." });
      }
      if (!cancelled) setMeatLoading(false);
    }
    loadMeat();
    return () => { cancelled = true; };
  }, [curKey]);

  // ── Fetch record + schedule when team changes
  useEffect(() => {
    if (!team) return;
    let cancelled = false;
    async function loadScores() {
      setScoresLoading(true);
      setScoresError(false);
      setScores(null);
      setMonthOffset(0);
      try {
        const res = await fetch(`/api/scores?teamId=${team.id}&sport=${sport}`);
        if (!res.ok) throw new Error("bad status");
        const data = await res.json();
        if (!cancelled) setScores(data);
      } catch {
        if (!cancelled) { setScores(null); setScoresError(true); }
      }
      if (!cancelled) setScoresLoading(false);
    }
    loadScores();
    return () => { cancelled = true; };
  }, [curKey]);

  // ── Fetch roster on-demand when Roster tab opened
  useEffect(() => {
    if (activeTab !== "Roster" || !team) return;
    if (roster?.key === curKey) return; // already loaded for this team
    let cancelled = false;
    async function loadRoster() {
      setRosterLoading(true);
      setRosterError(null);
      setRoster(null);
      try {
        const res = await fetch(`/api/roster?teamId=${team.id}&sport=${sport}`);
        if (!res.ok) throw new Error("bad status");
        const data = await res.json();
        if (!cancelled) setRoster({ ...data, key: curKey });
      } catch {
        if (!cancelled) { setRosterError("Could not load roster. Try again."); setRoster(null); }
      }
      if (!cancelled) setRosterLoading(false);
    }
    loadRoster();
    return () => { cancelled = true; };
  }, [activeTab, curKey]);

  // ── Calendar helpers (month can be paged with the arrows)
  const today     = new Date();
  const viewDate  = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const monthStr  = viewDate.toLocaleString("en-US", { month: "long" });
  const dim       = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 0).getDate();
  const fdow      = viewDate.getDay();
  const gamesByDay = useMemo(() => {
    const map = {};
    (scores?.games || []).forEach(g => { if (g.date && !g.canceled) map[dayKey(g.date)] = g; });
    return map;
  }, [scores]);
  const todayKey = dayKey(today);

  // ── Streak helpers
  const nextBadge = BADGES.find(b => streak < b.days) || null;
  const pct       = nextBadge ? Math.min((streak / nextBadge.days) * 100, 100) : 100;

  function tapStreak() {
    if (!checkedIn) {
      setCheckedIn(true);
      setStreak(s => s + 1);
      setLastCheckIn(dayKey(new Date()));
      setBumping(true);
      setTimeout(() => setBumping(false), 600);
    }
    setStreakOpen(o => !o);
  }

  // ── Streak drawer keyboard support: Escape closes it; focus moves into it when it opens
  //    and back to the streak button when it closes.
  const streakBtnRef   = useRef(null);
  const drawerCloseRef = useRef(null);
  const wasStreakOpen  = useRef(false);
  useEffect(() => {
    if (streakOpen) {
      drawerCloseRef.current?.focus();
      const onKey = e => { if (e.key === "Escape") setStreakOpen(false); };
      document.addEventListener("keydown", onKey);
      wasStreakOpen.current = true;
      return () => document.removeEventListener("keydown", onKey);
    }
    if (wasStreakOpen.current) {
      wasStreakOpen.current = false;
      streakBtnRef.current?.focus();
    }
  }, [streakOpen]);

  function switchTeam(key) {
    setActiveKey(key);
    setSelDate(null);
    setOpenPos(null);
    setStreakOpen(false);
    setRoster(null); // force roster reload for new team
  }

  function toggleSport(id) {
    setSelSports(p => p.includes(id) ? p.filter(s => s !== id) : [...p, id]);
  }

  function toggleTeam(sp, tid) {
    setSelTeams(p => {
      const cur = p[sp] || [];
      return { ...p, [sp]: cur.includes(tid) ? cur.filter(x => x !== tid) : [...cur, tid] };
    });
  }

  // ─── Render ─────────────────────────────────────────────────────────────
  return (
    <div style={{ fontFamily: "'Barlow Condensed', sans-serif", background: C.bg, minHeight: "100vh", color: C.cream, maxWidth: 430, margin: "0 auto", position: "relative", display: "flex", flexDirection: "column" }}>
      <style>{CSS}</style>

      {/* ── Streak Drawer — fixed at root, never clipped ── */}
      {streakOpen && screen === "app" && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 90 }} onClick={() => setStreakOpen(false)} aria-hidden="true" />
          <div role="dialog" aria-modal="false" aria-labelledby="streak-title" style={{ position: "fixed", top: 110, right: "calc(50% - 197px)", zIndex: 100, width: 290, maxHeight: "80vh", overflowY: "auto", background: C.bgCard, border: `1px solid ${C.dusty}33`, borderRadius: 16, padding: 18, boxShadow: "0 8px 40px #000c" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14, gap: 10 }}>
              <div style={{ flex: 1 }}>
                <h2 id="streak-title" style={{ fontSize: 17, fontWeight: 900, color: C.cream, marginBottom: 3 }}><span aria-hidden="true">🔥 </span>Winning Streak</h2>
                <div style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>
                  {checkedIn ? "Checked in today. See you tomorrow!" : "Tap below to check in."}
                </div>
              </div>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 34, fontWeight: 900, lineHeight: 1, color: checkedIn ? C.gold : C.cream, textShadow: checkedIn ? "0 0 14px #F5C84288" : "none" }}>{streak}</div>
                <div style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>days</div>
              </div>
              <button ref={drawerCloseRef} onClick={() => setStreakOpen(false)} aria-label="Close streak panel"
                style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 8, border: `1px solid ${C.dusty}44`, background: C.bgDeep, color: C.cream, fontSize: 15, lineHeight: 1, cursor: "pointer" }}>
                <span aria-hidden="true">✕</span>
              </button>
            </div>
            {nextBadge && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>Next: <span aria-hidden="true">{nextBadge.emoji} </span>{nextBadge.label}</span>
                  <span style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>{streak}/{nextBadge.days}d</span>
                </div>
                <div style={{ height: 5, borderRadius: 3, background: C.bgDeep, overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${pct}%`, borderRadius: 3, background: C.gold, transition: "width .6s ease" }} />
                </div>
              </div>
            )}
            <h3 style={{ fontSize: 11, fontWeight: 700, color: C.dusty, letterSpacing: .5, marginBottom: 10, fontFamily: "'Barlow',sans-serif" }}>YOUR BADGES</h3>
            <ul style={{ display: "flex", flexDirection: "column", gap: 8, listStyle: "none" }}>
              {BADGES.map(b => {
                const earned = streak >= b.days;
                return (
                  // Locked badges are dimmed via the emoji + border only, so their text stays readable
                  <li key={b.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 12px", borderRadius: 10, background: earned ? "#2a2100" : C.bgDeep, border: `1px solid ${earned ? C.gold + "55" : C.dusty + "18"}` }}>
                    <span aria-hidden="true" style={{ fontSize: 22, flexShrink: 0, opacity: earned ? 1 : 0.35, filter: earned ? "none" : "grayscale(1)" }}>{b.emoji}</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: earned ? C.gold : C.dusty }}>{b.label}</div>
                      <div style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif", marginTop: 1 }}>{b.desc}</div>
                    </div>
                    {earned
                      ? <span style={{ fontSize: 12, color: C.gold, fontWeight: 700 }}><span aria-hidden="true">✓</span><span className="sr-only">Earned</span></span>
                      : <span style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}><span aria-hidden="true">{b.days - streak}d</span><span className="sr-only">{b.days - streak} days to go</span></span>}
                  </li>
                );
              })}
            </ul>
            {!checkedIn && (
              <button onClick={tapStreak} style={{ marginTop: 14, width: "100%", padding: 11, borderRadius: 11, border: "none", background: C.gold, color: C.midnight, fontSize: 15, fontWeight: 800, cursor: "pointer", fontFamily: "'Barlow Condensed',sans-serif" }}>
                Check In Today
              </button>
            )}
          </div>
        </>
      )}

      {/* ── ONBOARDING: SPORTS ── */}
      {screen === "sports" && (
        <main style={{ padding: "60px 22px 40px", flex: 1, display: "flex", flexDirection: "column" }}>
          <span className="pill" style={{ background: C.gold, color: C.midnight, marginBottom: 14, display: "inline-block" }}>BANDWAGON</span>
          <h1 style={{ fontSize: 40, fontWeight: 900, letterSpacing: -1, lineHeight: 1, marginBottom: 10, color: C.cream }}>Pick your<br/>sports.</h1>
          <p style={{ fontSize: 14, color: C.dusty, fontFamily: "'Barlow',sans-serif", marginBottom: 28 }}>We will keep you in the loop — no stats required.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, flex: 1 }}>
            {SPORTS.map(s => {
              const on = selSports.includes(s.id);
              return (
                <button key={s.id} type="button" className="chip" onClick={() => toggleSport(s.id)} aria-pressed={on}
                  style={{ borderColor: on ? C.gold : C.dusty + "44", background: on ? "#2a2100" : C.bgCard, boxShadow: on ? "0 0 14px #F5C84244" : "none", color: on ? C.gold : C.dusty }}>
                  <span className="blk" aria-hidden="true" style={{ fontSize: 26, marginBottom: 4 }}>{s.emoji}</span>
                  <span className="blk" style={{ fontSize: 14, fontWeight: 700 }}>{s.label}</span>
                  {on && <span className="blk" aria-hidden="true" style={{ fontSize: 11, marginTop: 3, fontFamily: "'Barlow',sans-serif" }}>Selected</span>}
                </button>
              );
            })}
          </div>
          <button onClick={() => selSports.length > 0 && setScreen("teams")} disabled={selSports.length === 0}
            style={{ marginTop: 24, width: "100%", padding: 15, borderRadius: 14, border: "none", fontFamily: "'Barlow Condensed',sans-serif", fontSize: 18, fontWeight: 800, cursor: selSports.length > 0 ? "pointer" : "default", background: selSports.length > 0 ? C.gold : C.bgCard, color: selSports.length > 0 ? C.midnight : C.dusty }}>
            {selSports.length > 0 ? `Continue — ${selSports.length} sport${selSports.length > 1 ? "s" : ""}` : "Select at least one"}
          </button>
        </main>
      )}

      {/* ── ONBOARDING: TEAMS ── */}
      {screen === "teams" && (
        <main style={{ padding: "60px 22px 40px", flex: 1, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 22 }}>
            <button onClick={() => setScreen("sports")} style={{ background: C.bgCard, border: `1px solid ${C.dusty}44`, color: C.cream, borderRadius: 10, padding: "7px 13px", cursor: "pointer", fontFamily: "'Barlow',sans-serif", fontSize: 13 }}>Back</button>
            <span className="pill" style={{ background: C.bgCard, color: C.dusty, border: `1px solid ${C.dusty}33` }}><span className="sr-only">Sport </span>{sportStep + 1} <span aria-hidden="true">/</span><span className="sr-only">of</span> {selSports.length}</span>
          </div>
          {selSports.map((sid, idx) => {
            const sp = SPORTS.find(x => x.id === sid);
            return (
              <div key={sid} style={{ display: idx === sportStep ? "flex" : "none", flexDirection: "column", flex: 1 }}>
                <h1 style={{ fontSize: 36, fontWeight: 900, letterSpacing: -1, marginBottom: 4, color: C.cream }}><span aria-hidden="true">{sp.emoji} </span>{sp.label}</h1>
                <p style={{ fontSize: 13, color: C.dusty, fontFamily: "'Barlow',sans-serif", marginBottom: 20 }}>Choose your team(s)</p>
                <div style={{ overflowY: "auto", maxHeight: "58vh" }}>
                  {(TEAMS[sid] || []).map(tm => {
                    const on = (selTeams[sid] || []).includes(tm.id);
                    return (
                      <button key={tm.id} type="button" className="trow" onClick={() => toggleTeam(sid, tm.id)} aria-pressed={on}
                        style={{ borderColor: on ? C.gold : C.dusty + "33", background: on ? "#2a2100" : C.bgCard, boxShadow: on ? "0 0 10px #F5C84233" : "none" }}>
                        <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 9, background: tm.color, display: "flex", alignItems: "center", justifyContent: "center", marginRight: 12, fontSize: 11, fontWeight: 900, color: readableOn(tm.color, tm.accent), flexShrink: 0 }}>
                          {tm.name.substring(0, 3).toUpperCase()}
                        </span>
                        <span className="blk">
                          <span className="blk" style={{ fontSize: 17, fontWeight: 800, color: on ? C.gold : C.cream }}>{tm.name}</span>
                          <span className="blk" style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>{tm.city}</span>
                        </span>
                        {on && <span aria-hidden="true" style={{ marginLeft: "auto", width: 22, height: 22, borderRadius: "50%", background: C.gold, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: C.midnight, fontWeight: 900 }}>✓</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
            {sportStep > 0 && (
              <button onClick={() => setSportStep(i => i - 1)} style={{ flex: 1, padding: 13, borderRadius: 13, border: `2px solid ${C.dusty}44`, background: "transparent", color: C.cream, fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "'Barlow Condensed',sans-serif" }}>Prev</button>
            )}
            <button onClick={() => sportStep < selSports.length - 1 ? setSportStep(i => i + 1) : setScreen("app")}
              style={{ flex: 2, padding: 13, borderRadius: 13, border: "none", background: C.gold, color: C.midnight, fontSize: 17, fontWeight: 800, cursor: "pointer", fontFamily: "'Barlow Condensed',sans-serif" }}>
              {sportStep < selSports.length - 1 ? "Next Sport" : "Let's Go!"}
            </button>
          </div>
        </main>
      )}

      {/* ── MAIN APP ── */}
      {screen === "app" && (
        <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>

          {/* Header */}
          <div style={{ padding: "52px 18px 14px", background: `linear-gradient(160deg, ${tc}cc 0%, ${C.bg} 65%)`, borderBottom: `1px solid ${C.dusty}22`, position: "relative" }}>
            <div style={{ position: "absolute", inset: 0, background: GRAIN, pointerEvents: "none" }} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, position: "relative" }}>
              <span className="pill" style={{ background: C.red, color: "#fff", fontSize: 12, padding: "4px 12px" }}>BANDWAGON</span>
              <button ref={streakBtnRef} onClick={tapStreak} aria-haspopup="dialog" aria-expanded={streakOpen}
                aria-label={`Streak: ${streak} day${streak === 1 ? "" : "s"}${checkedIn ? ", checked in today" : ", tap to check in"}. Show badges`}
                style={{ display: "flex", alignItems: "center", gap: 6, background: checkedIn ? "#1c2200" : C.bgCard, border: `1px solid ${checkedIn ? C.gold + "77" : C.dusty + "44"}`, borderRadius: 20, padding: "6px 14px", cursor: "pointer", boxShadow: checkedIn ? "0 0 10px #F5C84244" : "none" }}>
                <span aria-hidden="true" className={bumping ? "bump" : ""} style={{ fontSize: 15 }}>🔥</span>
                <span aria-hidden="true" style={{ fontSize: 18, fontWeight: 900, color: checkedIn ? C.gold : C.cream }}>{streak}</span>
                <span aria-hidden="true" style={{ fontSize: 11, color: checkedIn ? C.gold : C.dusty, fontFamily: "'Barlow',sans-serif", fontWeight: 600 }}>{checkedIn ? "done" : "streak"}</span>
              </button>
            </div>
            {allTeams.length > 0 && (
              <div role="group" aria-label="Your teams" style={{ display: "flex", gap: 8, overflowX: "auto", padding: "3px 3px 2px", position: "relative" }}>
                {allTeams.map(entry => {
                  const active = entry.key === curKey;
                  return (
                    <button key={entry.key} className="sw-btn" onClick={() => switchTeam(entry.key)} aria-pressed={active}
                      style={{ background: active ? entry.t.color : C.bgDeep, color: active ? readableOn(entry.t.color, entry.t.accent) : C.dusty, boxShadow: active ? `0 0 12px ${entry.t.color}88` : "none", border: `1px solid ${active ? entry.t.accent + "44" : C.dusty + "22"}` }}>
                      {entry.sp} · {entry.t.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Nav tabs */}
          <nav aria-label="Sections" style={{ display: "flex", background: C.bgDeep, borderBottom: `1px solid ${C.dusty}22`, position: "sticky", top: 0, zIndex: 20 }}>
            {TABS.map(tab => (
              <button key={tab} className="tab-btn" style={{ color: activeTab === tab ? C.gold : C.dusty }}
                aria-current={activeTab === tab ? "page" : undefined}
                onClick={() => { setActiveTab(tab); setStreakOpen(false); }}>
                {tab}
                {activeTab === tab && <span className="blk" aria-hidden="true" style={{ height: 2, background: C.gold, borderRadius: 2, marginTop: 4 }} />}
              </button>
            ))}
          </nav>

          {/* Content */}
          <main style={{ flex: 1, overflowY: "auto", padding: "16px 16px 32px" }}>

            {/* ── HOME ── */}
            {activeTab === "Home" && (
              <div>
                {!team ? (
                  <div style={{ textAlign: "center", padding: "60px 20px", color: C.dusty }}>
                    <div aria-hidden="true" style={{ fontSize: 38, marginBottom: 12 }}>🏆</div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: C.cream, marginBottom: 8 }}>No team selected</div>
                    <button onClick={() => setScreen("sports")} style={{ padding: "11px 22px", background: C.gold, border: "none", borderRadius: 12, color: C.midnight, fontWeight: 800, cursor: "pointer", fontFamily: "'Barlow Condensed',sans-serif", fontSize: 15 }}>Pick Teams</button>
                  </div>
                ) : (
                  <>
                    {/* What You Missed */}
                    <div className="ai" style={{ marginBottom: 12 }}>
                      <div className="card" style={{ border: `1px solid ${tc}55` }}>
                        <div style={{ padding: "11px 15px 8px", background: `linear-gradient(90deg, ${tc}66, transparent)`, display: "flex", alignItems: "center", gap: 8 }}>
                          <h2 className="pill" style={{ background: C.red + "33", color: C.redText }}>WHAT YOU MISSED</h2>
                          {scores?.lastGame && (
                            <span style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>{scoreLine(scores.lastGame)}</span>
                          )}
                        </div>
                        <div style={{ padding: "10px 15px 15px" }}>
                          {meatLoading ? <Shimmer lines={3} /> : (
                            <p style={{ fontSize: 13, lineHeight: 1.65, color: C.cream, fontFamily: "'Barlow',sans-serif" }}>
                              {meat?.whatYouMissed || "Loading game summary..."}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Up Next */}
                    <div className="ai" style={{ marginBottom: 12, animationDelay: ".07s" }}>
                      <div className="card" style={{ border: `1px solid ${C.dusty}22` }}>
                        <div style={{ padding: "11px 15px 7px" }}>
                          <h2 className="pill" style={{ background: C.blue + "33", color: C.blueText }}>UP NEXT</h2>
                        </div>
                        <div style={{ padding: "8px 15px 15px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          {scoresLoading ? <Shimmer lines={2} /> : scores?.nextGame ? (
                            <>
                              <div>
                                <div style={{ fontSize: 20, fontWeight: 900, color: C.cream }}>
                                  {scores.nextGame.homeAway === "home" ? "vs" : "@"} {scores.nextGame.opponent}
                                </div>
                                <div style={{ fontSize: 12, color: C.dusty, fontFamily: "'Barlow',sans-serif", marginTop: 2 }}>{formatDate(scores.nextGame.date)}</div>
                              </div>
                              <div aria-hidden="true" style={{ width: 46, height: 46, borderRadius: 11, background: C.bgDeep, border: `1px solid ${C.dusty}33`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800, color: C.dusty }}>
                                {scores.nextGame.oppAbbr}
                              </div>
                            </>
                          ) : (
                            <div style={{ fontSize: 13, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>
                              {scoresError ? "Couldn't load the schedule. Try again later." : "No upcoming game scheduled."}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Hot Takes preview — links to Water Cooler */}
                    {meat?.hotTakes && (
                      <div className="ai" style={{ marginBottom: 12, animationDelay: ".14s" }}>
                        <div className="card" style={{ border: `1px solid ${C.dusty}22` }}>
                          <div style={{ padding: "11px 15px 7px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <h2 className="pill" style={{ background: C.gold + "33", color: C.gold }}>HOT TAKES</h2>
                            <button onClick={() => setActiveTab("Water Cooler")} style={{ fontSize: 11, color: C.dusty, background: "none", border: "none", cursor: "pointer", fontFamily: "'Barlow',sans-serif", padding: "4px 2px" }}>See full breakdown <span aria-hidden="true">→</span></button>
                          </div>
                          <div style={{ padding: "6px 15px 14px" }}>
                            {meat.hotTakes.slice(0, 2).map((item, i) => (
                              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderBottom: i === 0 ? `1px solid ${C.dusty}18` : "none" }}>
                                <span className="pill" style={{ background: C.bgDeep, color: C.dusty, flexShrink: 0 }}>{item.label}</span>
                                <span style={{ fontSize: 18, fontWeight: 900, color: ratingColor(item.rating), flexShrink: 0 }}>{item.rating}</span>
                                <span style={{ fontSize: 12, color: C.tan, fontFamily: "'Barlow',sans-serif", lineHeight: 1.4 }}>{item.take}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ── SCHEDULE ── */}
            {activeTab === "Schedule" && team && (
              <div>
                {/* Record banner */}
                <div className="card ai" style={{ marginBottom: 14, padding: "14px 16px", border: `1px solid ${C.dusty}22`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div>
                    {/* Label says what the record covers ("THIS SEASON", "WORLD CUP RESULTS") */}
                    <div style={{ fontSize: 11, fontWeight: 700, color: C.dusty, fontFamily: "'Barlow',sans-serif", letterSpacing: .5, marginBottom: 4 }}>{(scores?.recordLabel || "This season").toUpperCase()}</div>
                    {scoresLoading ? <Shimmer lines={1} /> : (
                      <>
                        <div style={{ fontSize: scores?.record ? 32 : 20, fontWeight: 900, color: C.cream, letterSpacing: scores?.record ? -1 : 0 }}>
                          {scores?.record || (scoresError ? "—" : "No results yet")}
                        </div>
                        {scores?.lastGame && (
                          <div style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif", marginTop: 2 }}>Last: {scoreLine(scores.lastGame)}</div>
                        )}
                      </>
                    )}
                  </div>
                  <div aria-hidden="true" style={{ width: 52, height: 52, borderRadius: 13, background: tc, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 900, color: readableOn(tc, ta), boxShadow: `0 0 14px ${tc}66` }}>
                    {team.name.substring(0, 3).toUpperCase()}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                  <h2 aria-live="polite" style={{ fontSize: 22, fontWeight: 900, letterSpacing: -0.5, color: C.cream }}>{monthStr} {viewDate.getFullYear()}</h2>
                  <div style={{ display: "flex", gap: 8 }}>
                    {[["‹", -1, "Previous month"], ["›", 1, "Next month"]].map(([sym, step, label]) => (
                      <button key={sym} onClick={() => { setMonthOffset(o => o + step); setSelDate(null); }} aria-label={label}
                        style={{ width: 32, height: 32, borderRadius: 9, border: `1px solid ${C.dusty}33`, background: C.bgCard, color: C.cream, fontSize: 18, cursor: "pointer" }}><span aria-hidden="true">{sym}</span></button>
                    ))}
                  </div>
                </div>

                {/* Calendar — game dots pulled from scores API */}
                <div className="card" style={{ padding: 14, marginBottom: 14 }}>
                  <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 2, marginBottom: 8 }}>
                    {["Su","Mo","Tu","We","Th","Fr","Sa"].map(d => (
                      <div key={d} style={{ textAlign: "center", fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif", fontWeight: 600 }}>{d}</div>
                    ))}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 3 }}>
                    {Array.from({ length: fdow }).map((_, i) => <div key={"e" + i} />)}
                    {Array.from({ length: dim }).map((_, i) => {
                      const day = i + 1;
                      const key  = dayKey(new Date(viewDate.getFullYear(), viewDate.getMonth(), day));
                      const isT  = key === todayKey;
                      const game = gamesByDay[key];
                      const dotColor = !game ? null
                        : !game.completed ? C.blue
                        : game.result === "W" ? "#4ade80"
                        : game.result === "L" ? C.red
                        : C.gold;
                      const dayLabel = [
                        `${monthStr} ${day}`,
                        isT ? "today" : null,
                        !game ? "no game"
                          : !game.completed ? `upcoming game ${game.homeAway === "home" ? "vs" : "at"} ${game.opponent}`
                          : `${game.result === "W" ? "win" : game.result === "L" ? "loss" : "game"} ${game.homeAway === "home" ? "vs" : "at"} ${game.opponent}`,
                      ].filter(Boolean).join(", ");
                      return (
                        <button key={day} type="button" className="cal-cell" aria-label={dayLabel} aria-pressed={selDate === day}
                          style={{ background: isT ? tc + "55" : selDate === day ? C.bgDeep : "transparent", border: isT ? `1px solid ${C.gold}` : "1px solid transparent" }}
                          onClick={() => setSelDate(selDate === day ? null : day)}>
                          <span aria-hidden="true" style={{ fontSize: 12, fontWeight: isT ? 800 : 400, fontFamily: "'Barlow',sans-serif", color: isT ? C.gold : C.cream }}>{day}</span>
                          {dotColor && <span aria-hidden="true" className="blk" style={{ marginTop: 2, width: 6, height: 6, borderRadius: "50%", background: dotColor }} />}
                        </button>
                      );
                    })}
                  </div>
                  <div aria-hidden="true" style={{ display: "flex", gap: 14, marginTop: 12, justifyContent: "center" }}>
                    {[["#4ade80","Win"],[C.red,"Loss"],[C.blue,"Upcoming"]].map(([col, l]) => (
                      <div key={l} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                        <div style={{ width: 7, height: 7, borderRadius: "50%", background: col }} />
                        <span style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>{l}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Tapped date detail */}
                {selDate && (() => {
                  const g = gamesByDay[dayKey(new Date(viewDate.getFullYear(), viewDate.getMonth(), selDate))];
                  return (
                    <div className="card ai" aria-live="polite" style={{ padding: 15, border: `1px solid ${C.gold}44` }}>
                      <div style={{ fontSize: 12, color: C.dusty, fontFamily: "'Barlow',sans-serif", marginBottom: 6 }}>{monthStr} {selDate}</div>
                      {g ? (
                        <>
                          <div style={{ fontSize: 18, fontWeight: 900, color: C.cream, marginBottom: 4 }}>
                            {g.homeAway === "home" ? "vs" : "@"} {g.opponent}
                          </div>
                          <div style={{ fontSize: 12, color: C.tan, fontFamily: "'Barlow',sans-serif" }}>
                            {g.completed ? scoreLine(g) : formatDate(g.date)}
                          </div>
                        </>
                      ) : (
                        <div style={{ fontSize: 13, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>No game this day.</div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* ── ROSTER ── */}
            {activeTab === "Roster" && team && (
              <div>
                <h2 style={{ fontSize: 26, fontWeight: 900, marginBottom: 4, letterSpacing: -0.5, color: C.cream }}>{team.name} Roster</h2>
                <p style={{ fontSize: 13, color: C.dusty, fontFamily: "'Barlow',sans-serif", marginBottom: 18 }}>{sport} depth chart — tap a position to expand.</p>

                {rosterLoading && (
                  <div style={{ padding: "40px 20px", textAlign: "center" }}>
                    <div className="pulse" style={{ fontSize: 13, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>Loading roster...</div>
                  </div>
                )}

                {rosterError && (
                  <div className="card" style={{ padding: 16, border: `1px solid ${C.red}44`, textAlign: "center" }}>
                    <div role="alert" style={{ fontSize: 13, color: C.redText, fontFamily: "'Barlow',sans-serif" }}>{rosterError}</div>
                  </div>
                )}

                {roster?.roster && roster.roster.map((group, gi) => (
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
                            <div style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>
                              {p.position}{p.age ? ` · Age ${p.age}` : ""}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}

                {!rosterLoading && !rosterError && (!roster?.roster || roster.roster.length === 0) && (
                  <div className="card" style={{ padding: 20, textAlign: "center", border: `1px solid ${C.dusty}22` }}>
                    <div style={{ fontSize: 13, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>No roster data available for this team yet.</div>
                  </div>
                )}
              </div>
            )}

            {/* ── WATER COOLER ── */}
            {activeTab === "Water Cooler" && (
              <div>
                <h2 style={{ fontSize: 26, fontWeight: 900, marginBottom: 4, letterSpacing: -0.5, color: C.cream }}>Water Cooler</h2>
                <p style={{ fontSize: 13, color: C.dusty, fontFamily: "'Barlow',sans-serif", marginBottom: 18 }}>Everything worth knowing today. <span aria-hidden="true">☕</span></p>

                {/* Hot Takes — full set */}
                <h3 style={{ fontSize: 11, fontWeight: 800, color: C.dusty, letterSpacing: 1, marginBottom: 10, fontFamily: "'Barlow',sans-serif" }}>
                  HOT TAKES
                </h3>
                {meatLoading ? <Shimmer lines={5} /> : meat?.hotTakes ? (
                  meat.hotTakes.map((item, i) => (
                    <div key={i} className="ai card" style={{ marginBottom: 10, padding: 16, border: `1px solid ${C.dusty}22`, borderLeft: `4px solid ${ratingColor(item.rating)}`, animationDelay: `${i * 0.06}s` }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 7 }}>
                        <span className="pill" style={{ background: C.bgDeep, color: C.dusty }}>{item.label}</span>
                        <span style={{ fontSize: 24, fontWeight: 900, color: ratingColor(item.rating), letterSpacing: -1 }}>{item.rating}</span>
                      </div>
                      <p style={{ fontSize: 13, fontFamily: "'Barlow',sans-serif", lineHeight: 1.55, color: C.cream }}>{item.take}</p>
                    </div>
                  ))
                ) : (
                  <div className="card" style={{ padding: 16, border: `1px solid ${C.dusty}22`, marginBottom: 10 }}>
                    <p style={{ fontSize: 13, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>Hot takes load after a recent game. Check back soon.</p>
                  </div>
                )}

                {/* Divider */}
                <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "18px 0 14px" }}>
                  <div style={{ flex: 1, height: 1, background: C.dusty + "22" }} />
                  <h3 style={{ fontSize: 11, color: C.dusty, fontFamily: "'Barlow',sans-serif", fontWeight: 700, letterSpacing: 1 }}>TALKING POINTS</h3>
                  <div style={{ flex: 1, height: 1, background: C.dusty + "22" }} />
                </div>

                {/* Water Cooler bullets from Gemini */}
                {meatLoading ? <Shimmer lines={3} /> : meat?.waterCooler ? (
                  <div className="card" style={{ padding: 16, border: `1px solid ${C.dusty}22`, marginBottom: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                      <span aria-hidden="true" style={{ fontSize: 18 }}>🎓</span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: C.gold, letterSpacing: 1, fontFamily: "'Barlow',sans-serif" }}>THE PROFESSOR'S BRIEF</span>
                    </div>
                    {meat.waterCooler.split("\n").filter(l => l.trim()).map((line, i) => (
                      <p key={i} style={{ fontSize: 13, lineHeight: 1.6, color: C.cream, fontFamily: "'Barlow',sans-serif", marginBottom: 8 }}>{line.replace(/^\s*[-*•]\s*/, "• ")}</p>
                    ))}
                  </div>
                ) : (
                  <div className="card" style={{ padding: 16, border: `1px solid ${C.dusty}22` }}>
                    <p style={{ fontSize: 13, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>Water cooler content loads with game data.</p>
                  </div>
                )}

                <div className="card" style={{ padding: 13, marginTop: 4, border: `1px solid ${C.dusty}22`, display: "flex", gap: 10, alignItems: "center" }}>
                  <span aria-hidden="true" style={{ fontSize: 18 }}>🔄</span>
                  <div style={{ fontSize: 12, color: C.dusty, fontFamily: "'Barlow',sans-serif" }}>AI agents refresh every hour. Check in daily to keep your streak alive.</div>
                </div>
              </div>
            )}

          </main>
        </div>
      )}

      <Footer />
    </div>
  );
}

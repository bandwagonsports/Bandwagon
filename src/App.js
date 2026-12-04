// Bandwagon: app state, data loading, and which screen to show. The pieces live in src/components.
import { useState, useEffect, useRef, useCallback } from "react";
import { C, CSS, HEAD_FONT } from "./theme";
import { BADGES, TABS, GROUPS, groupOf } from "./data";
import { dayKey } from "./utils";
import { loadSaved, saveState, clearSaved, EMPTY } from "./storage";
import { Footer, Toast } from "./components/common";
import { Header, BottomNav, UpdatedBar } from "./components/Chrome";
import { SportsScreen, TeamsScreen } from "./components/Onboarding";
import StreakDrawer from "./components/StreakDrawer";
import SettingsSheet from "./components/SettingsSheet";
import MyTeams, { PickTeam } from "./components/MyTeams";
import TeamHome from "./components/TeamHome";
import ScheduleTab, { AllSchedule } from "./components/ScheduleTab";
import RosterTab from "./components/RosterTab";
import WaterCoolerTab from "./components/WaterCoolerTab";

const MEAT_FALLBACK = { whatYouMissed: "Recap is warming up. Try again in a minute.", hotTakes: null, waterCooler: "Nothing at the cooler yet. Check back shortly." };

async function getJSON(url, fresh) {
  const res = await fetch(url, fresh ? { cache: "no-cache" } : undefined);
  if (!res.ok) throw new Error("bad status");
  return res.json();
}

/** Current time, updated every minute (for "Updated 3 min ago" and Today/Tomorrow labels). */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export default function Bandwagon() {
  const [saved] = useState(loadSaved);
  const now = useNow();

  // ── Picks + onboarding
  const [screen,    setScreen]    = useState(saved.screen);
  const [groups,    setGroups]    = useState(saved.groups);  // chosen sports ("NFL", "SOCCER", ...)
  const [picks,     setPicks]     = useState(saved.picks);   // chosen teams, with names + colors
  const [sportStep, setSportStep] = useState(0);

  // ── App state
  const [activeTab,    setActiveTab]    = useState("Home");
  const [activeKey,    setActiveKey]    = useState(null);   // null = default view, "all" = My Teams, else "NFL:21"
  const [streakOpen,   setStreakOpen]   = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bumping,      setBumping]      = useState(false);
  const [streak,       setStreak]       = useState(saved.streak);
  const [checkedIn,    setCheckedIn]    = useState(saved.checkedIn);
  const [lastCheckIn,  setLastCheckIn]  = useState(saved.lastCheckIn);
  const [toast,        setToast]        = useState(null);

  // ── Loaded data, per team key: { data, error, loading, at }
  const [scoresMap, setScoresMap] = useState({});
  const [meatMap,   setMeatMap]   = useState({});

  const streakBtnRef   = useRef(null);
  const settingsBtnRef = useRef(null);

  // ── Persist picks + streak
  useEffect(() => {
    saveState({ groups, picks, streak, lastCheckIn });
  }, [groups, picks, streak, lastCheckIn]);

  // ── Hide the toast after a few seconds
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(id);
  }, [toast]);

  // ── Which teams, and which one is showing
  // Grouped by sport in the order of the sports screen (a stable sort keeps pick order within a sport)
  const groupRank = p => GROUPS.findIndex(g => g.id === groupOf(p.sport));
  const allTeams = [...picks]
    .sort((a, b) => groupRank(a) - groupRank(b))
    .map(p => ({ sp: p.sport, tid: p.id, t: p, key: `${p.sport}:${p.id}` }));
  const multi  = allTeams.length > 1;
  const valid  = activeKey === "all" ? multi : allTeams.some(x => x.key === activeKey);
  const curKey = valid ? activeKey : multi ? "all" : allTeams[0]?.key || null;
  const isAll  = curKey === "all";
  const cur    = isAll ? null : allTeams.find(x => x.key === curKey) || null;
  const team   = cur?.t || null;
  const sport  = cur?.sp || null;
  const tc     = team?.color  || C.blue;
  const ta     = team?.accent || C.gold;

  const sc = cur ? scoresMap[cur.key] : null;
  const scores        = sc?.data || null;
  const scoresLoading = !!cur && !scores && !sc?.error;
  const scoresError   = !!sc?.error && !scores;
  const mm = cur ? meatMap[cur.key] : null;
  const meat        = mm?.data || null;
  const meatLoading = !!cur && (!mm || mm.loading);

  // ── Loaders (keep old data on screen while refreshing)
  const loadScores = useCallback(async (x, fresh = false) => {
    setScoresMap(m => ({ ...m, [x.key]: { ...m[x.key], loading: true } }));
    try {
      const data = await getJSON(`/api/scores?teamId=${x.tid}&sport=${x.sp}`, fresh);
      setScoresMap(m => ({ ...m, [x.key]: { data, error: false, loading: false, at: Date.now() } }));
    } catch {
      setScoresMap(m => ({ ...m, [x.key]: { ...m[x.key], error: true, loading: false, at: m[x.key]?.at } }));
    }
  }, []);

  const loadMeat = useCallback(async (x, fresh = false) => {
    setMeatMap(m => ({ ...m, [x.key]: { ...m[x.key], loading: true } }));
    let data;
    try { data = await getJSON(`/api/get-meat?teamId=${x.tid}&sport=${x.sp}`, fresh); }
    catch { data = MEAT_FALLBACK; }
    setMeatMap(m => ({ ...m, [x.key]: { data, loading: false } }));
  }, []);

  // Scores for every team (the My Teams overview needs them all; they're small and cached for 5 min)
  const teamKeys = allTeams.map(x => x.key).join(",");
  useEffect(() => {
    if (screen !== "app") return;
    allTeams.forEach(x => { if (!scoresMap[x.key]) loadScores(x); });
  }, [teamKeys, screen]);

  // AI recap only for the team being viewed
  useEffect(() => {
    if (screen !== "app" || !cur || meatMap[cur.key]) return;
    loadMeat(cur);
  }, [curKey, screen]);

  const shown   = isAll ? allTeams : cur ? [cur] : [];
  const busy    = shown.some(x => scoresMap[x.key]?.loading) || (!!cur && !!mm?.loading && !!mm?.data);
  const updated = shown.length && shown.every(x => scoresMap[x.key]?.at) ? Math.min(...shown.map(x => scoresMap[x.key].at)) : null;
  function refresh() {
    shown.forEach(x => loadScores(x, true));
    if (cur) loadMeat(cur, true);
  }

  // ── Streak
  function checkIn() {
    if (checkedIn) return;
    const next = streak + 1;
    setCheckedIn(true);
    setStreak(next);
    setLastCheckIn(dayKey(new Date()));
    setBumping(true);
    setTimeout(() => setBumping(false), 600);
    const badge = BADGES.find(b => b.days === next);
    if (badge) setToast(<><span aria-hidden="true">{badge.emoji} </span>Badge unlocked: {badge.label}!</>);
  }
  function tapStreak() {
    checkIn();
    setSettingsOpen(false);
    setStreakOpen(o => !o);
  }

  function pickTeam(key) {
    setActiveKey(key);
    setStreakOpen(false);
  }
  function openTeamHome(key) {
    pickTeam(key);
    setActiveTab("Home");
    window.scrollTo(0, 0);
  }
  function changeTab(tab) {
    setActiveTab(tab);
    setStreakOpen(false);
    window.scrollTo(0, 0);
  }

  // ── Onboarding / settings actions
  function toggleSport(id) {
    setGroups(p => p.includes(id) ? p.filter(s => s !== id) : [...p, id]);
  }
  function toggleTeam(team) {
    setPicks(p => {
      const has = p.some(x => x.sport === team.sport && x.id === team.id);
      if (has) return p.filter(x => !(x.sport === team.sport && x.id === team.id));
      const { sport, id, name, full, city, abbr, color, accent } = team; // keep only what the app needs
      return [...p, { sport, id, name, full, city, abbr, color, accent }];
    });
  }
  function finishOnboarding() {
    // Teams from sports that were unticked on the first screen are dropped
    setPicks(p => p.filter(x => groups.includes(groupOf(x.sport))));
    setActiveKey(null);
    setActiveTab("Home");
    setScreen("app");
  }
  function editTeams() {
    setSettingsOpen(false);
    setSportStep(0);
    setScreen("sports");
  }
  function clearData() {
    clearSaved();
    setSettingsOpen(false);
    setGroups(EMPTY.groups);
    setPicks(EMPTY.picks);
    setStreak(0);
    setCheckedIn(false);
    setLastCheckIn(null);
    setActiveKey(null);
    setActiveTab("Home");
    setScoresMap({});
    setMeatMap({});
    setSportStep(0);
    setScreen("sports");
  }

  // ── Page content for the main app
  function content() {
    if (!allTeams.length) {
      return (
        <div style={{ textAlign: "center", padding: "60px 20px", color: C.dusty }}>
          <div aria-hidden="true" style={{ fontSize: 38, marginBottom: 12 }}>🏆</div>
          <h1 style={{ fontSize: 18, fontWeight: 800, color: C.cream, marginBottom: 12 }}>No teams picked yet</h1>
          <button className="btn" onClick={editTeams} style={{ background: C.gold, color: C.midnight, fontFamily: HEAD_FONT }}>Pick Teams</button>
        </div>
      );
    }
    const bar = <UpdatedBar at={updated} busy={busy} onRefresh={refresh} now={now} />;
    if (isAll) {
      if (activeTab === "Home")     return <>{bar}<MyTeams teams={allTeams} scoresMap={scoresMap} onOpen={openTeamHome} now={now} /></>;
      if (activeTab === "Schedule") return <>{bar}<AllSchedule teams={allTeams} scoresMap={scoresMap} now={now} /></>;
      return <PickTeam teams={allTeams} what={activeTab === "Roster" ? "roster" : "hot takes and talking points"} onPick={pickTeam} />;
    }
    if (activeTab === "Home") return (
      <>
        <h1 className="sr-only">{team.full || team.name}</h1>
        {bar}
        <TeamHome sport={sport} tc={tc} scores={scores} scoresLoading={scoresLoading} scoresError={scoresError}
          meat={meat} meatLoading={meatLoading} onSeeTakes={() => changeTab("Water Cooler")} now={now} />
      </>
    );
    if (activeTab === "Schedule") return (
      <>
        <h1 className="sr-only">{team.name} schedule</h1>
        {bar}
        <ScheduleTab key={curKey} team={team} tc={tc} ta={ta} scores={scores} scoresLoading={scoresLoading} scoresError={scoresError} now={now} />
      </>
    );
    if (activeTab === "Roster") return <RosterTab key={curKey} teamKey={curKey} team={team} sport={sport} tc={tc} ta={ta} />;
    return <WaterCoolerTab meat={meat} meatLoading={meatLoading} />;
  }

  // ─── Render ─────────────────────────────────────────────────────────────
  const inApp = screen === "app";
  return (
    <div style={{ fontFamily: HEAD_FONT, background: C.bg, minHeight: "100vh", color: C.cream, maxWidth: 430, margin: "0 auto", position: "relative", display: "flex", flexDirection: "column", paddingBottom: inApp ? "calc(64px + env(safe-area-inset-bottom))" : 0 }}>
      <style>{CSS}</style>

      {screen === "sports" && (
        <SportsScreen groups={groups} onToggle={toggleSport} onContinue={() => { setSportStep(0); setScreen("teams"); }} />
      )}

      {screen === "teams" && (
        <TeamsScreen groups={groups} picks={picks} step={sportStep} setStep={setSportStep}
          onToggle={toggleTeam} onBack={() => setScreen("sports")} onDone={finishOnboarding} />
      )}

      {inApp && (
        <>
          <Header ref={streakBtnRef} tint={isAll ? C.blue : tc} streak={streak} checkedIn={checkedIn} bumping={bumping}
            streakOpen={streakOpen} onStreak={tapStreak} settingsBtnRef={settingsBtnRef}
            onSettings={() => { setStreakOpen(false); setSettingsOpen(true); }}
            teams={allTeams} curKey={curKey} onPick={pickTeam} />
          <main style={{ flex: 1, padding: "14px 16px 28px" }}>{content()}</main>
          <BottomNav tabs={TABS} active={activeTab} onChange={changeTab} />
          {streakOpen && (
            <StreakDrawer streak={streak} checkedIn={checkedIn} onCheckIn={checkIn} onClose={() => setStreakOpen(false)} returnFocusRef={streakBtnRef} />
          )}
          {settingsOpen && (
            <SettingsSheet onClose={() => setSettingsOpen(false)} onEditTeams={editTeams} onClearData={clearData} returnFocusRef={settingsBtnRef} />
          )}
        </>
      )}

      <Toast message={toast} />
      <Footer />
    </div>
  );
}

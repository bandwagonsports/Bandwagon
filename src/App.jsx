// Bandwagon: app state, data loading, and which screen to show. The pieces live in src/components.
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { C, CSS, HEAD_FONT, teamAccent } from "./theme";
import { BADGES, TABS, groupOf } from "./data";
import { dayKey, refreshAllowed } from "./utils";
import { loadSaved, saveState, clearSaved, EMPTY, streakToday, streakAfterCheckIn } from "./storage";
import { markSeen } from "./install";
import { fetchJSONWithTimeout, cancelInFlight, TIMEOUT_MS, RECAP_TIMEOUT_MS } from "./net";
import { Footer, Toast } from "./components/common";
import { Header, BottomNav, UpdatedBar } from "./components/Chrome";
import { SportsScreen, TeamsScreen } from "./components/Onboarding";
import InstallPrompt from "./components/InstallPrompt";
import StreakDrawer from "./components/StreakDrawer";
import SettingsSheet from "./components/SettingsSheet";
import ManageTeamsSheet from "./components/ManageTeamsSheet";
import MyTeams, { PickTeam } from "./components/MyTeams";
import WeeklyWrap from "./components/WeeklyWrap";
import TeamHome from "./components/TeamHome";
import ScheduleTab, { AllSchedule } from "./components/ScheduleTab";
import RosterTab from "./components/RosterTab";
import WaterCoolerTab from "./components/WaterCoolerTab";

const MEAT_FALLBACK = {
  whatYouMissed: "Recap is warming up. Try again in a minute.",
  hotTakes: null,
  waterCooler: "Nothing at the cooler yet. Check back shortly.",
};
const MEAT_OFFLINE = {
  whatYouMissed: "You're offline. The recap will load when you're back online.",
  hotTakes: null,
  waterCooler: "You're offline. Talking points will load when you're back online.",
};
// The day's Gemini budget is used up (this visitor's or the whole site's): see api/_limits.js
const MEAT_LIMIT = {
  whatYouMissed: "Today's recap limit has been reached. Recaps resume tomorrow.",
  hotTakes: null,
  waterCooler: "Talking points resume tomorrow too.",
};
const RECAP_RETRY_MS = 60_000;
const standIns = [MEAT_FALLBACK, MEAT_OFFLINE, MEAT_LIMIT];

/**
 * Fetch JSON. When there's no connection the service worker (public/sw.js) answers with the last
 * saved copy and marks it, so this returns { data, offline: true, savedAt } in that case.
 * A failed answer throws; `err.daily` is true when the server said the day's recap limit is reached.
 * A request that hangs is given up after `ms` and throws too, so the screen never waits forever.
 */
async function getJSON(url, fresh, ms = TIMEOUT_MS) {
  const { res, data } = await fetchJSONWithTimeout(url, fresh ? { cache: "no-cache" } : undefined, ms);
  if (!res.ok) {
    const err = new Error("bad status");
    if (res.status === 429) err.daily = data?.limit === "daily";
    throw err;
  }
  const offline = res.headers.get("X-Bandwagon-Offline") === "1";
  const savedAt = offline ? Date.parse(res.headers.get("Date") || "") || null : null;
  // Saved copy shown because the server errored (not because there's no connection)
  const stale = offline && res.headers.get("X-Bandwagon-Stale") === "1";
  return { data, offline, savedAt, stale };
}

/** Numbers a request: only the latest one started for `id` may use its answer (see `isLatest`). */
const begin = (reqs, id) => (reqs.current.latest[id] = ++reqs.current.n);
const isLatest = (reqs, id, mine) => reqs.current.latest[id] === mine;

/** true/false: is the device online? Updates when the connection drops or comes back. */
function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true),
      off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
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
  const online = useOnline();

  // ── Picks + onboarding
  const [screen, setScreen] = useState(saved.screen);
  const [groups, setGroups] = useState(saved.groups); // chosen sports ("NFL", "SOCCER", ...)
  const [picks, setPicks] = useState(saved.picks); // chosen teams, with names + colors
  const [sportStep, setSportStep] = useState(0);
  // Set while adding teams after setup (never saved): { sport: the one being viewed, had: picks at the start }
  const [adding, setAdding] = useState(null);

  // ── App state
  const [activeTab, setActiveTab] = useState("Home");
  const [activeKey, setActiveKey] = useState(null); // null = default view, "all" = My Teams, else "NFL:21"
  const [streakOpen, setStreakOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bumping, setBumping] = useState(false);
  const [streak, setStreak] = useState(saved.streak);
  const [checkedIn, setCheckedIn] = useState(saved.checkedIn);
  const [lastCheckIn, setLastCheckIn] = useState(saved.lastCheckIn);
  const [toast, setToast] = useState(null);
  const [install, setInstall] = useState(saved.install); // the "install Bandwagon" card's memory (src/install.js)

  // ── Loaded data, per team key: { data, error, loading, at }
  const [scoresMap, setScoresMap] = useState({});
  const [meatMap, setMeatMap] = useState({});

  const [manage, setManage] = useState(null); // { key } while the "Your teams" panel is open

  const streakBtnRef = useRef(null);
  const settingsBtnRef = useRef(null);
  const manageReturnRef = useRef(null); // where focus goes when the "Your teams" panel closes
  const mainRef = useRef(null);

  // ── Persist picks + streak
  useEffect(() => {
    saveState({ groups, picks, streak, lastCheckIn, install });
  }, [groups, picks, streak, lastCheckIn, install]);

  // ── Which teams, and which one is showing
  // In the user's own order (new picks go at the end; "Your teams" panel reorders them)
  // Memoized so it only changes when the picks do (the loading effects below depend on it)
  const allTeams = useMemo(
    () => picks.map(p => ({ sp: p.sport, tid: p.id, t: p, key: `${p.sport}:${p.id}` })),
    [picks],
  );
  // "Done" on the sports/team screens appears once a team in a chosen sport is already picked
  const canFinish = picks.some(p => groups.includes(groupOf(p.sport)));
  const multi = allTeams.length > 1;
  const valid = activeKey === "all" ? multi : allTeams.some(x => x.key === activeKey);
  const curKey = valid ? activeKey : multi ? "all" : allTeams[0]?.key || null;
  const isAll = curKey === "all";
  const cur = isAll ? null : allTeams.find(x => x.key === curKey) || null;
  const team = cur?.t || null;
  const sport = cur?.sp || null;
  const tc = team?.color || C.blue;
  const ta = team?.accent || C.gold;

  const sc = cur ? scoresMap[cur.key] : null;
  const scores = sc?.data || null;
  const scoresLoading = !!cur && !scores && !sc?.error;
  const scoresError = !!sc?.error && !scores;
  const mm = cur ? meatMap[cur.key] : null;
  const meat = mm?.data || null;
  const meatLoading = !!cur && (!mm || mm.loading);

  // ── Loaders (keep old data on screen while refreshing)
  // Each request takes a number; only the newest request for a team's scores (or recap) may write its
  // answer, so a slow old answer can't land on top of a newer Refresh.
  const requests = useRef({ n: 0, latest: {} });

  const loadScores = useCallback(async (x, fresh = false) => {
    const mine = begin(requests, `scores:${x.key}`);
    setScoresMap(m => ({ ...m, [x.key]: { ...m[x.key], loading: true } }));
    try {
      const { data, offline, savedAt, stale } = await getJSON(`/api/scores?teamId=${x.tid}&sport=${x.sp}`, fresh);
      if (!isLatest(requests, `scores:${x.key}`, mine)) return;
      setScoresMap(m => ({
        ...m,
        [x.key]: { data, error: false, loading: false, offline, stale, at: offline ? savedAt : Date.now() },
      }));
    } catch {
      if (!isLatest(requests, `scores:${x.key}`, mine)) return;
      setScoresMap(m => ({ ...m, [x.key]: { ...m[x.key], error: true, loading: false, at: m[x.key]?.at } }));
    }
  }, []);

  const loadMeat = useCallback(async (x, fresh = false, retried = false) => {
    const mine = begin(requests, `meat:${x.key}`);
    setMeatMap(m => ({ ...m, [x.key]: { ...m[x.key], loading: true } }));
    let data,
      offline = false;
    try {
      ({ data, offline } = await getJSON(`/api/get-meat?teamId=${x.tid}&sport=${x.sp}`, fresh, RECAP_TIMEOUT_MS));
    } catch (e) {
      data = navigator.onLine === false ? MEAT_OFFLINE : e?.daily ? MEAT_LIMIT : MEAT_FALLBACK;
      offline = navigator.onLine === false;
    }
    if (!isLatest(requests, `meat:${x.key}`, mine)) return;
    // Keep a recap already on screen rather than replacing it with a stand-in message
    const standIn = standIns.includes(data);
    setMeatMap(m => ({
      ...m,
      [x.key]:
        standIn && m[x.key]?.data && !m[x.key].fallback
          ? { ...m[x.key], loading: false }
          : { data, loading: false, offline, fallback: standIn, retried },
    }));
  }, []);

  // Scores for every team (the My Teams overview needs them all; they're small and cached for 5 min).
  // Re-runs whenever scoresMap changes too, but only teams with no entry yet are fetched, so that's a no-op.
  useEffect(() => {
    if (screen !== "app") return;
    allTeams.forEach(x => {
      if (!scoresMap[x.key]) loadScores(x);
    });
  }, [allTeams, screen, scoresMap, loadScores]);

  // AI recap only for the team being viewed (again, only when it has no entry yet)
  useEffect(() => {
    if (screen !== "app" || !cur || meatMap[cur.key]) return;
    loadMeat(cur);
  }, [cur, screen, meatMap, loadMeat]);

  // "Recap is warming up. Try again in a minute." is asked for once more by itself after a minute
  // (once only, so a server that stays down isn't hit over and over). Not for "offline" or "daily limit":
  // coming back online refreshes by itself, and the limit won't lift for hours.
  const retryKey = cur?.key;
  const retryDue = !!retryKey && screen === "app" && mm?.data === MEAT_FALLBACK && !mm.loading && !mm.retried;
  useEffect(() => {
    if (!retryDue) return;
    const id = setTimeout(() => {
      const x = allTeams.find(t => t.key === retryKey);
      if (x && navigator.onLine !== false) loadMeat(x, true, true);
    }, RECAP_RETRY_MS);
    return () => clearTimeout(id);
  }, [retryDue, retryKey, allTeams, loadMeat]);

  const shown = isAll ? allTeams : cur ? [cur] : [];
  const busy = shown.some(x => scoresMap[x.key]?.loading) || (!!cur && !!mm?.loading && !!mm?.data);
  const updated =
    shown.length && shown.every(x => scoresMap[x.key]?.at) ? Math.min(...shown.map(x => scoresMap[x.key].at)) : null;
  const offline = !online || shown.some(x => scoresMap[x.key]?.offline && !scoresMap[x.key]?.stale);
  const stale = !offline && shown.some(x => scoresMap[x.key]?.stale);
  // Taps closer together than REFRESH_MIN_MS are ignored (coming back online always refreshes)
  const lastRefresh = useRef(null);
  function refresh(force = false) {
    if (!force && !refreshAllowed(lastRefresh.current)) return;
    lastRefresh.current = Date.now();
    shown.forEach(x => loadScores(x, true));
    if (cur) loadMeat(cur, true);
  }

  // Back online after showing saved data: fetch fresh copies of what's on screen
  const wasOffline = useRef(false);
  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      return;
    }
    if (wasOffline.current && screen === "app") {
      wasOffline.current = false;
      refresh(true);
    }
    // Intentionally only [online]: this reacts to the connection changing, not to screen or data changes.
    // `refresh` is a new function every render, and adding `screen` would fire a refresh when someone
    // finishes onboarding after having been offline, which this was never meant to do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  // ── Streak
  // Worked out again whenever the day changes (`now` ticks every minute), so an app left open overnight
  // lets you check in the next day, and a missed day resets the streak without reopening the app.
  const today = dayKey(now);
  // The first day the app shows with a team is remembered; the install card waits for a later day
  useEffect(() => {
    if (screen === "app" && picks.length) setInstall(i => markSeen(i, today));
  }, [screen, picks.length, today]);

  useEffect(() => {
    const s = streakToday(streak, lastCheckIn);
    if (s.checkedIn !== checkedIn) setCheckedIn(s.checkedIn);
    if (s.streak !== streak) setStreak(s.streak);
  }, [today, streak, lastCheckIn, checkedIn]);

  function checkIn() {
    const s = streakToday(streak, lastCheckIn);
    if (s.checkedIn) return;
    const next = streakAfterCheckIn(streak, lastCheckIn);
    setCheckedIn(true);
    setStreak(next);
    setLastCheckIn(dayKey(new Date()));
    setBumping(true);
    setTimeout(() => setBumping(false), 600);
    const badge = BADGES.find(b => b.days === next);
    if (badge)
      setToast(
        <>
          <span aria-hidden="true">{badge.emoji} </span>Badge unlocked: {badge.label}!
        </>,
      );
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
  // The content changed under the user's finger (a tab, or a team chosen from the page itself): move
  // keyboard focus to the page, so the next Tab starts at the new content. Without this focus stays on a
  // nav button that sits after the content, or is lost when the button it was on disappears.
  function focusMain() {
    mainRef.current?.focus({ preventScroll: true });
  }
  function openTeamHome(key) {
    pickTeam(key);
    setActiveTab("Home");
    window.scrollTo(0, 0);
    focusMain();
  }
  function changeTab(tab) {
    setActiveTab(tab);
    setStreakOpen(false);
    window.scrollTo(0, 0);
    focusMain();
  }

  // ── Onboarding / settings actions
  function toggleSport(id) {
    setGroups(p => (p.includes(id) ? p.filter(s => s !== id) : [...p, id]));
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
    window.scrollTo(0, 0);
  }
  // "Pick Teams" on the empty app: the same steps as first run
  function editTeams() {
    setSettingsOpen(false);
    setManage(null);
    setSportStep(0);
    setScreen("sports");
  }
  // Adding after setup ("+ Add", "Add teams", Settings): sport picker, then one sport's list at a time
  function showAddScreen(name) {
    setScreen(name);
    window.scrollTo(0, 0);
  }
  function addTeams() {
    setSettingsOpen(false);
    setStreakOpen(false);
    setManage(null);
    setAdding({ sport: null, had: new Set(picks.map(p => `${p.sport}:${p.id}`)) });
    showAddScreen("sports");
  }
  function openSport(sport) {
    setAdding(a => ({ ...a, sport }));
    showAddScreen("teams");
  }
  function addOrRemoveTeam(team) {
    // A sport joins the chosen ones only once a team in it is picked, so just looking changes nothing
    const group = groupOf(team.sport);
    if (!picks.some(x => x.sport === team.sport && x.id === team.id))
      setGroups(p => (p.includes(group) ? p : [...p, group]));
    toggleTeam(team);
  }
  function finishAdding() {
    setAdding(null);
    setActiveKey(null);
    setActiveTab("Home");
    showAddScreen("app");
    requestAnimationFrame(focusMain); // the "Done" button that was focused is gone
  }
  // "Your teams" panel: hold a team circle, or open it from Settings
  function openManage(key, el) {
    manageReturnRef.current = el || null;
    setStreakOpen(false);
    setSettingsOpen(false);
    setManage({ key });
  }
  function closeManage() {
    // If the team that was held got removed, focus the first circle in the bar instead
    if (!manageReturnRef.current?.isConnected) manageReturnRef.current = null;
    setManage(null);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) document.querySelector('[aria-label="Your teams"] button')?.focus();
    });
  }
  function moveTeam(key, dir) {
    setPicks(p => {
      const i = p.findIndex(x => `${x.sport}:${x.id}` === key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= p.length) return p;
      const next = [...p];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }
  function removeTeam(key) {
    setPicks(p => (p.length > 1 ? p.filter(x => `${x.sport}:${x.id}` !== key) : p));
    if (activeKey === key) setActiveKey(null);
  }
  function clearData() {
    // Answers still on their way must neither show up nor be saved again: forget them, cancel the requests,
    // and once those have ended delete the offline copies once more (the service worker may have saved one).
    requests.current.latest = {};
    cancelInFlight().then(clearSaved);
    clearSaved();
    setToast(null); // a message still waiting would otherwise show up after setup
    setSettingsOpen(false);
    setGroups(EMPTY.groups);
    setPicks(EMPTY.picks);
    setStreak(0);
    setCheckedIn(false);
    setLastCheckIn(null);
    setInstall(EMPTY.install);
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
          <div aria-hidden="true" style={{ fontSize: 38, marginBottom: 12 }}>
            🏆
          </div>
          <h1 style={{ fontSize: 18, fontWeight: 800, color: C.cream, marginBottom: 12 }}>No teams picked yet</h1>
          <button
            className="btn"
            onClick={editTeams}
            style={{ background: C.gold, color: C.midnight, fontFamily: HEAD_FONT }}
          >
            Pick Teams
          </button>
        </div>
      );
    }
    const bar = (
      <UpdatedBar at={updated} busy={busy} offline={offline} stale={stale} onRefresh={() => refresh()} now={now} />
    );
    if (isAll) {
      if (activeTab === "Home")
        return (
          <>
            {bar}
            <MyTeams teams={allTeams} scoresMap={scoresMap} onOpen={openTeamHome} onToast={setToast} now={now} />
          </>
        );
      if (activeTab === "Schedule")
        return (
          <>
            {bar}
            <AllSchedule teams={allTeams} scoresMap={scoresMap} now={now} />
          </>
        );
      return (
        <PickTeam
          teams={allTeams}
          what={activeTab === "Roster" ? "roster" : "hot takes and talking points"}
          onPick={key => {
            pickTeam(key);
            focusMain(); // the "Pick a team" button that was focused is about to disappear
          }}
        />
      );
    }
    if (activeTab === "Home")
      return (
        <>
          <h1 className="sr-only">{team.full || team.name}</h1>
          {bar}
          <TeamHome
            team={team}
            onToast={setToast}
            sport={sport}
            tc={tc}
            scores={scores}
            scoresLoading={scoresLoading}
            scoresError={scoresError}
            meat={meat}
            meatLoading={meatLoading}
            onSeeTakes={() => changeTab("Water Cooler")}
            now={now}
          />
          {/* One team only: there's no "All" overview, so the Weekly Wrap goes here */}
          {allTeams.length === 1 && <WeeklyWrap teams={allTeams} scoresMap={scoresMap} now={now} onToast={setToast} />}
        </>
      );
    if (activeTab === "Schedule")
      return (
        <>
          <h1 className="sr-only">{team.name} schedule</h1>
          {bar}
          <ScheduleTab
            key={curKey}
            team={team}
            tc={tc}
            ta={ta}
            scores={scores}
            scoresLoading={scoresLoading}
            scoresError={scoresError}
            now={now}
          />
        </>
      );
    if (activeTab === "Roster")
      return <RosterTab key={curKey} teamKey={curKey} team={team} sport={sport} tc={tc} ta={ta} />;
    return <WaterCoolerTab team={team} meat={meat} meatLoading={meatLoading} onToast={setToast} />;
  }

  // ─── Render ─────────────────────────────────────────────────────────────
  const inApp = screen === "app";
  const addedSome = !!adding && picks.some(p => !adding.had.has(`${p.sport}:${p.id}`));
  // A toast waits while a panel is open (it would cover the panel's buttons, and the keyboard couldn't
  // reach it), and never shows over the setup screens. It appears, with its full time, once that's over.
  const toastShown = inApp && !streakOpen && !settingsOpen && !manage ? toast : null;
  return (
    <div
      style={{
        fontFamily: HEAD_FONT,
        background: C.bg,
        minHeight: "100vh",
        color: C.cream,
        maxWidth: 430,
        margin: "0 auto",
        position: "relative",
        display: "flex",
        flexDirection: "column",
        // In the app this clears the bottom nav; on the setup screens it keeps the footer above the home bar
        paddingBottom: inApp ? "calc(64px + env(safe-area-inset-bottom))" : "env(safe-area-inset-bottom)",
      }}
    >
      <style>{CSS}</style>

      {screen === "sports" && (
        <SportsScreen
          groups={groups}
          onToggle={toggleSport}
          onContinue={() => {
            setSportStep(0);
            setScreen("teams");
          }}
          onDone={adding ? finishAdding : canFinish ? finishOnboarding : undefined}
          adding={adding}
          picks={picks}
          onOpen={openSport}
        />
      )}

      {screen === "teams" && (
        <TeamsScreen
          groups={adding ? [adding.sport] : groups}
          picks={picks}
          step={adding ? 0 : sportStep}
          setStep={setSportStep}
          onToggle={adding ? addOrRemoveTeam : toggleTeam}
          onBack={() => (adding ? showAddScreen("sports") : setScreen("sports"))}
          onDone={adding ? finishAdding : finishOnboarding}
          canFinishEarly={!adding && canFinish}
          adding={!!adding}
          onAnotherSport={addedSome ? () => showAddScreen("sports") : undefined}
        />
      )}

      {inApp && (
        <>
          <Header
            ref={streakBtnRef}
            tint={isAll ? C.blue : tc}
            edge={team ? teamAccent(team.color, team.accent) : undefined}
            streak={streak}
            checkedIn={checkedIn}
            bumping={bumping}
            streakOpen={streakOpen}
            onStreak={tapStreak}
            settingsBtnRef={settingsBtnRef}
            onSettings={() => {
              setStreakOpen(false);
              setSettingsOpen(true);
            }}
            teams={allTeams}
            curKey={curKey}
            onPick={pickTeam}
            onAdd={addTeams}
            onManage={openManage}
          />
          <main ref={mainRef} tabIndex={-1} style={{ flex: 1, padding: "14px 16px 28px" }}>
            {content()}
            {/* After the Home content, so a card that turns up late never pushes the page down under a tap */}
            <InstallPrompt
              show={activeTab === "Home" && allTeams.length > 0 && !adding && !streakOpen && !settingsOpen && !manage}
              install={install}
              setInstall={setInstall}
              today={today}
            />
          </main>
          <BottomNav tabs={TABS} active={activeTab} onChange={changeTab} />
          {streakOpen && (
            <StreakDrawer
              streak={streak}
              checkedIn={checkedIn}
              onCheckIn={checkIn}
              onClose={() => setStreakOpen(false)}
              returnFocusRef={streakBtnRef}
            />
          )}
          {settingsOpen && (
            <SettingsSheet
              onClose={() => setSettingsOpen(false)}
              onEditTeams={addTeams}
              onClearData={clearData}
              returnFocusRef={settingsBtnRef}
              onManageTeams={allTeams.length ? () => openManage(null, settingsBtnRef.current) : undefined}
            />
          )}
          {manage && (
            <ManageTeamsSheet
              teams={allTeams}
              highlightKey={manage.key}
              onMove={moveTeam}
              onRemove={removeTeam}
              onAdd={addTeams}
              onClose={closeManage}
              returnFocusRef={manageReturnRef}
            />
          )}
        </>
      )}

      <Toast message={toastShown} onDismiss={() => setToast(null)} />
      <Footer />
    </div>
  );
}

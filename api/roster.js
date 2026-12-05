/**
 * api/roster.js — on-demand roster from ESPN, cached 24 hours.
 * ESPN returns either grouped athletes ({position, items:[...]}) or a flat list,
 * depending on sport. Both are handled; players are grouped by their position.
 */
import { validTeam, espn, LEAGUES } from "./_espn.js";
import { guard, withinRate, PARAMS } from "./_guard.js";
import { checkRouteRate } from "./_limits.js";

// Familiar positions first, in the order fans think of them. Small related groups are merged
// (e.g. OT/G/C → Offensive Line). Anything not listed lands in "Other Positions" at the end.
// `abbr` matches ESPN's position abbreviation; `names` matches its full position name.
const POSITION_ORDER = {
  NFL: [
    { label: "Quarterback", abbr: ["QB"] },
    { label: "Running Back", abbr: ["RB", "HB"], names: ["Running Back", "Halfback"] },
    { label: "Wide Receiver", abbr: ["WR"] },
    { label: "Tight End", abbr: ["TE"] },
    {
      label: "Offensive Line",
      abbr: ["OT", "T", "G", "OG", "C", "OL"],
      names: ["Offensive Tackle", "Guard", "Center", "Offensive Lineman"],
    },
    {
      label: "Defensive Line",
      abbr: ["DE", "DT", "NT", "DL"],
      names: ["Defensive End", "Defensive Tackle", "Nose Tackle", "Defensive Lineman"],
    },
    { label: "Linebacker", abbr: ["LB", "OLB", "ILB", "MLB"] },
    { label: "Cornerback", abbr: ["CB"] },
    { label: "Safety", abbr: ["S", "FS", "SS"], names: ["Safety", "Free Safety", "Strong Safety"] },
  ],
  NBA: [
    { label: "Guard", abbr: ["G", "PG", "SG"], names: ["Guard", "Point Guard", "Shooting Guard"] },
    { label: "Forward", abbr: ["F", "SF", "PF"], names: ["Forward", "Small Forward", "Power Forward"] },
    { label: "Center", abbr: ["C"] },
  ],
  MLB: [
    { label: "Starting Pitcher", abbr: ["SP"] },
    { label: "Relief Pitcher", abbr: ["RP", "P"], names: ["Relief Pitcher", "Pitcher"] },
    { label: "Catcher", abbr: ["C"] },
    {
      label: "Infield",
      abbr: ["1B", "2B", "3B", "SS", "IF"],
      names: ["First Baseman", "Second Baseman", "Third Baseman", "Shortstop", "Infielder"],
    },
    {
      label: "Outfield",
      abbr: ["LF", "CF", "RF", "OF"],
      names: ["Left Fielder", "Center Fielder", "Right Fielder", "Outfielder"],
    },
    { label: "Designated Hitter", abbr: ["DH"] },
  ],
  NHL: [
    { label: "Center", abbr: ["C"] },
    { label: "Wing", abbr: ["LW", "RW", "W"], names: ["Left Wing", "Right Wing", "Winger"] },
    { label: "Defense", abbr: ["D"], names: ["Defense", "Defenseman"] },
    { label: "Goalie", abbr: ["G"], names: ["Goaltender", "Goalie"] },
  ],
  SOCCER: [
    // World Cup and every club league
    { label: "Forward", abbr: ["F", "FW", "ST"], names: ["Forward", "Striker"] },
    { label: "Midfielder", abbr: ["M", "MF"], names: ["Midfielder"] },
    { label: "Defender", abbr: ["D", "DF"], names: ["Defender"] },
    { label: "Goalkeeper", abbr: ["G", "GK"], names: ["Goalkeeper"] },
  ],
};
const OTHER = "Other Positions";

// ── Depth order ─────────────────────────────────────────────────────────────
// ESPN's depth charts list each position's players in order (starter first). We give every player
// their best (lowest) spot. Situational charts (special teams, power play, penalty kill) only count
// for players who aren't on a main chart, so e.g. a punt returner doesn't jump to the top of the WRs.
const SITUATIONAL = /special teams|power play|penalty kill/i;

function depthRanks(data) {
  const main = new Map(),
    extra = new Map();
  (data?.depthchart || []).forEach(chart => {
    const target = SITUATIONAL.test(chart?.name || "") ? extra : main;
    // Rank = depth first (starters, then 2nd string...), then the chart's slot order to break ties
    // (WR1 before WR2; LT, LG, C, RG, RT left to right).
    Object.values(chart?.positions || {}).forEach((slot, slotIndex) => {
      (slot?.athletes || []).forEach((a, depth) => {
        const id = String(a?.id ?? "");
        const rank = depth * 1000 + slotIndex;
        if (id && (!target.has(id) || rank < target.get(id))) target.set(id, rank);
      });
    });
  });
  extra.forEach((r, id) => {
    if (!main.has(id)) main.set(id, 1e6 + r);
  }); // after everyone on a main chart
  return main;
}

function groupFor(sport, abbr, name) {
  const a = (abbr || "").toUpperCase();
  const n = (name || "").toLowerCase();
  const hit = (POSITION_ORDER[sport] || []).find(
    g => g.abbr.includes(a) || (g.names || [g.label]).some(x => x.toLowerCase() === n),
  );
  return hit ? hit.label : OTHER;
}

/**
 * Extra facts for the player card, only what ESPN's roster gives (no photos: those would load from ESPN's servers).
 * Empty values are left out so the card only shows real info.
 */
export function playerDetails(a, fullPos, sport) {
  // Handedness only where it means something (ESPN also fills `hand` for e.g. NFL players, unreliably)
  const mlb = !sport || sport === "MLB",
    nhl = !sport || sport === "NHL";
  const b = a.birthPlace || {};
  const born = b.displayText || [b.city, b.state || b.country].filter(Boolean).join(", ");
  const years = a.experience?.years;
  const injury = (a.injuries || [])[0]?.status;
  const d = {
    positionName: fullPos || null,
    height: a.displayHeight || null,
    weight: a.displayWeight || null,
    born: born || null,
    nationality: a.citizenship || null,
    college: a.college?.name || null,
    experience: typeof years === "number" ? (years === 0 ? "Rookie" : `${years} year${years === 1 ? "" : "s"}`) : null,
    bats: mlb ? a.bats?.displayValue || null : null,
    throws: mlb ? a.throws?.displayValue || null : null,
    shoots: nhl ? a.hand?.displayValue || null : null,
    injury: injury && !/^active$/i.test(injury) ? injury : null, // e.g. "Questionable", "Out"
  };
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v != null && v !== ""));
}

// Exactly these params, in this order: /api/roster?teamId=21&sport=NFL
export const SPEC = [
  ["teamId", PARAMS.teamId],
  ["sport", PARAMS.league],
];

export default async function handler(req, res) {
  if (!(await withinRate(req, res, ip => checkRouteRate("roster", ip), { roster: [] }))) return;
  const q = guard(req, res, SPEC, { roster: [] });
  if (!q) return;
  const { teamId, sport: league } = q;

  try {
    if (!(await validTeam(league, teamId))) return res.status(400).json({ error: "Unknown team.", roster: [] });
    const soccer = !!LEAGUES[league].soccer;
    const sport = soccer ? "SOCCER" : league; // all soccer shares one position order
    // Depth chart is optional: soccer has none, and if it fails players keep ESPN's roster order
    const [data, depth] = await Promise.all([
      espn(league, `/teams/${teamId}/roster`),
      soccer ? null : espn(league, `/teams/${teamId}/depthcharts`).catch(() => null),
    ]);
    const ranks = depthRanks(depth);

    const flat = [];
    (data.athletes || []).forEach(entry => {
      if (Array.isArray(entry?.items)) flat.push(...entry.items);
      else if (entry) flat.push(entry);
    });

    const groups = new Map();
    flat.forEach(a => {
      const name = a.fullName || a.displayName;
      if (!name) return;
      const fullPos = a.position?.displayName || a.position?.name || "";
      const abbr = a.position?.abbreviation || "";
      const pos = groupFor(sport, abbr, fullPos);
      if (!groups.has(pos)) groups.set(pos, []);
      groups.get(pos).push({
        id: a.id,
        name,
        number: a.jersey ?? null,
        age: a.age ?? null,
        // The exact position still shows under each name; spelled out in "Other" since those are less familiar
        position: (pos === OTHER ? fullPos || abbr : abbr || fullPos) || "—",
        ...playerDetails(a, fullPos, sport),
      });
    });

    // Familiar groups in the set order, then "Other Positions" last
    const order = [...(POSITION_ORDER[sport] || []).map(g => g.label), OTHER];
    // Within each group: best depth spot first (QB1, QB2, ...); players not on a depth chart go last.
    // Array sort is stable, so ties keep ESPN's original order.
    const rankOf = p => ranks.get(String(p.id)) ?? Infinity;
    const roster = order
      .filter(pos => groups.has(pos))
      .map(pos => ({
        pos,
        players: [...groups.get(pos)].sort((a, b) => rankOf(a) - rankOf(b)),
      }));
    res.setHeader("Cache-Control", roster.length ? "s-maxage=86400, stale-while-revalidate=3600" : "s-maxage=300");
    // An empty roster is usually ESPN having a bad moment: don't let it replace a saved full one offline
    if (!roster.length) res.setHeader("X-Bandwagon-Partial", "1");
    return res.status(200).json({ roster });
  } catch (err) {
    console.error("[roster]", err.message);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "Roster unavailable.", roster: [] });
  }
}

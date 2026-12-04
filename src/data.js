// ─── Leagues, sports groups, badges ───────────────────────────────────────
// Full team lists come from ESPN via /api/teams. League codes must match LEAGUES in api/_espn.js.

export const CONTACT_EMAIL = "bandwagonsportsapp@gmail.com";

/** Club leagues shown together under "Soccer Clubs", in picker order. */
export const SOCCER_LEAGUES = ["ENG1", "ESP1", "GER1", "ITA1", "FRA1", "USA1", "MEX1", "ENG2", "ENG3", "ENG4"];

export const LEAGUE_LABELS = {
  NFL: "NFL", NBA: "NBA", MLB: "MLB", NHL: "NHL", FIFA: "World Cup",
  ENG1: "Premier League", ESP1: "La Liga", GER1: "Bundesliga", ITA1: "Serie A", FRA1: "Ligue 1",
  USA1: "MLS", MEX1: "Liga MX", ENG2: "Championship", ENG3: "League One", ENG4: "League Two",
};

/** The choices on the "Pick your sports" screen. Each covers one or more leagues. */
export const GROUPS = [
  { id: "NFL",    label: "NFL",          emoji: "🏈", leagues: ["NFL"] },
  { id: "NBA",    label: "NBA",          emoji: "🏀", leagues: ["NBA"] },
  { id: "MLB",    label: "MLB",          emoji: "⚾", leagues: ["MLB"] },
  { id: "NHL",    label: "NHL",          emoji: "🏒", leagues: ["NHL"] },
  { id: "FIFA",   label: "World Cup",    emoji: "🌍", leagues: ["FIFA"] },
  { id: "SOCCER", label: "Soccer Clubs", emoji: "⚽", leagues: SOCCER_LEAGUES },
];

export const sportLabel = id => LEAGUE_LABELS[id] || id;
export const groupOf = league => GROUPS.find(g => g.leagues.includes(league))?.id || null;
export const isSoccer = league => league === "FIFA" || SOCCER_LEAGUES.includes(league);

/** The original 38 teams (before full ESPN lists). Only used to carry over picks saved by older versions. */
export const LEGACY_TEAMS = {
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

export const BADGES = [
  { id: "rookie",  emoji: "🧢", label: "Rookie",        desc: "First check-in",  days: 1   },
  { id: "hat",     emoji: "🎩", label: "Hat Trick",     desc: "3-day streak",    days: 3   },
  { id: "home",    emoji: "🏟", label: "Home Game",     desc: "7-day streak",    days: 7   },
  { id: "run",     emoji: "🔥", label: "On a Run",      desc: "14-day streak",   days: 14  },
  { id: "season",  emoji: "🎟", label: "Season Ticket", desc: "30-day streak",   days: 30  },
  { id: "film",    emoji: "📼", label: "Film Junkie",   desc: "50-day streak",   days: 50  },
  { id: "champ",   emoji: "🏆", label: "Champion",      desc: "180-day streak",  days: 180 },
  { id: "goat",    emoji: "🐐", label: "GOAT",          desc: "365-day streak",  days: 365 },
];

export const TABS = ["Home", "Schedule", "Roster", "Water Cooler"];

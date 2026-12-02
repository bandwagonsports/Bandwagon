/**
 * api/_teams.js — allowed ESPN team IDs (files starting with _ are not exposed as routes)
 * Keep in sync with TEAMS in Bandwagon.jsx.
 * Used to (1) reject arbitrary IDs so strangers can't burn the Gemini quota,
 * and (2) verify IDs against ESPN via /api/check.
 * `match` = text expected inside ESPN's displayName (defaults to name).
 */
export const TEAMS = {
  NFL: [
    { id: "21", name: "Eagles" }, { id: "6", name: "Cowboys" }, { id: "12", name: "Chiefs" },
    { id: "25", name: "49ers" }, { id: "9", name: "Packers" }, { id: "2", name: "Bills" },
    { id: "17", name: "Patriots" }, { id: "19", name: "Giants" },
  ],
  NBA: [
    { id: "13", name: "Lakers" }, { id: "2", name: "Celtics" }, { id: "9", name: "Warriors" },
    { id: "20", name: "76ers" }, { id: "14", name: "Heat" }, { id: "4", name: "Bulls" },
    { id: "7", name: "Nuggets" }, { id: "15", name: "Bucks" },
  ],
  MLB: [
    { id: "10", name: "Yankees" }, { id: "2", name: "Red Sox" }, { id: "19", name: "Dodgers" },
    { id: "18", name: "Astros" }, { id: "15", name: "Braves" }, { id: "16", name: "Cubs" },
    { id: "22", name: "Phillies" }, { id: "26", name: "Giants" },
  ],
  NHL: [
    { id: "1", name: "Bruins" }, { id: "13", name: "Rangers" }, { id: "16", name: "Penguins" },
    { id: "21", name: "Maple Leafs" }, { id: "17", name: "Avalanche" }, { id: "5", name: "Red Wings" },
  ],
  FIFA: [
    { id: "660", name: "USA", match: "United States" }, { id: "205", name: "Brazil" },
    { id: "478", name: "France" }, { id: "202", name: "Argentina" }, { id: "481", name: "Germany" },
    { id: "164", name: "Spain" }, { id: "448", name: "England" }, { id: "203", name: "Mexico" },
  ],
};

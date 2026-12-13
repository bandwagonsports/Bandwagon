// The share picture: its words, the run rules, contrast of everything drawn, and that nothing personal gets in.
import { describe, it, expect, vi } from "vitest";
import { C } from "./theme";
import { LEGACY_TEAMS } from "./data";
import { SITE_URL, recapShare } from "./share";
import { CARD_H, CARD_W, bandAlpha, buildShareCard, cardFileName, cardModel, drawCard, winLossRun } from "./shareCard";

// ── Fixtures ────────────────────────────────────────────────────────────
const NOW = new Date(2026, 11, 8, 12);
const at = day => new Date(2026, 11, day, 12).toISOString();
const game = (id, day, result, extra = {}) => ({
  id,
  date: at(day),
  completed: true,
  result,
  teamScore: result === "W" ? 27 : result === "L" ? 20 : 17,
  oppScore: result === "W" ? 20 : result === "L" ? 27 : 17,
  homeAway: "home",
  oppAbbr: "DAL",
  opponent: "Dallas Cowboys",
  ...extra,
});
const eagles = {
  sport: "NFL",
  id: "21",
  name: "Eagles",
  full: "Philadelphia Eagles",
  abbr: "PHI",
  color: "#004c54",
  accent: "#a5acaf",
};
const GAMES = [game("g0", 1, "L"), game("g1", 2, "W"), game("g2", 4, "W"), game("g3", 6, "W")];
const scores = (games = GAMES, extra = {}) => ({
  games,
  lastGame: games.filter(g => g.completed).at(-1),
  record: "10-4",
  recordLabel: "This season",
  ...extra,
});
const RECAP = "The Eagles beat Dallas 27-20 at home.  They have now won three in a row.";
const model = (over = {}) => cardModel(over.team ?? eagles, over.sport ?? "NFL", over.scores ?? scores(), RECAP, NOW);

// ── Contrast math written here, so a mistake in theme.js can't hide itself ──
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = c =>
  c
    .map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** A canvas context that remembers what was drawn: surfaces (in order) and text. */
function fakeContext() {
  const rects = [];
  const texts = [];
  let arc = null;
  const ctx = {
    font: "",
    fillStyle: "#000000",
    textAlign: "left",
    textBaseline: "alphabetic",
    fillRect(x, y, w, h) {
      rects.push({ x, y, w, h, color: this.fillStyle });
    },
    beginPath() {},
    arc(x, y, r) {
      arc = { x, y, r };
    },
    fill() {
      rects.push({ x: arc.x - arc.r, y: arc.y - arc.r, w: arc.r * 2, h: arc.r * 2, color: this.fillStyle });
    },
    measureText(s) {
      return { width: s.length * Number(/(\d+)px/.exec(this.font)[1]) * 0.5 };
    },
    fillText(s, x, y) {
      texts.push({ s, x, y, font: this.font, color: this.fillStyle, align: this.textAlign });
    },
  };
  // The color actually behind a point: every surface drawn there, blended in order
  const behind = (px, py) => {
    let out = null;
    for (const r of rects) {
      if (px < r.x || px > r.x + r.w || py < r.y || py > r.y + r.h) continue;
      const c = rgb(r.color);
      const a = r.color.length === 9 ? parseInt(r.color.slice(7), 16) / 255 : 1;
      out = out ? out.map((v, i) => v + (c[i] - v) * a) : c;
    }
    return out;
  };
  return { ctx, rects, texts, behind };
}
const draw = m => {
  const f = fakeContext();
  drawCard(f.ctx, m);
  return f;
};
const sizeOf = t => Number(/(\d+)px/.exec(t.font)[1]);
const widthOf = t => t.s.length * sizeOf(t) * 0.5;

describe("winLossRun", () => {
  it("counts the games in a row, newest first", () => {
    expect(winLossRun(GAMES, GAMES[3], "NFL")).toBe("Won 3 straight");
    const losing = [game("a", 1, "W"), game("b", 2, "L"), game("c", 3, "L")];
    expect(winLossRun(losing, losing[2], "NFL")).toBe("Lost 2 straight");
  });

  it("one game is 'last game', not a run of one", () => {
    const g = [game("a", 1, "L"), game("b", 2, "W")];
    expect(winLossRun(g, g[1], "NFL")).toBe("Won last game");
  });

  it("a draw or tie ends a run, and runs of draws read as draws (soccer) or ties", () => {
    const g = [game("a", 1, "W"), game("b", 2, "W"), game("c", 3, "T")];
    expect(winLossRun(g, g[2], "NFL")).toBe("Tied last game");
    const draws = [game("a", 1, "W"), game("b", 2, "T"), game("c", 3, "T")];
    expect(winLossRun(draws, draws[2], "NFL")).toBe("Tied 2 straight");
    expect(winLossRun(draws, draws[2], "ENG1")).toBe("Drew 2 straight (all competitions)");
  });

  it("soccer says the run covers all competitions; other sports don't", () => {
    expect(winLossRun(GAMES, GAMES[3], "ENG1")).toBe("Won 3 straight (all competitions)");
    expect(winLossRun(GAMES, GAMES[3], "FIFA")).toBe("Won 3 straight (all competitions)");
    expect(winLossRun(GAMES, GAMES[3], "NBA")).toBe("Won 3 straight");
  });

  it("preseason games are left out, so a preseason win can't extend or hide a run", () => {
    const g = [
      game("a", 1, "L"),
      game("p1", 2, "W", { preseason: true }),
      game("b", 3, "W"),
      game("p2", 4, "W", { preseason: true }),
    ];
    // The newest game is preseason: no run (it isn't part of the regular season story)
    expect(winLossRun(g, g[3], "NFL")).toBeNull();
    // Newest regular game: the preseason win before it doesn't count, so it is a single win after a loss
    expect(winLossRun(g.slice(0, 3), g[2], "NFL")).toBe("Won last game");
  });

  it("a team with only preseason results has no run", () => {
    const g = [game("p1", 1, "W", { preseason: true }), game("p2", 2, "W", { preseason: true })];
    expect(winLossRun(g, g[1], "MLB")).toBeNull();
  });

  it("skips games with no result, canceled or live, and shows nothing without a latest game", () => {
    const g = [
      game("a", 1, "W"),
      game("b", 2, "W"),
      { ...game("c", 3, "W"), completed: false, canceled: true },
      game("d", 4, null),
    ];
    expect(winLossRun(g, g[1], "NFL")).toBe("Won 2 straight");
    expect(winLossRun(g, null, "NFL")).toBeNull();
    expect(winLossRun([], GAMES[0], "NFL")).toBeNull();
    expect(winLossRun(undefined, GAMES[0], "NFL")).toBeNull();
  });

  it("an older saved copy with no preseason mark counts every game", () => {
    expect(GAMES.every(g => g.preseason === undefined)).toBe(true);
    expect(winLossRun(GAMES, GAMES[3], "NFL")).toBe("Won 3 straight");
  });
});

describe("cardModel: what is written on the picture", () => {
  it("has the team, result in words with its date, run, record, recap and the disclosures", () => {
    const m = model();
    expect(m.name).toBe("Philadelphia Eagles");
    expect(m.abbr).toBe("PHI");
    expect(m.league).toBe("NFL");
    expect(m.result).toMatchObject({ word: "WIN", line: "27–20 vs DAL", date: "Sun, Dec 6" });
    expect(m.run).toBe("Won 3 straight");
    expect(m.record).toBe("This season: 10-4");
    expect(m.recap).toBe("The Eagles beat Dallas 27-20 at home. They have now won three in a row.");
    expect(m.notice).toBe("AI-written recap · Not affiliated with any team or league");
    expect(m.site).toBe("bandwagon.news");
  });

  it("uses '@' for away games, LOSS and DRAW wording, and the year for other years", () => {
    const away = game("x", 6, "L", { homeAway: "away" });
    expect(model({ scores: scores([away]) }).result).toMatchObject({ word: "LOSS", line: "20–27 @ DAL" });
    const draw = game("y", 6, "T");
    expect(model({ sport: "ENG1", scores: scores([draw]) }).result.word).toBe("DRAW");
    expect(model({ scores: scores([draw]) }).result.word).toBe("TIE");
    const old = game("z", 6, "W", { date: new Date(2025, 11, 6, 12).toISOString() });
    expect(model({ scores: scores([old]) }).result.date).toBe("Sat, Dec 6, 2025");
  });

  it("leaves out what it doesn't have, rather than inventing it", () => {
    const m = model({ scores: { games: [], lastGame: null, record: null } });
    expect(m.result).toBeNull();
    expect(m.run).toBeNull();
    expect(m.record).toBeNull();
    expect(m.alt).toContain("Recap:");
  });

  it("makes nothing when there is no recap to share", () => {
    expect(cardModel(eagles, "NFL", scores(), "  ", NOW)).toBeNull();
    expect(cardModel(eagles, "NFL", scores(), undefined, NOW)).toBeNull();
    expect(cardModel(null, "NFL", scores(), RECAP, NOW)).toBeNull();
  });

  it("the picture's description (alt text) says what the picture says", () => {
    const { alt } = model();
    for (const part of [
      "Philadelphia Eagles",
      "WIN 27–20 vs DAL, Sun, Dec 6",
      "Won 3 straight",
      "This season: 10-4",
      "AI-written recap",
      "Not affiliated with any team or league",
      "bandwagon.news",
    ])
      expect(alt).toContain(part);
  });

  it("falls back to a neutral color for a team with no usable colors", () => {
    const m = model({ team: { ...eagles, color: undefined, accent: "nonsense" } });
    expect(m.color).toBe("#3a4450");
    expect(m.accent).toBe("#ffffff");
  });
});

describe("cardFileName", () => {
  it("is a plain slug of the team name, nothing else", () => {
    expect(cardFileName(eagles)).toBe("bandwagon-eagles.png");
    expect(cardFileName({ name: "Atlético Madrid" })).toBe("bandwagon-atletico-madrid.png");
    expect(cardFileName({ name: "49ers" })).toBe("bandwagon-49ers.png");
    expect(cardFileName({ name: "../../etc/passwd" })).toBe("bandwagon-etc-passwd.png");
    expect(cardFileName({ name: "巨人" })).toBe("bandwagon-team.png");
    expect(cardFileName(null)).toBe("bandwagon-team.png");
  });
});

describe("drawing: every line of text is readable on what is behind it", () => {
  const TEAM_COLORS = [
    ...Object.values(LEGACY_TEAMS)
      .flat()
      .map(t => [t.color, t.accent]),
    ["#ffffff", "#cc0000"],
    ["#ffff00", "#000000"],
    ["#fdb927", "#1d428a"],
    ["#000000", "#ffffff"],
    ["#3a4450", "#ffffff"],
    ["#99c5ea", "#000000"],
    ["#00ffff", "#ff00ff"],
  ];

  for (const [color, accent] of TEAM_COLORS) {
    it(`${color} / ${accent}`, () => {
      const { texts, behind } = draw(model({ team: { ...eagles, color, accent } }));
      expect(texts.length).toBeGreaterThan(8);
      for (const t of texts) {
        const px = t.align === "center" ? t.x : t.align === "right" ? t.x - 20 : t.x + 20;
        const bg = behind(px, t.y - sizeOf(t) * 0.3);
        expect(bg, t.s).not.toBeNull();
        expect(ratio(rgb(t.color), bg), `"${t.s}" ${t.color}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  // The letters were drawn at the bare 4.5:1 minimum, which read as dim grey on dark teal ("PHI" on #004c54).
  // They now get 7:1, or the best black or white can do on a mid-tone color (never under 4.58:1).
  it("badge letters reach 7:1 on every team color, or the best black or white can do", () => {
    const short = [];
    for (const [color, accent] of TEAM_COLORS) {
      const letters = draw(model({ team: { ...eagles, color, accent } })).texts.find(t => t.s === "PHI");
      const best = Math.max(ratio(rgb("#ffffff"), rgb(color)), ratio(rgb("#000000"), rgb(color)));
      const got = ratio(rgb(letters.color), rgb(color));
      if (got < Math.min(7, best) - 0.001) short.push(`${color}/${accent}: ${got.toFixed(2)}`);
    }
    expect(short).toEqual([]);
  });

  it("PHI on dark teal is no longer dim grey", () => {
    const letters = draw(model()).texts.find(t => t.s === "PHI");
    expect(ratio(rgb(letters.color), rgb("#004c54"))).toBeGreaterThanOrEqual(7);
  });

  it("the team-color band is strong for dark colors and fainter for light ones", () => {
    expect(parseInt(bandAlpha("#004c54"), 16)).toBe(0xaa);
    expect(parseInt(bandAlpha("#ffffff"), 16)).toBeLessThan(0x66);
    expect(bandAlpha("nonsense")).toBe("00");
  });
});

describe("drawing: layout", () => {
  it("every line stays inside the picture and above the footer", () => {
    const f = draw(model());
    for (const t of f.texts) {
      const w = widthOf(t);
      const [left, right] =
        t.align === "center" ? [t.x - w / 2, t.x + w / 2] : t.align === "right" ? [t.x - w, t.x] : [t.x, t.x + w];
      expect(left, t.s).toBeGreaterThanOrEqual(0);
      expect(right, t.s).toBeLessThanOrEqual(CARD_W);
      expect(t.y, t.s).toBeLessThan(CARD_H);
    }
  });

  it("a very long recap and a very long name still fit; the recap ends with '…' instead of overflowing", () => {
    const long = "The Eagles kept the ball moving all night and nobody could stop them. ".repeat(40);
    const m = cardModel(
      { ...eagles, full: "Wolverhampton Wanderers Football Club Limited" },
      "NFL",
      scores(),
      long,
      NOW,
    );
    const { texts } = draw(m);
    const recapLines = texts.filter(t => t.font.includes("400 ") && t.color === C.cream);
    expect(recapLines.length).toBeGreaterThan(3);
    expect(recapLines.at(-1).s.endsWith("…")).toBe(true);
    expect(Math.max(...recapLines.map(t => t.y))).toBeLessThan(1170);
    const name = texts.find(t => t.s.startsWith("Wolverhampton"));
    expect(name.s.endsWith("…")).toBe(true);
    expect(name.x + widthOf(name)).toBeLessThanOrEqual(CARD_W - 72);
  });

  it("a normal recap is drawn whole, with no '…'", () => {
    const text = draw(model())
      .texts.map(t => t.s)
      .join(" ");
    expect(text).toContain("They have now won three in a row.");
    expect(text).not.toContain("…");
  });

  it("is built on the card surface with the footer on the darkest one", () => {
    const { rects } = draw(model());
    expect(rects[0]).toMatchObject({ x: 0, y: 0, w: CARD_W, h: CARD_H, color: C.bgCard });
    expect(rects.find(r => r.y === 1170).color).toBe(C.bgDeep);
  });
});

describe("nothing personal gets into the picture or what is shared with it", () => {
  it("never reads saved data, and none of it shows up even when it's there", async () => {
    localStorage.setItem(
      "bandwagon_v1",
      JSON.stringify({
        v: 2,
        groups: ["NFL", "NBA"],
        picks: [eagles, { sport: "NBA", id: "2", name: "Celtics", full: "Boston Celtics" }],
        streak: 4817,
        lastCheckIn: "2026-11-30",
      }),
    );
    const read = vi.spyOn(Storage.prototype, "getItem");
    const m = model();
    const { texts } = draw(m);
    const doc = { createElement: () => canvasStub() };
    const built = await buildShareCard(m, eagles, { doc, fonts: { load: async () => {} } });
    const item = recapShare(eagles, "NFL", scores().lastGame, RECAP);
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();

    const everything = JSON.stringify([
      texts.map(t => t.s),
      m,
      built.alt,
      built.file.name,
      item.title,
      item.text,
      SITE_URL,
    ]);
    for (const secret of ["4817", "2026-11-30", "Celtics", "Boston", "bandwagon_v1", "lastCheckIn", "streak"])
      expect(everything, secret).not.toContain(secret);
    expect(built.file.name).toBe("bandwagon-eagles.png");
  });

  it("the shared link is the plain site address", () => {
    expect(SITE_URL).toBe("https://www.bandwagon.news");
  });
});

// A canvas stand-in that "draws" and returns a real (tiny) PNG data URL
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const canvasStub = (over = {}) => ({
  width: 0,
  height: 0,
  getContext: () => fakeContext().ctx,
  toDataURL: () => PNG,
  ...over,
});

describe("buildShareCard", () => {
  const fonts = { load: async () => {} };

  it("returns a preview address, a png file with the plain name, and the alt text", async () => {
    let made;
    const doc = {
      createElement: tag => {
        made = canvasStub();
        return tag === "canvas" ? made : null;
      },
    };
    const built = await buildShareCard(model(), eagles, { doc, fonts });
    expect(made.width).toBe(CARD_W);
    expect(made.height).toBe(CARD_H);
    expect(built.dataUrl).toBe(PNG);
    expect(built.file).toBeInstanceOf(File);
    expect(built.file.name).toBe("bandwagon-eagles.png");
    expect(built.file.type).toBe("image/png");
    expect(built.file.size).toBeGreaterThan(20);
    expect(built.alt).toContain("Philadelphia Eagles");
  });

  it("fails (so the caller falls back to text) when there is no canvas or the picture is empty", async () => {
    const none = { createElement: () => canvasStub({ getContext: () => null }) };
    await expect(buildShareCard(model(), eagles, { doc: none, fonts })).rejects.toThrow();
    const empty = { createElement: () => canvasStub({ toDataURL: () => "data:," }) };
    await expect(buildShareCard(model(), eagles, { doc: empty, fonts })).rejects.toThrow();
  });

  it("draws anyway when fonts can't load (offline) or take too long", async () => {
    const doc = { createElement: () => canvasStub() };
    await expect(
      buildShareCard(model(), eagles, { doc, fonts: { load: async () => Promise.reject(new Error("offline")) } }),
    ).resolves.toBeTruthy();
    vi.useFakeTimers();
    const slow = buildShareCard(model(), eagles, { doc, fonts: { load: () => new Promise(() => {}) } });
    await vi.advanceTimersByTimeAsync(2100);
    await expect(slow).resolves.toBeTruthy();
    vi.useRealTimers();
  });
});

// ── A recap with a wrong score is left off the picture ───────────────────
describe("cardModel: recap score guard", () => {
  // The live Eagles case: 39-38 win over Dallas, 38-39 loss at Arizona (team score first), 4-8 on the season
  const dal = game("d", 1, "W", { teamScore: 39, oppScore: 38, opponent: "Dallas Cowboys", oppAbbr: "DAL" });
  const ari = game("a", 6, "L", {
    teamScore: 38,
    oppScore: 39,
    homeAway: "away",
    opponent: "Arizona Cardinals",
    oppAbbr: "ARI",
  });
  const live = scores([dal, ari], { record: "4-8", recordLabel: "Season overall" });
  const BAD =
    "The Eagles had a wild 39-38 win against the Dallas Cowboys recently, but then dropped a tight 39-38 heartbreaker to the Arizona Cardinals. They are 4-8 season overall.";
  const GOOD =
    "The Eagles had a wild 39-38 win against the Dallas Cowboys recently, but then lost 38-39 at the Arizona Cardinals. They are 4-8 season overall.";
  const build = recap => cardModel(eagles, "NFL", live, recap, NOW);

  it("drops the recap but keeps the result, run, record and the affiliation notice", () => {
    const m = build(BAD);
    expect(m.recapDropped).toBe(true);
    expect(m.recap).toBe("");
    expect(m.result).toMatchObject({ word: "LOSS", line: "38–39 @ ARI" });
    expect(m.run).toBe("Lost last game");
    expect(m.record).toBe("Season overall: 4-8");
    expect(m.notice).toBe("Not affiliated with any team or league");
    expect(m.alt).not.toContain("Recap:");
    expect(m.alt).not.toContain("AI-written");
  });

  it("keeps a recap whose scores are team-first and match, and a record like 4-8", () => {
    const m = build(GOOD);
    expect(m.recapDropped).toBe(false);
    expect(m.recap).toBe(GOOD);
    expect(m.notice).toBe("AI-written recap · Not affiliated with any team or league");
  });

  it("draws no 'WHAT YOU MISSED' heading or recap, and centers what is left (no big gap)", () => {
    const { texts } = draw(build(BAD));
    const all = texts.map(t => t.s);
    expect(all).not.toContain("WHAT YOU MISSED");
    expect(all.some(s => /heartbreaker|AI-written/.test(s))).toBe(false);
    expect(all).toContain("Not affiliated with any team or league");
    const word = texts.find(t => t.s === "LOSS");
    const record = texts.find(t => t.s.startsWith("Season overall"));
    // the block sits in the middle of the space between the team band (y 310) and the footer (y 1170)
    const top = word.y - 110;
    const bottom = record.y + 10;
    expect(top - 310).toBeGreaterThan(100);
    expect(Math.abs(top - 310 - (1170 - bottom))).toBeLessThan(40);
  });

  it("with a good recap the heading and recap are drawn as before", () => {
    const all = draw(build(GOOD)).texts.map(t => t.s);
    expect(all).toContain("WHAT YOU MISSED");
  });
});

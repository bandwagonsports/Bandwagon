// ─── Worn All-Star Palette + shared styles ─────────────────────────────────
export const C = {
  bg: "#1D2329",
  bgCard: "#232B33",
  bgDeep: "#181E24",
  cream: "#F4E8C1",
  tan: "#D2B48C",
  red: "#DD2F52", // backgrounds, dots, borders (a hair darker so white text on it passes WCAG AA)
  blue: "#6C8EAD", // backgrounds, dots, borders
  redText: "#EC7B92", // red/blue used as TEXT: lightened just enough for 4.5:1 contrast
  blueText: "#92ABC2",
  gold: "#F5C842",
  green: "#4ade80",
  midnight: "#1D2329",
  dusty: "#C9D6DF",
};

export const BODY_FONT = "'Barlow',sans-serif";
export const HEAD_FONT = "'Barlow Condensed',sans-serif";

export const GRAIN = `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.03'/%3E%3C/svg%3E")`;

export function ratingColor(r) {
  if (!r) return C.dusty;
  if (r[0] === "A") return C.green;
  if (r[0] === "B") return C.blueText;
  if (r[0] === "C") return C.gold;
  return C.redText;
}

// ─── Contrast helpers (WCAG AA = 4.5:1 for normal text) ───────────────────
function hexRgb(h) {
  h = h.replace("#", "");
  if (h.length === 3)
    h = h
      .split("")
      .map(c => c + c)
      .join("");
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}
function luminance(h) {
  const [r, g, b] = hexRgb(h).map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function mixHex(a, b, t) {
  const A = hexRgb(a),
    B = hexRgb(b);
  return (
    "#" +
    A.map((v, i) =>
      Math.round(v + (B[i] - v) * t)
        .toString(16)
        .padStart(2, "0"),
    ).join("")
  );
}
// Team accent text on the team color: keeps the accent when it's readable, otherwise nudges it
// lighter or darker (whichever needs the smaller change) until it reaches 4.5:1 (or `min`).
const readableCache = {};
export function readableOn(bg, fg, min = 4.5) {
  const k = bg + fg + min;
  if (readableCache[k]) return readableCache[k];
  let best = fg;
  if (contrast(fg, bg) < min) {
    best = null;
    for (let t = 0.05; t <= 1.0001 && !best; t += 0.05) {
      for (const target of ["#ffffff", "#000000"]) {
        const c = mixHex(fg, target, t);
        if (contrast(c, bg) >= min) {
          best = c;
          break;
        }
      }
    }
    best = best || (contrast("#ffffff", bg) > contrast("#000000", bg) ? "#ffffff" : "#000000");
  }
  return (readableCache[k] = best);
}

// Letters on a team badge (the in-app circle and the share picture). Small bold letters on a saturated team color
// looked dim at the bare 4.5:1 minimum, so these aim for 7:1. A mid-tone badge color can't reach 7:1 with either
// white or black; there the best of the two is used, which is never under 4.58:1.
export const BADGE_MIN = 7;
export const badgeLetters = (bg, accent) => readableOn(bg, accent, BADGE_MIN);

// The red "WHAT YOU MISSED" pill background: red at 20% over the card, as a solid color. (It used to be
// translucent, so it picked up the team color behind it and its text, at 4.6:1 on a plain card, dropped
// below 4.5:1 on almost any team color.)
export const RED_PILL_BG = mixHex(C.bgCard, C.red, 0x33 / 255);

// How much of a team's color to wash behind the "What You Missed" title, as a hex alpha ("66" is 40%).
// The score line sits on the left, where the wash is strongest, so a light team color (gold, white) gets a
// fainter wash until the line stays at 4.5:1. "00" means none (also for a color we can't read).
const WASH_STEPS = ["66", "55", "44", "33", "22", "11"];
const isHex6 = c => /^#[0-9a-f]{6}$/i.test(String(c));
// Each check is a color that has to stay visible on the wash: `min` is the contrast it needs, and `reach`
// how much of the wash is left where it actually sits (1 = at its strongest point).
const STRIP_CHECKS = [{ fg: C.dusty, min: 4.5, reach: 1 }];
export function washFor(color, { base = C.bgCard, steps = WASH_STEPS, checks = STRIP_CHECKS } = {}) {
  if (!isHex6(color)) return "00";
  const passes = a =>
    checks.every(({ fg, min, reach }) => contrast(fg, mixHex(base, color, (parseInt(a, 16) / 255) * reach)) >= min);
  return steps.find(passes) || "00";
}

// The header's team tint is strongest in its top-left corner; the team circles and names sit well down the
// gradient. Measured in Chromium at widths 320-430px with and without a notch, the names get at most 39% of
// the starting strength and the top of a circle's gold ring 65% (both 430px wide, no notch). The numbers
// below leave a little room for the grain overlay. Measure again if the header's height or gradient changes.
const HEADER_CHECKS = [
  { fg: C.dusty, min: 4.5, reach: 0.42 }, // team names
  { fg: C.gold, min: 4.5, reach: 0.42 }, // the selected team's name
  { fg: C.gold, min: 3, reach: 0.67 }, // selected and keyboard focus rings
];
const HEADER_STEPS = ["cc", "bb", "aa", "99", "88", "77", ...WASH_STEPS];
export const headerWashFor = color => washFor(color, { base: C.bg, steps: HEADER_STEPS, checks: HEADER_CHECKS });

// A color with a visible hue: not black, white or a grey (including the "#3a4450" used when ESPN sends none)
function hasHue(c) {
  if (!isHex6(c)) return false;
  const rgb = hexRgb(c);
  const max = Math.max(...rgb);
  const spread = max - Math.min(...rgb);
  return spread >= 20 && spread / max >= 0.3;
}

// A team's decorative accent (card stripe, header line, card border): its main color if that has a hue,
// otherwise its alternate, lightened until it shows up on the dark surfaces (3:1). Neutral if neither does.
export function teamAccent(color, alternate) {
  const hue = [color, alternate].find(hasHue);
  return hue ? readableOn(C.bgCard, hue, 3) : C.dusty;
}

// ─── CSS ──────────────────────────────────────────────────────────────────
export const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
::-webkit-scrollbar{display:none}
html{scroll-padding-bottom:calc(72px + env(safe-area-inset-bottom))}
body{background:${C.bg}}
button{font:inherit;color:inherit}
button:focus{outline:none}
main[tabindex="-1"]:focus{outline:none}
button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid ${C.gold};outline-offset:2px}
input::placeholder{color:${C.dusty};opacity:.8}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.blk{display:block}
.card{background:${C.bgCard};border-radius:14px;overflow:hidden;position:relative}
.card::after{content:'';position:absolute;inset:0;background:${GRAIN};pointer-events:none;border-radius:14px}
.pill{display:inline-block;padding:3px 10px;border-radius:100px;font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;font-family:${BODY_FONT}}
.chip{display:block;width:100%;padding:12px;border-radius:12px;cursor:pointer;text-align:center;border:2px solid ${C.dusty}33;background:${C.bgCard};transition:all .2s;position:relative;overflow:hidden;font-family:${HEAD_FONT}}
.chip::after{content:'';position:absolute;inset:0;background:${GRAIN};pointer-events:none}
.trow{display:flex;width:100%;text-align:left;align-items:center;padding:13px 14px;border-radius:12px;cursor:pointer;border:2px solid ${C.dusty}33;background:${C.bgCard};margin-bottom:8px;transition:all .2s;position:relative;overflow:hidden;font-family:${HEAD_FONT}}
.trow::after{content:'';position:absolute;inset:0;background:${GRAIN};pointer-events:none}
.cal-cell{width:100%;aspect-ratio:1;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:8px;cursor:pointer;padding:0}
.icon-btn{display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:22px;border:1px solid ${C.dusty}44;background:${C.bgCard};color:${C.cream};cursor:pointer;flex-shrink:0}
.av-btn{display:flex;flex-direction:column;align-items:center;gap:5px;background:none;border:none;cursor:pointer;flex-shrink:0;width:62px;padding:2px 0;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;touch-action:pan-x}
.av{display:flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:50%;font-size:12px;font-weight:900;font-family:${HEAD_FONT};transition:box-shadow .2s}
.av-label{font-size:12px;font-weight:700;font-family:${BODY_FONT};max-width:62px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bottom-nav{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:100%;max-width:430px;display:flex;background:${C.bgDeep};border-top:1px solid ${C.dusty}22;z-index:30;padding-bottom:env(safe-area-inset-bottom)}
.bn-btn{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;padding:9px 2px 8px;border:none;background:transparent;cursor:pointer;font-family:${BODY_FONT};font-size:11px;font-weight:700;letter-spacing:.2px}
.tcard{display:block;width:100%;text-align:left;border:1px solid ${C.dusty}22;cursor:pointer;padding:14px 15px;color:${C.cream};font-family:${HEAD_FONT}}
.text-btn{background:none;border:none;cursor:pointer;font-family:${BODY_FONT}}
.share-btn{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;color:${C.gold};padding:6px 4px;min-height:32px}
.backdrop{position:fixed;inset:0;z-index:90;background:#0008}
.sheet{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:100%;max-width:430px;max-height:88vh;overflow-y:auto;z-index:100;background:${C.bgCard};border-radius:18px 18px 0 0;border:1px solid ${C.dusty}33;padding:18px 18px calc(24px + env(safe-area-inset-bottom));box-shadow:0 -8px 40px #000c;animation:su .25s ease}
.sheet.share-sheet{display:flex;flex-direction:column;overflow:hidden;padding-bottom:0;max-height:88vh;max-height:min(88vh,88dvh)}
.share-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain}
.share-foot{flex:none;padding:10px 0 calc(16px + env(safe-area-inset-bottom));background:${C.bgCard}}
.sheet h3{font-size:11px;font-weight:800;color:${C.dusty};letter-spacing:1px;margin:20px 0 8px;font-family:${BODY_FONT}}
.sheet p{font-size:13px;line-height:1.55;color:${C.dusty};font-family:${BODY_FONT}}
.sheet a{color:${C.gold}}
.btn{min-height:44px;padding:11px 16px;border-radius:11px;border:none;cursor:pointer;font-family:${HEAD_FONT};font-size:15px;font-weight:800}
.toast-region{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(78px + env(safe-area-inset-bottom));z-index:120;width:calc(100% - 32px);max-width:398px;pointer-events:none}
.toast{display:flex;align-items:center;gap:6px;pointer-events:auto;background:#2a2100;border:1px solid ${C.gold}88;color:${C.gold};padding:4px 4px 4px 14px;border-radius:12px;font-weight:800;font-size:16px;text-align:center;box-shadow:0 6px 30px #000c;animation:su .3s ease}
.toast .toast-text{flex:1;padding:8px 0}
.toast-btn{display:flex;align-items:center;justify-content:center;flex-shrink:0;width:44px;height:44px;border:none;border-radius:9px;background:none;color:${C.gold};cursor:pointer}
.toast-action{width:auto;min-width:44px;padding:0 8px;font-weight:800;text-decoration:underline}
html:has(.toast){scroll-padding-bottom:calc(160px + env(safe-area-inset-bottom))}
.install{background:${C.bgCard};border:1px solid ${C.gold}88;border-radius:14px;padding:14px;margin-top:16px;font-family:${BODY_FONT}}
.install h2{font-family:${HEAD_FONT};font-size:17px;font-weight:800;color:${C.cream};margin-bottom:4px}
.install p{font-size:13px;line-height:1.55;color:${C.dusty}}
.install-actions{display:flex;gap:10px;margin-top:12px}
.install-actions .btn{flex:1}
body:has([role="dialog"][aria-modal="true"]) .install{display:none}
.footer{padding:22px 20px 28px;border-top:1px solid ${C.dusty}22;text-align:center;font-family:${BODY_FONT};font-size:11px;line-height:1.6;color:${C.dusty}}
.footer nav{display:flex;justify-content:center;gap:18px;margin-top:8px}
.footer a{color:${C.cream};text-decoration:underline;text-underline-offset:2px;font-size:12px}
.ai{animation:su .3s ease forwards;opacity:0}
@keyframes su{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
.sheet,.toast{animation-name:fu}
@keyframes fu{from{opacity:0}to{opacity:1}}
.bump{animation:bmp .5s ease}
@keyframes bmp{0%{transform:scale(1)}40%{transform:scale(1.3)}100%{transform:scale(1)}}
.pulse{animation:pl 1.5s ease-in-out infinite}
@keyframes pl{0%,100%{opacity:1}50%{opacity:0.4}}
.spin{animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.pop{animation:pop .18s ease-out}
@keyframes pop{0%{transform:scale(1)}50%{transform:scale(1.12)}100%{transform:scale(1)}}
.reveal{animation:fu .25s ease-out}
.xfade{display:inline-grid}
.xfade>span{grid-area:1/1;opacity:0;transition:opacity .15s ease}
.xfade>.on{opacity:1}
@media (prefers-reduced-motion: reduce){
  *,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;animation-delay:0s!important;transition-duration:.01ms!important;scroll-behavior:auto!important}
  .ai{animation:fu .15s ease forwards!important}
  .sheet,.toast{animation:fu .15s ease!important}
  .chip,.trow{transition:color .15s ease,background-color .15s ease,border-color .15s ease!important}
  .av{transition:box-shadow .15s ease!important}
  .bump{animation:fu .2s ease!important}
  .pulse,.spin{animation:none!important}
  .pop{animation:fu .15s ease!important}
  .reveal{animation:fu .15s ease!important}
  .xfade>span{transition:opacity .15s ease!important}
}
`;

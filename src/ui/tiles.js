// Tile faces as generated inline SVG (no image assets). viewBox 30×40.
//
// Layouts and colours follow the standard Chinese/Taiwanese 144-tile set:
//   萬  blue-black numeral over a red 萬.
//   筒  1 = large ornamental coin (green rim, blue petals, red heart);
//       2 green/blue · 3 blue/red/green diagonal · 4 blue&green on opposite
//       corners · 5 = 4 + red centre · 6 two green over four red ·
//       7 three green diagonal over four red · 8 all blue · 9 rows blue/red/green.
//   條  1 = bird (green body, red crest/accents) · 5 red centre stick ·
//       7 red top stick · 8 "M over W" (inner sticks angled) · 9 red centre column;
//       other sticks green (4條 green/blue on opposite corners).
//   Winds blue-black, 中 red, 發 green, 白 blue double frame.

import { numChar, honorChar, flowerChar } from '../core/tiles.js';

const cache = new Map();

const RED = '#c8241d', RED_D = '#7d120d';
const GRN = '#17803d', GRN_D = '#0b4a22';
const BLU = '#1d4aa8', BLU_D = '#102c6a';
const INK = '#1a2560';   // blue-black ink for numerals / winds
const FACE = '#fbf6e7';
const DARK = { [RED]: RED_D, [GRN]: GRN_D, [BLU]: BLU_D };

// ---------- 筒 ----------
// Pattern space 30×40 (shrunk later to make room for the corner index).
const r_ = RED, g_ = GRN, b_ = BLU;
const DOTS = {
  2: [[15, 10.5, g_], [15, 29.5, b_]],
  3: [[8, 8.5, b_], [15, 20, r_], [22, 31.5, g_]],
  4: [[8.5, 10.5, b_], [21.5, 10.5, g_], [8.5, 29.5, g_], [21.5, 29.5, b_]],
  5: [[7.5, 8, b_], [22.5, 8, g_], [15, 20, r_], [7.5, 32, g_], [22.5, 32, b_]],
  6: [[9, 6.5, g_], [21, 6.5, g_], [9, 22, r_], [21, 22, r_], [9, 33.5, r_], [21, 33.5, r_]],
  7: [[7, 6.5, g_], [15, 10, g_], [23, 13.5, g_], [9, 24.5, r_], [21, 24.5, r_], [9, 34.5, r_], [21, 34.5, r_]],
  8: [[9, 5, b_], [21, 5, b_], [9, 15, b_], [21, 15, b_], [9, 25, b_], [21, 25, b_], [9, 35, b_], [21, 35, b_]],
  9: [[5.5, 8, b_], [15, 8, b_], [24.5, 8, b_], [5.5, 20.5, r_], [15, 20.5, r_], [24.5, 20.5, r_],
      [5.5, 33, g_], [15, 33, g_], [24.5, 33, g_]],
};
const DOT_R = { 2: 7.6, 3: 6.2, 4: 6.2, 5: 5.6, 6: 5.4, 7: 4.3, 8: 4.6, 9: 4.6 };

// One coin: coloured disc, face-coloured ring, coloured heart.
const coin = (x, y, r, c) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>` +
  `<circle cx="${x}" cy="${y}" r="${(r * 0.66).toFixed(2)}" fill="${FACE}"/>` +
  `<circle cx="${x}" cy="${y}" r="${(r * 0.42).toFixed(2)}" fill="${c}"/>`;

function oneDot() {
  const cx = 15, cy = 20;
  let s = `<circle cx="${cx}" cy="${cy}" r="14" fill="${GRN}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="11.6" fill="${FACE}"/>`;
  // ring of blue petals
  for (let k = 0; k < 12; k++) {
    const a = (k * 30 * Math.PI) / 180;
    const x = (cx + Math.sin(a) * 8.9).toFixed(2), y = (cy - Math.cos(a) * 8.9).toFixed(2);
    s += `<ellipse cx="${x}" cy="${y}" rx="1.7" ry="2.5" fill="${BLU}" transform="rotate(${k * 30} ${x} ${y})"/>`;
  }
  s += `<circle cx="${cx}" cy="${cy}" r="6" fill="${RED}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="3.6" fill="${FACE}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="2.2" fill="${RED}"/>`;
  return s;
}

function dots(n) {
  if (n === 1) return oneDot();
  const r = DOT_R[n];
  return DOTS[n].map(([x, y, c]) => coin(x, y, r, c)).join('');
}

// ---------- 條 ----------
// A bamboo stick centred on (x, y), length h, optional tilt in degrees:
// body, darker joints at both ends and the middle, a pale pith line.
function stick(x, y, h, c, rot = 0) {
  const d = DARK[c], hh = h / 2;
  const tf = rot ? ` transform="rotate(${rot} ${x} ${y})"` : '';
  return `<g${tf}>` +
    `<rect x="${x - 2.5}" y="${y - hh}" width="5" height="${h}" rx="2.2" fill="${c}"/>` +
    `<path d="M${x - 0.6} ${y - hh + 2.4}V${y - 1.6}M${x - 0.6} ${y + 1.6}V${y + hh - 2.4}" stroke="${FACE}" stroke-width="1.1" stroke-linecap="round" opacity=".75"/>` +
    `<rect x="${x - 3}" y="${y - 1}" width="6" height="2" rx=".8" fill="${d}"/>` +
    `<rect x="${x - 2.8}" y="${y - hh}" width="5.6" height="1.6" rx=".8" fill="${d}"/>` +
    `<rect x="${x - 2.8}" y="${y + hh - 1.6}" width="5.6" height="1.6" rx=".8" fill="${d}"/>` +
    `</g>`;
}

const G = GRN, B = BLU, R = RED;
// [x, y, colour, tilt]
const STICKS = {
  2: [[15, 10.5, G], [15, 29.5, G]],
  3: [[15, 10.5, G], [8.5, 29.5, G], [21.5, 29.5, G]],
  4: [[8.5, 10.5, G], [21.5, 10.5, B], [8.5, 29.5, B], [21.5, 29.5, G]],
  5: [[6, 10.5, G], [24, 10.5, G], [15, 20, R], [6, 29.5, G], [24, 29.5, G]],
  6: [[6, 10.5, G], [15, 10.5, G], [24, 10.5, G], [6, 29.5, G], [15, 29.5, G], [24, 29.5, G]],
  7: [[15, 6, R], [6, 20.5, G], [15, 20.5, G], [24, 20.5, G], [6, 33.5, G], [15, 33.5, G], [24, 33.5, G]],
  // 8條: top group "M" (inner pair leans in toward the bottom), bottom group "W"
  // (mirror image: inner pair leans in toward the top) — together an X in the middle.
  8: [[3.6, 11.5, G], [10.8, 11.5, G, -20], [19.2, 11.5, G, 20], [26.4, 11.5, G],
      [3.6, 29.5, G], [10.8, 29.5, G, 20], [19.2, 29.5, G, -20], [26.4, 29.5, G]],
  9: [[6, 7, G], [15, 7, R], [24, 7, G], [6, 20, G], [15, 20, R], [24, 20, G],
      [6, 33, G], [15, 33, R], [24, 33, G]],
};
const STICK_H = { 2: 16, 3: 16, 4: 16, 5: 16, 6: 16, 7: 11, 8: 15, 9: 11.5 };

// 1條: a perched bird (green body, red crest/breast, fanned tail).
const BIRD =
  // tail feathers fanning down-right, with eye-spots
  `<path d="M16 25 Q25 27 28 36 Q21 33 16 28Z" fill="${GRN}"/>` +
  `<path d="M15 26 Q19 33 18 39 Q13 34 13.5 27Z" fill="${BLU}"/>` +
  `<path d="M17 23 Q26 20 29 27 Q22 27 17 26Z" fill="${BLU}"/>` +
  `<circle cx="25.6" cy="33.4" r="2.1" fill="${RED}"/><circle cx="25.6" cy="33.4" r="1" fill="${FACE}"/>` +
  `<circle cx="16.8" cy="35.6" r="1.9" fill="${RED}"/><circle cx="16.8" cy="35.6" r=".9" fill="${FACE}"/>` +
  `<circle cx="26.4" cy="25.6" r="1.9" fill="${RED}"/><circle cx="26.4" cy="25.6" r=".9" fill="${FACE}"/>` +
  // legs
  `<path d="M11 29 L9.5 36 M14 29.5 L14 36 M7.5 36 H11.5 M12 36 H16" stroke="${RED}" stroke-width="1.5" stroke-linecap="round"/>` +
  // body + breast
  `<path d="M9 12 Q4 19 7 26 Q11 31 17 28 Q21 25 18 19 Q15 14 13 11Z" fill="${GRN}"/>` +
  `<path d="M8.6 15 Q5.6 20 7.8 25 Q9.6 27 11 26 Q8.6 21 10.4 15Z" fill="${RED}"/>` +
  // wing
  `<path d="M12.5 17 Q19 18 19.5 25 Q15 26 12 22Z" fill="${GRN_D}"/>` +
  `<path d="M13.5 19.5 Q17 20.5 17.6 24" stroke="${FACE}" stroke-width=".9" fill="none" opacity=".7"/>` +
  // head, beak, eye, crest
  `<circle cx="10.6" cy="9.6" r="3.8" fill="${GRN}"/>` +
  `<path d="M7.2 8.6 L3 10.2 L7.2 11.2Z" fill="#d98a1c"/>` +
  `<circle cx="9.7" cy="8.9" r="1.15" fill="${FACE}"/><circle cx="9.5" cy="8.9" r=".6" fill="#111"/>` +
  `<path d="M10.5 5.9 L9 2.4 M12 6.1 L12.6 2.2 M13.3 6.9 L15.6 3.6" stroke="${RED}" stroke-width="1.2" stroke-linecap="round"/>` +
  `<circle cx="9" cy="2.4" r="1.2" fill="${RED}"/><circle cx="12.6" cy="2.2" r="1.2" fill="${RED}"/><circle cx="15.6" cy="3.6" r="1.2" fill="${RED}"/>`;

function sticks(n) {
  if (n === 1) return BIRD;
  const h = STICK_H[n];
  return STICKS[n].map(([x, y, c, rot]) => stick(x, y, h, c, rot)).join('');
}

// ---------- text faces ----------
const FONT = `font-family="'Noto Serif TC','Noto Sans TC','PingFang TC','Microsoft JhengHei',serif"`;
const text = (s, x, y, size, color, weight = 800) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" text-anchor="middle" ${FONT}>${s}</text>`;

// Corner index for 筒/條 (and flowers) so 6 vs 8 etc. read at a glance on a phone.
const corner = (n, color) =>
  `<text x="3.6" y="8.6" font-size="10.5" font-weight="800" fill="${color}" text-anchor="middle" font-family="system-ui,sans-serif">${n}</text>`;

function face(t) {
  // Pattern shrunk toward the bottom-right so the corner index never covers it.
  const shrink = (g) => `<g transform="translate(4.2 5.6) scale(.86)">${g}</g>`;
  if (t >= 9 && t < 18) return shrink(dots(t - 8)) + corner(t - 8, BLU_D);
  if (t >= 18 && t < 27) return shrink(sticks(t - 17)) + corner(t - 17, GRN_D);
  if (t < 9) return text(numChar(t), 15, 17, 15, INK) + text('萬', 15, 37.5, 17, RED);
  if (t < 31) return text(honorChar(t), 15, 28.5, 22, INK, 900);
  if (t === 31) return text('中', 15, 28.5, 24, RED, 900);
  if (t === 32) return text('發', 15, 28.5, 23, GRN, 900);
  if (t === 33) {
    return '<rect x="4.5" y="5" width="21" height="30" rx="2.2" fill="none" stroke="' + BLU + '" stroke-width="2.4"/>' +
      '<rect x="8.3" y="8.8" width="13.4" height="22.4" rx="1" fill="none" stroke="' + BLU + '" stroke-width="1.4"/>';
  }
  // Flowers: seasons 春夏秋冬 (red) and plants 梅蘭竹菊 (green), number 1–4 in the
  // corner, a small blossom / leaf mark so they never read as honour tiles.
  const k = t - 34;
  const season = k < 4;
  const col = season ? RED : GRN;
  const mark = season
    ? `<g fill="${RED}">${[0, 72, 144, 216, 288].map((a) =>
      `<circle cx="${(24.5 + Math.sin(a * Math.PI / 180) * 1.9).toFixed(2)}" cy="${(5.2 - Math.cos(a * Math.PI / 180) * 1.9).toFixed(2)}" r="1.5"/>`).join('')}` +
      `<circle cx="24.5" cy="5.2" r="1.1" fill="#f2c14e"/></g>`
    : `<path d="M20.5 8.5 Q22 2 28 2 Q27 8 20.5 8.5Z" fill="${GRN}"/><path d="M21 8 L26 3.2" stroke="${FACE}" stroke-width=".8"/>`;
  return text(flowerChar(t), 15, 32, 20, col, 900) + mark + corner((k % 4) + 1, season ? BLU_D : RED_D);
}

export function tileSVG(t) {
  let s = cache.get(t);
  if (!s) {
    s = `<svg viewBox="0 0 30 40" aria-hidden="true">${face(t)}</svg>`;
    cache.set(t, s);
  }
  return s;
}

// HTML for a tile. opts: { size: 'hand'|'small'|'river', back, cls, attrs, label }
export function tileHTML(t, { cls = '', back = false, attrs = '', label = '' } = {}) {
  if (back) return `<span class="tile back ${cls}" ${attrs}></span>`;
  return `<span class="tile ${cls}" ${attrs} role="img" aria-label="${label}">${tileSVG(t)}</span>`;
}

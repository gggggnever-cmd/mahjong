// Tile kinds as integers:
//   0–8 萬 (m), 9–17 筒 (p), 18–26 條 (s),
//   27–30 東南西北, 31–33 中發白, 34–41 flowers 春夏秋冬梅蘭竹菊.
// Kinds 0–33 come 4 copies each; each flower is unique. 144 tiles total.

export const KINDS = 34;
export const EAST = 27;
export const RED = 31;

export const isFlower = (t) => t >= 34;
export const isHonor = (t) => t >= 27 && t < 34;
export const isWind = (t) => t >= 27 && t <= 30;
export const isDragon = (t) => t >= 31 && t <= 33;
export const isSuited = (t) => t < 27;
export const suitOf = (t) => (t < 27 ? Math.floor(t / 9) : t < 34 ? 3 : 4);
export const rankOf = (t) => (t < 27 ? (t % 9) + 1 : 0);
export const windTile = (w) => EAST + w;
// 正花 for seat wind w: 春夏秋冬 (34+w) and 梅蘭竹菊 (38+w).
export const seatFlowers = (w) => [34 + w, 38 + w];

export function fullSet() {
  const out = [];
  for (let t = 0; t < KINDS; t++) for (let k = 0; k < 4; k++) out.push(t);
  for (let f = 34; f < 42; f++) out.push(f);
  return out;
}

const NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT = ['萬', '筒', '條'];
const HONOR = ['東', '南', '西', '北', '中', '發', '白'];
const FLOWER = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];
export const WIND_NAMES = ['東', '南', '西', '北'];

export function tileName(t) {
  if (t < 27) return NUM[t % 9] + SUIT[Math.floor(t / 9)];
  if (t < 34) return HONOR[t - 27];
  return FLOWER[t - 34];
}

export const flowerChar = (t) => FLOWER[t - 34];
export const honorChar = (t) => HONOR[t - 27];
export const numChar = (t) => NUM[t % 9];

// Notation for tests: "123m 9p 1z 1f" (z: 1–7 = 東南西北中發白, f: 1–8 flowers).
export function parse(str) {
  const out = [];
  for (const group of str.trim().split(/\s+/).filter(Boolean)) {
    const suit = group.at(-1);
    const base = { m: 0, p: 9, s: 18, z: 27, f: 34 }[suit];
    if (base === undefined) throw new Error(`bad group ${group}`);
    for (const ch of group.slice(0, -1)) out.push(base + Number(ch) - 1);
  }
  return out;
}

export const sortTiles = (tiles) => tiles.slice().sort((a, b) => a - b);

export function toCounts(tiles) {
  const c = new Array(KINDS).fill(0);
  for (const t of tiles) if (t < KINDS) c[t]++;
  return c;
}

export function fromCounts(c) {
  const out = [];
  for (let t = 0; t < KINDS; t++) for (let k = 0; k < c[t]; k++) out.push(t);
  return out;
}

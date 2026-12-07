// Hand analysis over 34-length count arrays (concealed tiles only).
// A complete hand = `sets` melds (pung/chow) + 1 pair; exposed melds are
// accounted for by the caller passing the reduced number of sets needed.

import { KINDS, isSuited } from './tiles.js';

// All ways to split counts into exactly `sets` melds + 1 pair.
// Returns [{ pair, sets: [{ type: 'pung'|'chow', tile }] }].
export function decompositions(counts, sets) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total !== sets * 3 + 2) return [];
  const c = counts.slice();
  const out = [];
  const acc = [];
  function rec(pair) {
    let i = 0;
    while (i < KINDS && c[i] === 0) i++;
    if (i === KINDS) {
      if (pair !== -1) out.push({ pair, sets: acc.map((s) => ({ ...s })) });
      return;
    }
    if (pair === -1 && c[i] >= 2) {
      c[i] -= 2; rec(i); c[i] += 2;
    }
    if (c[i] >= 3) {
      c[i] -= 3; acc.push({ type: 'pung', tile: i }); rec(pair); acc.pop(); c[i] += 3;
    }
    if (isSuited(i) && (i % 9) <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      acc.push({ type: 'chow', tile: i }); rec(pair); acc.pop();
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
  }
  rec(-1);
  return out;
}

export function isWin(counts, sets) {
  return decompositions(counts, sets).length > 0;
}

// Tile kinds that complete a ready hand (counts has sets*3+1 tiles).
// A kind already held 4 times cannot be drawn, so it is excluded.
export function waits(counts, sets) {
  const out = [];
  for (let t = 0; t < KINDS; t++) {
    if (counts[t] >= 4) continue;
    counts[t]++;
    if (isWin(counts, sets)) out.push(t);
    counts[t]--;
  }
  return out;
}

// ---- shanten (moves from ready-to-win; -1 = complete) ----

const memo = new Map();

// Pareto-optimal [melds, partials] achievable within one 9-kind suit (or the 7 honors).
function groupOptions(arr, honor) {
  const key = (honor ? 'h' : 's') + arr.join('');
  const hit = memo.get(key);
  if (hit) return hit;
  const results = [];
  const a = arr.slice();
  function rec(i, m, t) {
    while (i < a.length && a[i] === 0) i++;
    if (i >= a.length) { results.push([m, t]); return; }
    if (a[i] >= 3) { a[i] -= 3; rec(i, m + 1, t); a[i] += 3; }
    if (!honor && i + 2 < a.length && a[i + 1] && a[i + 2]) {
      a[i]--; a[i + 1]--; a[i + 2]--; rec(i, m + 1, t); a[i]++; a[i + 1]++; a[i + 2]++;
    }
    if (a[i] >= 2) { a[i] -= 2; rec(i, m, t + 1); a[i] += 2; }
    if (!honor && i + 1 < a.length && a[i + 1]) {
      a[i]--; a[i + 1]--; rec(i, m, t + 1); a[i]++; a[i + 1]++;
    }
    if (!honor && i + 2 < a.length && a[i + 2]) {
      a[i]--; a[i + 2]--; rec(i, m, t + 1); a[i]++; a[i + 2]++;
    }
    a[i]--; rec(i, m, t); a[i]++;
  }
  rec(0, 0, 0);
  const pruned = pareto(results);
  memo.set(key, pruned);
  return pruned;
}

function pareto(list) {
  const uniq = [...new Map(list.map((x) => [x.join(','), x])).values()];
  return uniq.filter(([m, t]) => !uniq.some(([m2, t2]) => m2 >= m && t2 >= t && (m2 > m || t2 > t)));
}

function bestOf(counts, sets, p) {
  let combos = [[0, 0]];
  const groups = [
    [counts.slice(0, 9), false], [counts.slice(9, 18), false],
    [counts.slice(18, 27), false], [counts.slice(27, 34), true],
  ];
  for (const [arr, honor] of groups) {
    const opts = groupOptions(arr, honor);
    const next = [];
    for (const [m, t] of combos) for (const [m2, t2] of opts) next.push([m + m2, t + t2]);
    combos = pareto(next);
  }
  let best = Infinity;
  for (const [m0, t] of combos) {
    const m = Math.min(m0, sets);
    const s = 2 * sets - 2 * m - Math.min(t, sets - m) - p;
    if (s < best) best = s;
  }
  return best;
}

export function shanten(counts, sets) {
  let best = bestOf(counts, sets, 0);
  for (let t = 0; t < KINDS; t++) {
    if (counts[t] >= 2) {
      counts[t] -= 2;
      best = Math.min(best, bestOf(counts, sets, 1));
      counts[t] += 2;
    }
  }
  return best;
}

// ---- special shapes (17 concealed tiles, no melds) ----
// Enabled only when their 台 value is > 0 (a table that doesn't play one sets it to 0).

const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

// 十六不搭: all 7 honors + 3 tiles per suit that can't connect + exactly one pair.
//   bdMode 'gap3' (default): same-suit ranks at least 3 apart (147, 148, 149, 158, 159, 169, 258 …)
//   'knitted': each suit exactly 147 / 258 / 369; 'knittedDistinct': and the three suits differ.
function isShiliuBuda(c, mode = 'gap3') {
  let total = 0, kinds = 0, pairs = 0;
  for (let t = 0; t < KINDS; t++) {
    if (c[t] > 2) return false;
    total += c[t];
    if (c[t]) kinds++;
    if (c[t] === 2) pairs++;
  }
  if (total !== 17 || kinds !== 16 || pairs !== 1) return false;
  for (let t = 27; t < 34; t++) if (!c[t]) return false;
  const lows = [];
  for (let s = 0; s < 3; s++) {
    const r = [];
    for (let i = 0; i < 9; i++) if (c[s * 9 + i]) r.push(i + 1);
    if (r.length !== 3) return false;
    const [a, b, d] = r;
    if (mode === 'gap3' ? b - a < 3 || d - b < 3 : b - a !== 3 || d - b !== 3) return false;
    lows.push(a);
  }
  return mode !== 'knittedDistinct' || new Set(lows).size === 3;
}

// 嚦咕嚦咕: seven pairs + one triplet (four of a kind counts as two pairs).
function isLigu(c) {
  let total = 0, trips = 0;
  for (let t = 0; t < KINDS; t++) {
    total += c[t];
    if (c[t] === 1) return false;
    if (c[t] === 3) trips++;
  }
  return total === 17 && trips === 1;
}

// 十三么 (16-tile form): one of each terminal/honor, one of them doubled, plus one set.
function isThirteen(c) {
  if (c.reduce((a, b) => a + b, 0) !== 17) return false;
  if (ORPHANS.some((o) => !c[o])) return false;
  const r = c.slice();
  for (const o of ORPHANS) r[o]--;
  for (const o of ORPHANS) {
    if (!r[o]) continue;
    r[o]--;
    const t = r.findIndex((x) => x > 0);
    const set = r[t] === 3 || (isSuited(t) && t % 9 <= 6 && r[t + 1] && r[t + 2]);
    r[o]++;
    if (set) return true;
  }
  return false;
}

// 十三么 (廣東牌 13-tile form): one of each terminal/honor plus a second copy of one of them.
export function isThirteen13(c) {
  let total = 0;
  for (let t = 0; t < KINDS; t++) total += c[t];
  return total === 14 && ORPHANS.every((o) => c[o]) && ORPHANS.reduce((a, o) => a + c[o], 0) === 14;
}

export function specialShapes(counts, rules) {
  if (rules?.variant === 'hk') return rules.tai?.thirteen && isThirteen13(counts) ? ['thirteen'] : [];
  const tai = rules?.tai || {};
  const out = [];
  if (tai.shiliuBuda && isShiliuBuda(counts, rules.bdMode)) out.push('shiliuBuda');
  if (tai.ligu && isLigu(counts)) out.push('ligu');
  if (tai.thirteen && isThirteen(counts)) out.push('thirteen');
  return out;
}

// A complete hand: 5 sets + pair (廣東牌: 4), or (with no melds) one of the enabled special shapes.
export function isWinAny(counts, sets, rules) {
  const full = rules?.variant === 'hk' ? 4 : 5;
  return isWin(counts, sets) || (sets === full && !!rules && specialShapes(counts, rules).length > 0);
}

export function waitsAny(counts, sets, rules) {
  const out = [];
  for (let t = 0; t < KINDS; t++) {
    if (counts[t] >= 4) continue;
    counts[t]++;
    if (isWinAny(counts, sets, rules)) out.push(t);
    counts[t]--;
  }
  return out;
}

// Computer opponents. decide(round, seat, level, rng) → an action from round.pending()[seat].
//   easy:   wins when it can, otherwise loosely reduces shanten with random tie-breaks
//   normal: shanten + ukeire (tile acceptance) efficiency
//   hard:   normal + defence (avoids dangerous discards when an opponent looks ready)

import { toCounts, isHonor, isDragon, rankOf, windTile } from './tiles.js';
import { shanten } from './hand.js';

export const LEVELS = ['easy', 'normal', 'hard'];

// Hard-mode defence tuning (danger-point cost by distance from ready). Tuned by AI-vs-AI simulation.
export const TUNE = { readyGate: 0.5, calm: 2, ready: 40, oneAway: 200, far: 1200 };

// Copies of each kind this seat cannot see (wall + other hands).
export function unseen(round, seat) {
  const c = toCounts(round.players[seat].hand);
  round.players.forEach((p, s) => {
    for (const t of p.discards) c[t]++;
    for (const m of p.melds) {
      if (m.concealed && s !== seat) continue; // others' 暗槓 is face down: not seen
      if (m.type === 'chow') { c[m.tile]++; c[m.tile + 1]++; c[m.tile + 2]++; }
      else c[m.tile] += m.type === 'kong' ? 4 : 3;
    }
  });
  return c.map((n) => Math.max(0, 4 - n));
}

function bestDiscards(counts, sets, unseenCounts) {
  const out = [];
  for (let t = 0; t < 34; t++) {
    if (!counts[t]) continue;
    counts[t]--;
    const sh = shanten(counts, sets);
    let uke = 0;
    for (let k = 0; k < 34; k++) {
      if (!unseenCounts[k]) continue;
      counts[k]++;
      if (shanten(counts, sets) < sh) uke += unseenCounts[k];
      counts[k]--;
    }
    counts[t]++;
    out.push({ tile: t, sh, uke });
  }
  return out;
}

const isValueHonor = (t, seat, round) =>
  isDragon(t) || t === windTile(round.seatWind(seat)) || t === windTile(round.roundWind);

// Estimated chance each opponent is ready (no furiten in Taiwanese rules, so we
// read melds, river length and how late it is).
function readiness(round, seat) {
  const late = 1 - Math.max(0, round.remaining - round.rules.reserve) / 60;
  return round.players.map((p, s) => {
    if (s === seat) return 0;
    if (p.declared) return 1; // 報聽: certainly ready
    const m = p.melds.filter((x) => !x.concealed).length;
    return Math.min(0.95, [0.05, 0.12, 0.3, 0.6, 0.85, 0.95][m] + late * 0.35);
  });
}

// Danger of `t` against opponent `o`: 0 (safe) … 1.
function dangerVs(round, o, t, unseenT) {
  const p = round.players[o];
  if (unseenT === 0) return 0;
  // They threw it themselves: they are rarely waiting on it.
  let d = p.discards.includes(t) ? 0.25 : 1;
  // Only a single wait (單吊) remains possible on honors/tiles with 1 unseen.
  if (unseenT === 1) d *= 0.35;
  else if (isHonor(t)) d *= unseenT === 2 ? 0.6 : 0.8;
  else {
    const r = rankOf(t);
    // Suji-ish: if they discarded t±3 they are less likely to wait two-sided on t.
    const suji = [t - 3, t + 3].some((x) => x >= Math.floor(t / 9) * 9 && x < Math.floor(t / 9) * 9 + 9 && p.discards.includes(x));
    if (suji) d *= 0.6;
    d *= r === 1 || r === 9 ? 0.7 : r === 2 || r === 8 ? 0.85 : 1;
  }
  return d;
}

function danger(round, seat, t, ready, unseenCounts) {
  let v = 0;
  for (let o = 0; o < 4; o++) if (o !== seat) v += ready[o] * dangerVs(round, o, t, unseenCounts[t]);
  return v; // ~0 … 3
}

function chooseDiscard(round, seat, level, rng) {
  const p = round.players[seat];
  const counts = toCounts(p.hand);
  const sets = round.setsNeeded(seat);
  const cands = bestDiscards(counts, sets, unseen(round, seat));
  const minSh = Math.min(...cands.map((c) => c.sh));
  // 追: follow a run of identical discards when it costs nothing (the starter pays at four).
  const ch = round.chain;
  if (ch && ch.next === seat) {
    const c = cands.find((x) => x.tile === ch.tile);
    if (c && c.sh <= minSh) return c.tile;
  }
  if (level === 'easy') {
    // Efficient-ish but sloppy: noisy acceptance, sometimes keeps a worse shape.
    const pool = cands.filter((c) => c.sh === minSh || (c.sh === minSh + 1 && rng() < 0.08));
    pool.sort((a, b) => (a.sh - b.sh) * 1000 + (b.uke - a.uke) * (0.3 + rng()) + (rng() - 0.5) * 12);
    return pool[0].tile;
  }
  const ready = level === 'hard' ? readiness(round, seat) : null;
  const maxReady = ready ? Math.max(...ready) : 0;
  const un = level === 'hard' ? unseen(round, seat) : null;
  // How much a point of danger costs relative to efficiency: fold when far from ready.
  const fear = maxReady < TUNE.readyGate ? TUNE.calm : minSh <= 0 ? TUNE.ready : minSh === 1 ? TUNE.oneAway : TUNE.far;
  const cost = (c) => {
    let v = c.sh * 1000 - c.uke * 10;
    // Shed lone honors / terminals first when equal.
    if (isHonor(c.tile)) v -= isValueHonor(c.tile, seat, round) ? 1 : 3;
    if (ready) v += danger(round, seat, c.tile, ready, un) * fear;
    return v + rng() * 0.5;
  };
  cands.sort((a, b) => cost(a) - cost(b));
  return cands[0].tile;
}

// Best shanten after removing `used` tiles and forming a meld (then discarding).
function shantenAfterMeld(round, seat, used, discardAfter) {
  const c = toCounts(round.players[seat].hand);
  for (const t of used) c[t]--;
  const sets = round.setsNeeded(seat) - 1;
  if (!discardAfter) return shanten(c, sets);
  let best = Infinity;
  for (let t = 0; t < 34; t++) {
    if (!c[t]) continue;
    c[t]--; best = Math.min(best, shanten(c, sets)); c[t]++;
  }
  return best;
}

export function decide(round, seat, level = 'normal', rng = Math.random) {
  const opts = round.pending()[seat];
  if (!opts) throw new Error(`seat ${seat} has nothing to decide`);
  const has = (type) => opts.find((o) => o.type === type);
  if (has('hu')) return { type: 'hu' };

  if (round.phase === 'turn') {
    const p = round.players[seat];
    if (p.declared) return opts.find((o) => o.type === 'discard'); // frozen hand: 摸打
    const c = toCounts(p.hand);
    const sh0 = shanten(c, round.setsNeeded(seat));
    for (const o of opts.filter((x) => x.type === 'angang' || x.type === 'jiagang')) {
      if (level === 'easy') return o;
      const used = o.type === 'angang' ? [o.tile, o.tile, o.tile, o.tile] : [o.tile];
      const cc = c.slice();
      for (const t of used) cc[t]--;
      const sets = round.setsNeeded(seat) - (o.type === 'angang' ? 1 : 0);
      // After a kong we draw a replacement, so compare the 16-tile-equivalent hand.
      if (shanten(cc, sets) <= sh0) return o;
    }
    const tile = chooseDiscard(round, seat, level, rng);
    // 報聽 when this discard leaves a concealed hand ready (easy players sometimes forget).
    if (opts.some((o) => o.declare && o.tile === tile) && (level !== 'easy' || rng() < 0.6)) {
      return { type: 'discard', tile, declare: true };
    }
    return { type: 'discard', tile };
  }

  // Claim window.
  const tile = round.claimWindow.tile;
  const hand = toCounts(round.players[seat].hand);
  const sh0 = shanten(hand, round.setsNeeded(seat));
  const value = isValueHonor(tile, seat, round);
  if (has('kong') && level !== 'easy') {
    if (shantenAfterMeld(round, seat, [tile, tile, tile], false) <= sh0) return { type: 'kong' };
  }
  if (has('pung')) {
    const after = shantenAfterMeld(round, seat, [tile, tile], true);
    if (level === 'easy' ? value || (after < sh0 && rng() < 0.5) : after < sh0 || (value && after <= sh0)) {
      return { type: 'pung' };
    }
  }
  const chows = opts.filter((o) => o.type === 'chow');
  if (chows.length && level !== 'easy' || (chows.length && rng() < 0.4)) {
    let best = null;
    for (const o of chows) {
      const used = [o.tile, o.tile + 1, o.tile + 2];
      used.splice(used.indexOf(tile), 1);
      const after = shantenAfterMeld(round, seat, used, true);
      if (after < sh0 && (!best || after < best.after)) best = { o, after };
    }
    // Hard players keep hands concealed longer early on.
    if (best && !(level === 'hard' && sh0 >= 3 && round.players[seat].melds.length === 0)) return best.o;
  }
  return { type: 'pass' };
}

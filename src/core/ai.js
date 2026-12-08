// Computer opponents. decide(round, seat, level, rng) → an action from round.pending()[seat].
//   easy:   wins when it can, otherwise loosely reduces shanten with random tie-breaks
//   normal: shanten + ukeire (tile acceptance) efficiency
//   hard:   normal + defence (avoids dangerous discards when an opponent looks ready)

import { toCounts, isHonor, isDragon, rankOf, windTile, suitOf, seatFlowers } from './tiles.js';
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
  if (round.rules.variant === 'hk') return decideHK(round, seat, level, rng, opts);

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

// ======================= 廣東牌 computer players =======================
// A hand is only worth finishing if it reaches 起糊 (rules.minFan), so every choice weighs
// speed (shanten, tile acceptance) against an estimate of the 番 the hand is heading for:
// flowers, 門前清 (+ a likely 自摸), value-honor pungs, 混一色/清一色, 對對糊.
// Claims are taken only when they improve that balance, and 包 is feared: shooting into a
// hand with 3+ exposed melds pays everything, as does feeding someone their 4th meld.

export const HK_TUNE = { gap: 1000, fanPull: 30, claimMargin: 60, baoFear: 260, feedFear: 220, defence: 1 };

// Expected 番 of the hand (counts = concealed tiles, melds = all melds) for `seat`.
function fanEstimate(round, seat, counts, melds) {
  const p = round.players[seat];
  const F = round.rules.tai;
  let est = 0;
  const fl = p.flowers;
  if (!fl.length && round.rules.flowers !== false) est += F.noFlowers || 0;
  est += (F.seatFlower || 0) * seatFlowers(round.seatWind(seat)).filter((t) => fl.includes(t)).length;
  est += (F.flowerSet || 0) * [34, 38].filter((s) => [0, 1, 2, 3].every((k) => fl.includes(s + k))).length;
  const exposed = melds.filter((m) => !m.concealed);
  est += exposed.length ? 0.3 * (F.selfDraw || 0) : (F.concealed || 0) + 0.55 * (F.selfDraw || 0);

  // Value honors: a pung scores, a pair is a fair chance of one.
  const seatW = windTile(round.seatWind(seat)), roundW = windTile(round.roundWind);
  for (let t = 27; t < 34; t++) {
    const v = (isDragon(t) ? F.dragonPung || 0 : 0) + (t === seatW ? F.seatWind || 0 : 0) + (t === roundW ? F.roundWind || 0 : 0);
    if (!v) continue;
    const have = counts[t] + (melds.some((m) => m.type !== 'chow' && m.tile === t) ? 3 : 0);
    if (have >= 3) est += v; else if (have === 2) est += 0.4 * v;
  }

  // One suit (+ honors): 混一色 / 清一色, discounted by how many tiles are still off-suit.
  const suitCount = [0, 0, 0];
  let honors = 0;
  const meldSuits = new Set();
  for (let t = 0; t < 34; t++) { if (t < 27) suitCount[suitOf(t)] += counts[t]; else honors += counts[t]; }
  for (const m of melds) {
    const n = m.type === 'kong' ? 4 : 3;
    if (m.tile < 27) { suitCount[suitOf(m.tile)] += n; meldSuits.add(suitOf(m.tile)); } else honors += n;
  }
  let flush = 0;
  for (let s = 0; s < 3; s++) {
    if ([...meldSuits].some((x) => x !== s)) continue;
    const off = suitCount.reduce((a, n, k) => a + (k === s ? 0 : n), 0);
    const w = Math.max(0, 1 - off / 4.5);
    if (!w) continue;
    const value = honors === 0 && off === 0 ? F.fullFlush || 0 : F.halfFlush || 0;
    flush = Math.max(flush, w * w * value);
  }
  est += flush;

  // 對對糊: no chows, plenty of pairs and triplets.
  if (!melds.some((m) => m.type === 'chow')) {
    let groups = melds.length;
    for (let t = 0; t < 34; t++) if (counts[t] >= 2) groups++;
    if (groups >= 4) est += (F.allPungs || 0) * Math.min(1, (groups - 3) / 2);
  }
  return est;
}

const ukeOf = (counts, sets, un) => {
  const sh = shanten(counts, sets);
  let uke = 0;
  for (let k = 0; k < 34; k++) {
    if (!un[k] || counts[k] >= 4) continue;
    counts[k]++;
    if (shanten(counts, sets) < sh) uke += un[k];
    counts[k]--;
  }
  return { sh, uke };
};

// Lower is better: speed first, but a hand short of 起糊 pays for every missing 番.
function stateCost(round, seat, sh, uke, est) {
  const gap = Math.max(0, (round.rules.minFan || 0) - est);
  return sh * 1000 - uke * 10 + gap * HK_TUNE.gap - Math.min(est, round.rules.limitFan || 10) * HK_TUNE.fanPull;
}

// 包 risk of discarding `t`: shooting into a hand with 3+ exposed melds (they'd be paid in full),
// or handing someone with exactly 3 exposed melds their 4th (十二張).
function baoRisk(round, seat, t, un) {
  let risk = 0;
  for (let o = 0; o < 4; o++) {
    if (o === seat) continue;
    const exposed = round.players[o].melds.filter((m) => !m.concealed).length;
    if (exposed >= 3 && round.rules.bao9) risk += HK_TUNE.baoFear * dangerVs(round, o, t, un[t]);
    if (exposed === 3 && round.rules.bao12) {
      const pung = un[t] >= 2 ? 0.35 : 0;
      const chow = o === (seat + 1) % 4 && t < 27 ? 0.25 : 0;
      risk += HK_TUNE.feedFear * (pung + chow);
    }
  }
  return risk;
}

function chooseDiscardHK(round, seat, level, rng) {
  const p = round.players[seat];
  const counts = toCounts(p.hand);
  const sets = round.setsNeeded(seat);
  const un = unseen(round, seat);
  const ready = level === 'hard' ? readiness(round, seat) : null;
  let best = null;
  for (let t = 0; t < 34; t++) {
    if (!counts[t]) continue;
    counts[t]--;
    const { sh, uke } = ukeOf(counts, sets, un);
    const est = fanEstimate(round, seat, counts, p.melds);
    counts[t]++;
    let v = stateCost(round, seat, sh, uke, est);
    if (isHonor(t) && !isValueHonor(t, seat, round)) v -= 2; // shed lone guest honors first when equal
    if (level !== 'easy') v += baoRisk(round, seat, t, un);
    if (ready) {
      const fear = Math.max(...ready) < TUNE.readyGate ? TUNE.calm : sh <= 0 ? TUNE.ready : sh === 1 ? TUNE.oneAway : TUNE.far;
      v += danger(round, seat, t, ready, un) * fear * HK_TUNE.defence;
    }
    v += level === 'easy' ? (rng() - 0.5) * 900 : rng() * 0.5;
    if (!best || v < best.v) best = { t, v };
  }
  return best.t;
}

// Cost of the hand after claiming (meld formed, `used` tiles leave the hand), then the best discard.
function costAfterClaim(round, seat, meld, used) {
  const p = round.players[seat];
  const c = toCounts(p.hand);
  for (const t of used) c[t]--;
  const melds = [...p.melds, meld];
  const sets = round.setsNeeded(seat) - 1;
  const un = unseen(round, seat);
  let best = Infinity;
  for (let t = 0; t < 34; t++) {
    if (!c[t]) continue;
    c[t]--;
    const { sh, uke } = ukeOf(c, sets, un);
    best = Math.min(best, stateCost(round, seat, sh, uke, fanEstimate(round, seat, c, melds)));
    c[t]++;
  }
  return best;
}

function decideHK(round, seat, level, rng, opts) {
  const has = (type) => opts.find((o) => o.type === type);
  const p = round.players[seat];
  if (round.phase === 'turn') {
    const c = toCounts(p.hand);
    const sets = round.setsNeeded(seat);
    const un = unseen(round, seat);
    const nowCost = (() => { // best discard cost without a kong
      let b = Infinity;
      for (let t = 0; t < 34; t++) {
        if (!c[t]) continue;
        c[t]--; const { sh, uke } = ukeOf(c, sets, un); b = Math.min(b, stateCost(round, seat, sh, uke, fanEstimate(round, seat, c, p.melds))); c[t]++;
      }
      return b;
    })();
    for (const o of opts.filter((x) => x.type === 'angang' || x.type === 'jiagang')) {
      if (level === 'easy') return o;
      const cc = c.slice();
      const melds = o.type === 'angang' ? [...p.melds, { type: 'kong', tile: o.tile, concealed: true }] : p.melds;
      for (let k = 0; k < (o.type === 'angang' ? 4 : 1); k++) cc[o.tile]--;
      const s2 = sets - (o.type === 'angang' ? 1 : 0);
      const { sh, uke } = ukeOf(cc, s2, un);
      // A kong draws a replacement tile, so compare against the hand before discarding.
      if (stateCost(round, seat, sh, uke, fanEstimate(round, seat, cc, melds)) <= nowCost + 40) return o;
    }
    return { type: 'discard', tile: chooseDiscardHK(round, seat, level, rng) };
  }

  // Claim window: compare the hand as it stands with the hand after the claim.
  const tile = round.claimWindow.tile;
  const c = toCounts(p.hand);
  const sets = round.setsNeeded(seat);
  const un = unseen(round, seat);
  const { sh, uke } = ukeOf(c, sets, un);
  const nowCost = stateCost(round, seat, sh, uke, fanEstimate(round, seat, c, p.melds));
  const margin = level === 'easy' ? -150 + rng() * 300 : HK_TUNE.claimMargin;
  let best = null;
  const tryClaim = (action, meld, used) => {
    const v = costAfterClaim(round, seat, meld, used);
    if (v < nowCost - margin && (!best || v < best.v)) best = { action, v };
  };
  if (has('kong')) tryClaim({ type: 'kong' }, { type: 'kong', tile, concealed: false }, [tile, tile, tile]);
  if (has('pung')) tryClaim({ type: 'pung' }, { type: 'pung', tile, concealed: false }, [tile, tile]);
  for (const o of opts.filter((x) => x.type === 'chow')) {
    const used = [o.tile, o.tile + 1, o.tile + 2];
    used.splice(used.indexOf(tile), 1);
    tryClaim(o, { type: 'chow', tile: o.tile, concealed: false }, used);
  }
  if (best?.action.type === 'kong') return best.action; // kong: replacement draw, no discard
  return best ? best.action : { type: 'pass' };
}

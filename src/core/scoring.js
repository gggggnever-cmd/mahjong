// 台 counting and payment. Pure; rules injected (see rules.js).
//
// No double counting: an item that implies another replaces it (大三元 → 三元牌,
// 門清自摸 → 門清 + 自摸, 清老頭 → 混老頭/全帶么/碰碰胡, 無字無花 → 無字 + 無花, …).

import { toCounts, isHonor, isDragon, isWind, suitOf, rankOf, windTile, seatFlowers } from './tiles.js';
import { decompositions, waitsAny, specialShapes } from './hand.js';
import { TAI_NAMES } from './rules.js';
import { scoreHK, hkPayments } from './hk.js';

const item = (rules, key, mult = 1) => ({ key, name: TAI_NAMES[key], tai: rules.tai[key] * mult });
const isTermOrHonor = (t) => isHonor(t) || rankOf(t) === 1 || rankOf(t) === 9;
const GREEN = new Set([19, 20, 21, 23, 25, 32]); // 2 3 4 6 8 條 + 發

// ctx: { concealed (incl. winTile), melds [{type, tile, concealed}], winTile, selfDraw,
//        seatWind, roundWind, flowers,
//        flags {kongBloom,lastTile,lastDiscard,robKong,kongDiscard,heaven,earth,human,declared,declareKind},
//        special?: 'eightFlowers'|'sevenRobOne' }
// Returns { tai, items } for the highest-scoring reading of the hand.
export function scoreHand(ctx, rules) {
  if (rules.variant === 'hk') return scoreHK(ctx, rules);
  if (ctx.special) {
    const items = [item(rules, ctx.special)];
    return { tai: sum(items), items };
  }
  const counts = toCounts(ctx.concealed);
  const setsNeeded = 5 - ctx.melds.length;
  let best = null;
  const consider = (items) => {
    const tai = sum(items);
    if (!best || tai > best.tai) best = { tai, items };
  };
  for (const d of decompositions(counts, setsNeeded)) consider(scoreDecomposition(ctx, d, rules));
  if (ctx.melds.length === 0) for (const key of specialShapes(counts, rules)) consider(scoreSpecialShape(ctx, key, rules));
  // 雞胡（屁胡）: however it is counted the hand is worth at most 1 台 (with flowers counted one
  // each and 無花 otherwise, every hand has at least 1) — house rule pays a fixed value instead.
  if (best && best.tai <= 1 && rules.tai.zeroTai) {
    const items = [item(rules, 'zeroTai')];
    best = { tai: sum(items), items };
  }
  return best;
}

const sum = (items) => items.reduce((a, i) => a + i.tai, 0);

function adder(rules, out) {
  return (key, mult = 1) => { if (rules.tai[key] && mult > 0) out.push(item(rules, key, mult)); };
}
const drop = (out, key) => { const i = out.findIndex((x) => x.key === key); if (i !== -1) out.splice(i, 1); };
const has = (out, key) => out.some((x) => x.key === key);

// 報聽 / 天聽 / 地聽 (天聽 and 地聽 replace 聽牌).
function declareItems(f, add) {
  if (!f.declared) return;
  if (f.declareKind === 'heaven') add('heavenReady');
  else if (f.declareKind === 'earth') add('earthReady');
  else add('declaredReady');
}

function situationalItems(f, add, special) {
  if (f.kongBloom && !special) add('kongBloom');
  if (f.lastTile && !special) add('lastTile');
  if (f.lastDiscard) add('lastDiscard');
  if (f.robKong) add('robKong');
  if (f.kongDiscard) add('kongDiscard');
}

// Flowers stack (house rule): every flower (見花見台) + extra per 正花 + extra per full set of four.
// e.g. 東位 holding 春夏秋冬 = 4 + 1 + 1 = 6.
function flowerItems(ctx, add, rules) {
  const fullSets = [34, 38].filter((s) => [0, 1, 2, 3].every((k) => ctx.flowers.includes(s + k)));
  add('anyFlower', ctx.flowers.length);
  add('seatFlower', seatFlowers(ctx.seatWind).filter((t) => ctx.flowers.includes(t)).length);
  add('flowerSet', fullSets.length);
}

// Special shapes (十六不搭 / 嚦咕嚦咕 / 十三么): the shape itself is 門清 by nature, so
// 門清 and set-based items are not added. 嚦咕嚦咕 keeps the one-suit items.
function scoreSpecialShape(ctx, key, rules) {
  const out = [];
  const add = adder(rules, out);
  const f = ctx.flags || {};
  add(key);
  const special = f.heaven ? 'heaven' : f.earth ? 'earth' : f.human ? 'human' : null;
  if (special) add(special);
  else if (ctx.selfDraw) add('selfDraw');
  declareItems(f, add);
  situationalItems(f, add, special);
  if (key === 'ligu') {
    const suits = new Set(ctx.concealed.filter((t) => !isHonor(t)).map(suitOf));
    const honors = ctx.concealed.some(isHonor);
    if (suits.size === 0) add('allHonors');
    else if (suits.size === 1) add(honors ? 'halfFlush' : 'fullFlush');
  }
  flowerItems(ctx, add, rules);
  return out;
}

function scoreDecomposition(ctx, dec, rules) {
  const out = [];
  const add = adder(rules, out);
  const f = ctx.flags || {};
  const exposed = ctx.melds.filter((m) => !m.concealed);
  // 門清 (house rule): only 吃/碰 break it — any kong, even 明槓/加槓, keeps the hand 門清.
  const isConcealedHand = ctx.melds.every((m) => m.type === 'kong');

  // All sets with concealment status. A concealed-part pung counts as 暗刻 unless
  // it was completed by someone else's discard.
  const sets = [
    ...ctx.melds.map((m) => ({ type: m.type === 'chow' ? 'chow' : 'pung', tile: m.tile, concealed: !!m.concealed, kong: m.type === 'kong' })),
    ...dec.sets.map((s) => ({ ...s, concealed: true })),
  ];
  if (!ctx.selfDraw) {
    const winPung = dec.sets.find((s) => s.type === 'pung' && s.tile === ctx.winTile);
    // If the win tile could instead be the pair or sit in a concealed chow, it didn't
    // have to complete the pung — only then does the pung stay concealed.
    const alsoElsewhere = dec.pair === ctx.winTile ||
      dec.sets.some((s) => s.type === 'chow' && ctx.winTile >= s.tile && ctx.winTile <= s.tile + 2);
    if (winPung && !alsoElsewhere) {
      const s = sets.find((x) => x.type === 'pung' && x.tile === ctx.winTile && x.concealed);
      s.concealed = false;
    }
  }
  const pungs = sets.filter((s) => s.type === 'pung');
  const chows = sets.filter((s) => s.type === 'chow');

  // Every physical tile in the hand (melds expanded).
  const tiles = [...ctx.concealed];
  for (const m of ctx.melds) {
    if (m.type === 'chow') tiles.push(m.tile, m.tile + 1, m.tile + 2);
    else for (let k = 0; k < (m.type === 'kong' ? 4 : 3); k++) tiles.push(m.tile);
  }
  const honors = tiles.some(isHonor);
  const suits = new Set(tiles.filter((t) => !isHonor(t)).map(suitOf));

  // ---- win type / concealment ----
  const special = f.heaven ? 'heaven' : f.earth ? 'earth' : f.human ? 'human' : null;
  if (special) add(special);
  else if (isConcealedHand && ctx.selfDraw) add('concealedSelfDraw');
  else {
    if (isConcealedHand) add('concealed');
    if (ctx.selfDraw) add('selfDraw');
  }

  // 全求人 (discard) / 半求人 (自摸, replaces 自摸): every set claimed, pair waited alone.
  const allClaimed = !ctx.selfDraw && exposed.length === 5;
  if (allClaimed) add('allClaimed');
  if (ctx.selfDraw && exposed.length === 5 && rules.tai.halfClaimed && !special) {
    drop(out, 'selfDraw');
    add('halfClaimed');
  }

  // 獨聽: the waiting hand had exactly one winning kind.
  if (!allClaimed && !special && !has(out, 'halfClaimed')) {
    const before = toCounts(ctx.concealed);
    before[ctx.winTile]--;
    if (waitsAny(before, 5 - ctx.melds.length, rules).length === 1) add('singleWait');
  }

  declareItems(f, add);
  situationalItems(f, add, special);

  // ---- 平胡 family (house rule) ----
  // 平胡 = all five sets are chows. Flowers, an honor pair, any wait (獨聽 still counts on
  // its own), 自摸 and 吃 are all fine.
  const pingShape = chows.length === 5 && !special;
  if (pingShape && ctx.selfDraw && isConcealedHand && rules.tai.concealedPingSelfDraw) {
    // 門清平胡自摸 replaces 門清自摸 (= 門清 + 自摸) and 平胡.
    drop(out, 'concealedSelfDraw');
    add('concealedPingSelfDraw');
  } else if (pingShape) add('pingHu');

  // ---- terminals / honors ----
  const allTerminals = suits.size > 0 && !honors && tiles.every((t) => rankOf(t) === 1 || rankOf(t) === 9);
  const allTermHonors = suits.size > 0 && honors && tiles.every(isTermOrHonor);
  const setHasTerm = (s) => (s.type === 'chow' ? rankOf(s.tile) === 1 || rankOf(s.tile) === 7 : isTermOrHonor(s.tile));
  if (suits.size === 0) {
    // 字一色 replaces 碰碰胡, 混一色, 混老頭, 全帶么
  } else if (allTerminals) add('allTerminals');           // replaces 混老頭, 全帶么, 碰碰胡
  else if (allTermHonors) add('allTermHonors');           // replaces 全帶么, 碰碰胡
  else if (sets.every(setHasTerm) && isTermOrHonor(dec.pair)) add('outsideHand');
  // 斷么 (house): no 1 or 9 anywhere; a 字 is allowed only as the pair (眼), never as a pung.
  if (!tiles.some((t) => !isHonor(t) && (rankOf(t) === 1 || rankOf(t) === 9)) && !pungs.some((x) => isHonor(x.tile))) add('allSimples');

  if (pungs.length === 5 && suits.size > 0 && !allTerminals && !allTermHonors) add('allPungs');

  // ---- suits ----
  const allGreen = tiles.every((t) => GREEN.has(t));
  const nineGates = ctx.melds.length === 0 && suits.size === 1 && !honors && (() => {
    const s = [...suits][0];
    const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
    const c = toCounts(tiles);
    return need.every((n, i) => c[s * 9 + i] >= n);
  })();
  if (suits.size === 0) add('allHonors');
  else if (allGreen && rules.tai.allGreen) add('allGreen');
  else if (nineGates && rules.tai.nineGates) {
    add('nineGates');
    drop(out, 'concealed');
    if (has(out, 'concealedSelfDraw')) { drop(out, 'concealedSelfDraw'); add('selfDraw'); }
  } else if (suits.size === 1) add(honors ? 'halfFlush' : 'fullFlush');
  else if (suits.size === 2 && !honors) add('missingSuit'); // 字 count as another 門 (house)
  if (suits.size === 3 && tiles.some(isWind) && tiles.some(isDragon)) add('fiveGates');

  // 無字 / 無花 (無字無花 replaces both)
  {
    const noH = !honors;
    const noF = ctx.flowers.length === 0;
    if (noH && noF && rules.tai.noHonorsNoFlowers) add('noHonorsNoFlowers');
    else {
      if (noH) add('noHonors');
      if (noF) add('noFlowers');
    }
  }
  if (!isHonor(dec.pair) && [2, 5, 8].includes(rankOf(dec.pair))) add('pair258');

  // ---- chow patterns ----
  const chowAt = (t) => chows.filter((s) => s.tile === t).length;
  // 一條龍: 暗龍 when all three chows are in hand (none claimed), otherwise 明龍.
  // An extra copy of one of its chows makes a second 一條龍 (house rule: 123 456 789萬 in hand plus a
  // claimed 123萬 = 1 暗龍 + 1 明龍).
  const hiddenCount = (t) => chows.filter((s) => s.tile === t && s.concealed).length;
  let hiddenDragons = 0;
  let openDragons = 0;
  for (let s = 0; s < 3; s++) {
    const [a, b, c] = [s * 9, s * 9 + 3, s * 9 + 6];
    if (!(chowAt(a) && chowAt(b) && chowAt(c))) continue;
    const n = Math.max(chowAt(a), chowAt(b), chowAt(c));
    const h = rules.tai.concealedDragon ? Math.min(n, hiddenCount(a), hiddenCount(b), hiddenCount(c)) : 0;
    hiddenDragons += h;
    openDragons += n - h;
  }
  const straight = hiddenDragons + openDragons > 0;
  if (straight) {
    add('concealedDragon', hiddenDragons);
    add('dragonStraight', openDragons);
  } else {
    const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    if (perms.some(([a, b, c]) => chowAt(a * 9) && chowAt(b * 9 + 3) && chowAt(c * 9 + 6))) add('mixedStraight');
  }
  // 三色同順 (all three suits) / 姊妹 (two suits, each pair counted; replaced by 三色同順)
  let sisters = 0;
  let threeColor = false;
  for (let r = 0; r < 7; r++) {
    const per = [0, 1, 2].map((s) => chowAt(s * 9 + r));
    const n = per.filter(Boolean).length;
    if (n === 3) threeColor = true;
    // 姊妹 per cross-suit pair of chows: 456筒 + 456萬 ×2 = 2 姊妹 (the two 萬 are also 一般高).
    else if (n === 2) sisters += per.filter(Boolean).reduce((a, x) => a * x, 1);
  }
  if (threeColor) add('threeColorChow');
  add('sisters', sisters);
  const same = {};
  for (const s of chows) same[s.tile] = (same[s.tile] || 0) + 1;
  const counts2 = Object.values(same);
  if (counts2.some((n) => n >= 3)) add('tripleChow');
  else {
    const doubles = counts2.filter((n) => n === 2).length;
    if (doubles >= 2 && rules.tai.twoDragons) add('twoDragons');
    else add('pureDouble', doubles); // house: 雙龍抱 is simply two 一般高
  }
  for (let s = 0; s < 3; s++) if (chowAt(s * 9) && chowAt(s * 9 + 6)) add('oldYoung');
  // 全姊妹 (house): a 平糊 hand where every chow has a same-numbers partner (姊妹 or 一般高).
  // Replaces the 姊妹 / 一般高 family it is built from; 平糊 itself still counts.
  if (pingShape && rules.tai.allSisters) {
    const byRank = {};
    for (const s of chows) byRank[rankOf(s.tile)] = (byRank[rankOf(s.tile)] || 0) + 1;
    if (Object.values(byRank).every((n) => n >= 2)) {
      for (const k of ['sisters', 'pureDouble', 'threeColorChow', 'twoDragons', 'tripleChow']) {
        while (has(out, k)) drop(out, k);
      }
      add('allSisters');
    }
  }

  // ---- pung patterns ----
  const pungAt = (t) => pungs.some((s) => s.tile === t);
  for (let r = 0; r < 9; r++) if (pungAt(r) && pungAt(9 + r) && pungAt(18 + r)) { add('threeColorPung'); break; }

  const dragonPungs = pungs.filter((s) => isDragon(s.tile)).length;
  if (dragonPungs === 3) add('bigDragons');
  else if (dragonPungs === 2 && isDragon(dec.pair)) add('smallDragons');
  else add('dragonPung', dragonPungs);

  const windPungs = pungs.filter((s) => isWind(s.tile)).length;
  if (windPungs === 4) add('bigWinds');
  else if (windPungs === 3 && isWind(dec.pair)) add('smallWinds');
  else if (windPungs === 3 && rules.tai.threeWinds) add('threeWinds');
  else {
    // 見風見台: every wind pung; 圈風 and 門風 add on top (東圈 東位 碰東 = 1 + 1 + 1).
    add('anyWind', windPungs);
    if (pungs.some((s) => s.tile === windTile(ctx.roundWind))) add('roundWind');
    if (pungs.some((s) => s.tile === windTile(ctx.seatWind))) add('seatWind');
  }

  const hidden = pungs.filter((s) => s.concealed).length;
  if (hidden >= 5) add('concealed5');
  else if (hidden === 4) add('concealed4');
  else if (hidden === 3) add('concealed3');
  else if (hidden === 2) add('concealed2');

  // ---- kongs / 四歸一 ----
  const kongs = ctx.melds.filter((m) => m.type === 'kong').length;
  if (kongs >= 5) add('fiveKongs');
  else if (kongs === 4) add('fourKongs');
  else if (kongs === 3) add('threeKongs');
  // Per-kong 台 (house: 明槓/加槓 +1, 暗槓 +2).
  add('closedKong', ctx.melds.filter((m) => m.type === 'kong' && m.concealed).length);
  add('openKong', ctx.melds.filter((m) => m.type === 'kong' && !m.concealed).length);
  const all = toCounts(tiles);
  const kongTiles = new Set(ctx.melds.filter((m) => m.type === 'kong').map((m) => m.tile));
  add('fourInOne', all.filter((n, t) => n === 4 && !kongTiles.has(t)).length);

  flowerItems(ctx, add, rules);
  return out;
}

// 即時收錢 bonuses: [{ type: 'angang'|'flowerSet'|'chase', seat }].
// angang/flowerSet: each other player pays `seat`; chase: `seat` pays each other player.
export function instantPayments(bonuses, rules) {
  const delta = [0, 0, 0, 0];
  const transfers = [];
  for (const b of bonuses || []) {
    const amount = rules.instant?.[b.type] ?? 0;
    if (!amount) continue;
    for (let s = 0; s < 4; s++) {
      if (s === b.seat) continue;
      const [from, to] = b.type === 'chase' ? [b.seat, s] : [s, b.seat];
      delta[from] -= amount; delta[to] += amount;
      transfers.push({ from, to, amount, instant: b.type });
    }
  }
  return { delta, transfers };
}

// Money movement for a finished hand.
//  win:   { winners: [{seat, tai}], payer: seat|null, selfDraw, dealer, streak }
//         (selfDraw → all others pay; else only `payer` pays each winner)
//  false: { falseWin: seat, dealer, streak }
// Returns { delta: [4], transfers: [{from, to, amount, tai, dealerTai}] }.
export function payments(res, rules) {
  if (rules.variant === 'hk') return hkPayments(res, rules);
  const delta = [0, 0, 0, 0];
  const transfers = [];
  const move = (from, to, tai, dealerTai) => {
    const amount = rules.base + (tai + dealerTai) * rules.perTai;
    delta[from] -= amount; delta[to] += amount;
    transfers.push({ from, to, amount, tai, dealerTai });
  };
  const dealerTai = (a, b) =>
    a === res.dealer || b === res.dealer ? rules.tai.dealer + rules.tai.streak * (res.streak ?? 0) : 0;
  if (res.falseWin !== undefined) {
    for (let s = 0; s < 4; s++) {
      if (s !== res.falseWin) move(res.falseWin, s, rules.falseWinTai, rules.falseWinDealerTai ? dealerTai(res.falseWin, s) : 0);
    }
    return { delta, transfers };
  }
  for (const w of res.winners) {
    const payers = res.selfDraw ? [0, 1, 2, 3].filter((s) => s !== w.seat) : [res.payer];
    for (const p of payers) move(p, w.seat, w.tai, dealerTai(p, w.seat));
  }
  return { delta, transfers };
}

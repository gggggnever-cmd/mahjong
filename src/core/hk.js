// 廣東牌 (Hong Kong 13-tile) 番 counting and payment. Pure; rules injected (HK_RULES).
// scoring.js / hand.js dispatch here when rules.variant === 'hk'.

import { toCounts, isHonor, isDragon, isWind, suitOf, rankOf, windTile, seatFlowers } from './tiles.js';
import { decompositions, isThirteen13 } from './hand.js';
import { HK_NAMES, fanValue } from './rules.js';

// 九子連環: 1112345678999 of one suit plus any one more tile of that suit, all concealed.
function isNineGates(c) {
  for (let s = 0; s < 3; s++) {
    const r = c.slice(s * 9, s * 9 + 9);
    if (r.reduce((a, b) => a + b, 0) !== 14) continue;
    if (r[0] >= 3 && r[8] >= 3 && r.slice(1, 8).every((n) => n >= 1)) return true;
  }
  return false;
}

const sum = (items) => items.reduce((a, i) => a + i.tai, 0);

// ctx: as scoring.js scoreHand. Returns { tai (capped at limitFan), raw, items, limit }.
export function scoreHK(ctx, rules) {
  const fan = rules.tai;
  const out = [];
  const add = (key, mult = 1) => { if (fan[key] && mult > 0) out.push({ key, name: HK_NAMES[key], tai: fan[key] * mult }); };
  const finish = (items) => {
    const raw = sum(items);
    return { tai: Math.min(raw, rules.limitFan), raw, items, limit: raw >= rules.limitFan };
  };
  if (ctx.special) { add(ctx.special); return finish(out); }

  const counts = toCounts(ctx.concealed);
  const f = ctx.flags || {};
  let best = null;
  const consider = (items) => {
    const r = finish(items);
    if (!best || r.raw > best.raw) best = r;
  };
  const common = (items) => {
    const a = (key, mult = 1) => { if (fan[key] && mult > 0) items.push({ key, name: HK_NAMES[key], tai: fan[key] * mult }); };
    if (f.heaven) a('heaven'); else if (f.earth) a('earth'); else if (f.human) a('human');
    if (ctx.selfDraw) a('selfDraw');
    if (f.kongBloom) a('kongBloom');
    if (f.lastTile) a('lastTile');
    if (f.robKong) a('robKong');
    if (rules.flowers !== false && !ctx.flowers.length) a('noFlowers'); // 冇花 game: 無花 isn't a 番
    a('seatFlower', seatFlowers(ctx.seatWind).filter((t) => ctx.flowers.includes(t)).length);
    a('flowerSet', [34, 38].filter((s) => [0, 1, 2, 3].every((k) => ctx.flowers.includes(s + k))).length);
    return items;
  };

  if (!ctx.melds.length) {
    if (isThirteen13(counts)) consider(common([{ key: 'thirteen', name: HK_NAMES.thirteen, tai: fan.thirteen }]));
    if (isNineGates(counts)) {
      const items = [{ key: 'nineGates', name: HK_NAMES.nineGates, tai: fan.nineGates }];
      if (fan.concealed) items.push({ key: 'concealed', name: HK_NAMES.concealed, tai: fan.concealed });
      consider(common(items));
    }
  }

  for (const dec of decompositions(counts, 4 - ctx.melds.length)) {
    const items = [];
    const a = (key, mult = 1) => { if (fan[key] && mult > 0) items.push({ key, name: HK_NAMES[key], tai: fan[key] * mult }); };
    const exposed = ctx.melds.filter((m) => !m.concealed);
    const sets = [
      ...ctx.melds.map((m) => ({ type: m.type === 'chow' ? 'chow' : 'pung', tile: m.tile, concealed: !!m.concealed, kong: m.type === 'kong' })),
      ...dec.sets.map((s) => ({ ...s, concealed: true })),
    ];
    // A pung completed by someone else's discard is not concealed (unless the tile fits elsewhere).
    if (!ctx.selfDraw) {
      const alsoElsewhere = dec.pair === ctx.winTile ||
        dec.sets.some((s) => s.type === 'chow' && ctx.winTile >= s.tile && ctx.winTile <= s.tile + 2);
      const s = sets.find((x) => x.type === 'pung' && x.tile === ctx.winTile && x.concealed && !x.kong);
      if (s && !alsoElsewhere) s.concealed = false;
    }
    const pungs = sets.filter((s) => s.type === 'pung');
    const tiles = [...ctx.concealed];
    for (const m of ctx.melds) {
      if (m.type === 'chow') tiles.push(m.tile, m.tile + 1, m.tile + 2);
      else for (let k = 0; k < (m.type === 'kong' ? 4 : 3); k++) tiles.push(m.tile);
    }
    const honors = tiles.some(isHonor);
    const suits = new Set(tiles.filter((t) => !isHonor(t)).map(suitOf));
    const terminalsOnly = tiles.every((t) => isHonor(t) || rankOf(t) === 1 || rankOf(t) === 9);

    if (!exposed.length) a('concealed');
    if (pungs.length === 0) a('pingHu');
    if (pungs.length === 4) {
      if (pungs.every((p) => p.concealed)) a('kanKan'); else a('allPungs');
    }
    if (suits.size === 0) a('allHonors');
    else if (suits.size === 1) a(honors ? 'halfFlush' : 'fullFlush');
    if (terminalsOnly && !honors) a('allTerminals');
    else if (terminalsOnly && suits.size > 0) a('allTermHonors');
    if (ctx.melds.filter((m) => m.type === 'kong').length === 4) a('fourKongs');

    const dragonPungs = pungs.filter((p) => isDragon(p.tile)).length;
    if (dragonPungs === 3) a('bigDragons');
    else if (dragonPungs === 2 && isDragon(dec.pair)) a('smallDragons');
    else a('dragonPung', dragonPungs);

    const windPungs = pungs.filter((p) => isWind(p.tile)).length;
    if (windPungs === 4) a('bigWinds');
    else if (windPungs === 3 && isWind(dec.pair)) a('smallWinds');
    else {
      if (pungs.some((p) => p.tile === windTile(ctx.seatWind))) a('seatWind');
      if (pungs.some((p) => p.tile === windTile(ctx.roundWind))) a('roundWind');
    }
    consider(common(items));
  }
  return best;
}

// Money for a finished hand (one winner in HK: 截糊).
//  { winners: [{seat, tai}], payer, selfDraw, bao? }
// 半銃: shooter 2 shares, the other two 1 each; 全銃: shooter 4. 自摸: everyone 2.
// 包 (bao seat): that player pays the whole amount (4 shares on a discard, 6 on 自摸).
export function hkPayments(res, rules) {
  const delta = [0, 0, 0, 0];
  const transfers = [];
  const move = (from, to, amount, tai, extra = {}) => {
    if (!amount) return;
    delta[from] -= amount; delta[to] += amount;
    transfers.push({ from, to, amount, tai, ...extra });
  };
  for (const w of res.winners) {
    const share = (rules.unit ?? 1) * fanValue(w.tai, rules.scale);
    const others = [0, 1, 2, 3].filter((s) => s !== w.seat);
    const bao = res.bao ?? null;
    if (res.selfDraw) {
      if (bao !== null) move(bao, w.seat, share * 6, w.tai, { bao: true });
      else for (const s of others) move(s, w.seat, share * 2, w.tai);
    } else if (bao !== null || rules.payMode === 'full') {
      move(bao ?? res.payer, w.seat, share * 4, w.tai, bao !== null ? { bao: true } : {});
    } else {
      for (const s of others) move(s, w.seat, s === res.payer ? share * 2 : share, w.tai);
    }
  }
  return { delta, transfers };
}

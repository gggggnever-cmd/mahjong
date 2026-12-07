// Endless session: dealer rotation, 圈風, 連莊, the money ledger and 拉莊 piles.
// Seat 0 is the player; stats track seat 0 only.
//
// 拉莊 (house rule, rules.lazhuang): a loss from a win is not paid — it is left on the
// table as a pile "from owes to". At the end of every later hand each pile resolves:
//   • `to` beats `from` again (from deals in to `to`, or `to` self-draws):
//       pile = pile × 1.5 + the new loss, stays on the table (losses + 1).
//       Every 3rd loss in a row (3, 6, 9 …) the debtor may choose to pay out now.
//   • `from` wins back from `to` (to deals in to from, or from self-draws):
//       from pays half the pile now; to's new loss goes on the table as a new pile.
//   • `to` wins again but `from` didn't pay this time (to won off someone else): the pile
//       stays untouched — 拉莊 goes on as long as `to` keeps winning.
//   • anyone else wins: from pays the pile in full now.
// 流局 and 詐胡 replays leave piles untouched. 即時收錢 and 詐胡 fines are always paid at once.

import { payments, instantPayments } from './scoring.js';

// 擲骰定起莊: count the dice total counter-clockwise (0 → 1 → 2 → 3) starting from the roller as 1.
export function dealerFromDice(dice, roller = 0) {
  const total = dice.reduce((a, b) => a + b, 0);
  return (roller + total - 1) % 4;
}

export function newMatch({ startDealer = 0 } = {}) {
  const start = Number.isInteger(startDealer) && startDealer >= 0 && startDealer < 4 ? startDealer : 0;
  return {
    balances: [0, 0, 0, 0],
    piles: [],          // 拉莊: [{ from, to, amount, losses }]
    startDealer: start, // 起莊: the seat that dealt the first hand of the match
    dealer: start,
    streak: 0,          // 連莊 count
    dealerMoves: 0,     // total dealer changes; 圈風 = floor(/4) % 4
    hands: 0,
    stats: { wins: 0, selfDraws: 0, dealIns: 0, draws: 0, falseWins: 0, biggestTai: 0, biggestWin: 0 },
  };
}

export const roundWindOf = (m) => Math.floor(m.dealerMoves / 4) % 4;

// 起莊 seat. Matches saved before startDealer existed always started at seat 0; the
// dealer moves exactly one seat per dealerMoves, so derive it from those instead.
export const startDealerOf = (m) => m.startDealer ?? (((m.dealer - m.dealerMoves) % 4) + 4) % 4;

// Which hand of the current 圈 this is: 0 = 東局 (起莊 deals) … 3 = 北局.
export const handOfRound = (m) => m.dealerMoves % 4;

// Odd amounts: winning back pays half rounded DOWN; losing again grows ×1.5 rounded UP.
const half = (x) => Math.floor(x / 2);
const grow = (x) => Math.ceil(x * 1.5);

// Resolve existing piles against this hand's win transfers.
// Returns { delta, transfers (money moved now), piles, events, choices }.
function applyPiles(piles, winTransfers, winners = new Set()) {
  const delta = [0, 0, 0, 0];
  const moved = [];
  const pay = (from, to, amount, lz) => {
    delta[from] -= amount; delta[to] += amount;
    moved.push({ from, to, amount, lz });
  };
  const used = new Set();
  const out = [];
  const events = [];
  const choices = [];
  for (const p of piles) {
    const again = winTransfers.findIndex((t, i) => !used.has(i) && t.from === p.from && t.to === p.to);
    const back = winTransfers.findIndex((t) => t.from === p.to && t.to === p.from);
    if (again !== -1) {
      used.add(again);
      const added = winTransfers[again].amount;
      const np = { from: p.from, to: p.to, amount: grow(p.amount) + added, losses: p.losses + 1 };
      out.push(np);
      events.push({ type: 'grow', from: p.from, to: p.to, before: p.amount, added, amount: np.amount, losses: np.losses });
      if (np.losses % 3 === 0) choices.push({ from: p.from, to: p.to, amount: np.amount });
    } else if (back !== -1) {
      pay(p.from, p.to, half(p.amount), 'half');
      events.push({ type: 'half', from: p.from, to: p.to, before: p.amount, amount: half(p.amount) });
    } else if (winners.has(p.to)) {
      // 拉莊 goes on while the pile's winner keeps winning, whoever paid this time: untouched.
      out.push({ ...p });
      events.push({ type: 'keep', from: p.from, to: p.to, amount: p.amount, losses: p.losses });
    } else {
      pay(p.from, p.to, p.amount, 'full');
      events.push({ type: 'payout', from: p.from, to: p.to, amount: p.amount });
    }
  }
  winTransfers.forEach((t, i) => {
    if (used.has(i)) return;
    out.push({ from: t.from, to: t.to, amount: t.amount, losses: 1 });
    events.push({ type: 'new', from: t.from, to: t.to, amount: t.amount });
  });
  return { delta, transfers: moved, piles: out, events, choices };
}

// Apply a finished Round.result.
// Returns { match, pay, lz } — pay.delta is money moved now; lz = { events, choices } for 拉莊.
export function settle(m, result, rules) {
  const next = structuredClone(m);
  next.piles ??= [];
  if (result.type !== 'falseWin') next.hands++; // 詐胡 replays the same hand
  let win = { delta: [0, 0, 0, 0], transfers: [] };
  let now = { delta: [0, 0, 0, 0], transfers: [] }; // fines + instant: always paid at once
  const addNow = (p, mark) => {
    for (let s = 0; s < 4; s++) now.delta[s] += p.delta[s];
    now.transfers.push(...p.transfers.map((t) => ({ ...t, ...mark })));
  };
  let dealerStays;
  if (result.type === 'win') {
    win = payments({
      winners: result.winners.map((w) => ({ seat: w.seat, tai: w.tai })),
      payer: result.payer, selfDraw: result.selfDraw, dealer: m.dealer, streak: m.streak, bao: result.bao,
    }, rules);
    for (const seat of result.penalties ?? []) {
      addNow(payments({ falseWin: seat, dealer: m.dealer, streak: m.streak }, rules), { fine: true });
      if (seat === 0) next.stats.falseWins++;
    }
    dealerStays = result.winners.some((w) => w.seat === m.dealer);
    const me = result.winners.find((w) => w.seat === 0);
    if (me) {
      next.stats.wins++;
      if (result.selfDraw || result.kongPay) next.stats.selfDraws++;
      next.stats.biggestTai = Math.max(next.stats.biggestTai, me.tai);
      next.stats.biggestWin = Math.max(next.stats.biggestWin, win.delta[0]);
    } else if (result.payer === 0 && !result.special && !result.kongPay) next.stats.dealIns++;
  } else if (result.type === 'draw') {
    dealerStays = true;
    next.stats.draws++;
  } else if (result.type === 'falseWin') {
    addNow(payments({ falseWin: result.seat, dealer: m.dealer, streak: m.streak }, rules), { fine: true });
    if (result.seat === 0) next.stats.falseWins++;
    dealerStays = null; // replay: nothing changes
  }
  // 即時收錢 (暗槓 / 花槓 / 追) stand whatever the outcome.
  addNow(instantPayments(result.bonuses, rules), {});

  let lz = { events: [], choices: [] };
  let pay;
  // 詐胡 replays and 流局 leave the piles on the table untouched.
  if (rules.lazhuang && result.type === 'win') {
    const r = applyPiles(next.piles, win.transfers, new Set(result.winners.map((w) => w.seat)));
    next.piles = r.piles;
    lz = { events: r.events, choices: r.choices };
    pay = { delta: r.delta.map((d, s) => d + now.delta[s]), transfers: [...r.transfers, ...now.transfers] };
  } else {
    pay = { delta: win.delta.map((d, s) => d + now.delta[s]), transfers: [...win.transfers, ...now.transfers] };
  }
  for (let s = 0; s < 4; s++) next.balances[s] += pay.delta[s];
  if (dealerStays === true) next.streak++;
  else if (dealerStays === false) {
    next.dealer = (m.dealer + 1) % 4;
    next.streak = 0;
    next.dealerMoves++;
  }
  return { match: next, pay, lz, choices: lz.choices, win };
}

// The debtor chose to pay a pile out now (offered on the 3rd, 6th, 9th … loss in a row).
export function payOutPile(m, from, to) {
  const next = structuredClone(m);
  const i = next.piles.findIndex((p) => p.from === from && p.to === to);
  if (i === -1) return next;
  const [p] = next.piles.splice(i, 1);
  next.balances[from] -= p.amount;
  next.balances[to] += p.amount;
  return next;
}

// Computer players settle once the pile gets big (≥ 15 × 底); otherwise they gamble on.
export const aiPaysOut = (pile, rules) => pile.amount >= rules.base * 15;

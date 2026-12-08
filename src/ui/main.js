// Bootstrap + orchestration. Seat 0 is the player; seats 1–3 are AI.
// Screen layout: 0 bottom, 1 right (下家), 2 top (對家), 3 left (上家).

import { Round } from '../core/round.js';
import { decide } from '../core/ai.js';
import { newMatch, settle, roundWindOf, payOutPile, aiPaysOut, startDealerOf, dealerFromDice } from '../core/match.js';
import { DEFAULT_RULES, TAI as TW_TAI, TAI_NAMES as TW_NAMES, TAI_GROUPS as TW_GROUPS, HK_RULES, HK_FAN, HK_NAMES, HK_GROUPS, fanValue } from '../core/rules.js';
import { toCounts, sortTiles, WIND_NAMES, tileName } from '../core/tiles.js';
import { waitsAny } from '../core/hand.js';
const waits = (c, sets) => waitsAny(c, sets, round.rules); // includes 十六不搭 / 嚦咕嚦咕 / 十三么
import { instantPayments } from '../core/scoring.js';
import { tileHTML } from './tiles.js';
import * as store from './storage.js';
import { sfx, setMuted } from './audio.js';
import { APP_NAME, VERSION } from './version.js';

const NAMES = ['我', '阿明', '阿珠', '阿德'];
// Which game: 'tw' 台灣牌 (16 tiles) or 'hk' 廣東牌 (13 tiles). null = not picked yet.
const MODE = store.loadMode();
const HK = MODE === 'hk';
const GAME_NAMES = { tw: '台灣牌', hk: '廣東牌' };
const TAI = HK ? HK_FAN : TW_TAI;               // default 番 table of this game
const TAI_NAMES = HK ? HK_NAMES : TW_NAMES;
const TAI_GROUPS = HK ? HK_GROUPS : TW_GROUPS;
const LEVEL_NAMES = { easy: '簡單', normal: '普通', hard: '困難' };
const $ = (id) => document.getElementById(id);

let settings = store.loadSettings();
// A brand-new match rolls the dice for 起莊 (擲骰定莊) before the first hand.
let match = store.loadMatch() || { ...newMatch(), needDice: true };
if (!Number.isInteger(match.startDealer)) match.startDealer = startDealerOf(match); // older saves
let round = null;
let selected = null;        // index into the displayed hand
let declareMode = false;    // player pressed 聽牌 and is choosing the tile to discard
let humanResolve = null;    // resolves the pending human decision
let running = false;

// Stakes and difficulty are fixed per hand (snapshotted on the round), so changing
// settings mid-hand only affects the next hand.
const taiNow = () => ({ ...TAI, ...(settings.tai || {}) }); // her edited 番 values over the defaults
const instantNow = () => ({ ...DEFAULT_RULES.instant, ...(settings.instant || {}) });
const INSTANT_NAMES = { angang: '暗槓', flowerSet: '花槓', chase: '追', dragon: '青龍' };
const stakesNow = () => (HK
  ? { unit: settings.unit, scale: settings.scale, payMode: settings.payMode, minFan: settings.minFan, limitFan: settings.limitFan,
    bao9: settings.bao9, bao12: settings.bao12, flowers: settings.flowers !== false, tai: taiNow() }
  : { base: settings.base, perTai: settings.perTai, falseWinTai: settings.falseWinTai, tai: taiNow(), instant: instantNow(), lazhuang: settings.lazhuang ?? true, bdMode: settings.bdMode || 'gap3' });
// Balance shown on the table: settled ledger + this hand's 即時收錢 so far.
const liveBalance = (seat) => match.balances[seat] +
  (round && round.phase !== 'over' ? instantPayments(round.bonuses, round.rules).delta[seat] : 0);
const rulesFor = (stakes) => (HK
  ? { ...HK_RULES, ...stakes, tai: { ...HK_RULES.tai, ...(stakes.tai || {}) }, instant: HK_RULES.instant }
  : {
    ...DEFAULT_RULES, ...stakes,
    tai: { ...DEFAULT_RULES.tai, ...(stakes.tai || {}) },
    instant: { ...DEFAULT_RULES.instant, ...(stakes.instant || {}) },
  });
const levelOf = () => round.level ?? settings.level;
let lastOutcome = null; // { res, pay, before } of the finished hand, for 看結果

// Hidden tabs: skip pacing delays so state never goes stale.
const sleep = (ms) => new Promise((r) => setTimeout(r, document.hidden ? 0 : ms));

// ---------------- game flow ----------------

function startHand() {
  const stakes = stakesNow();
  round = new Round({
    rng: Math.random, dealer: match.dealer, roundWind: roundWindOf(match), streak: match.streak, rules: rulesFor(stakes),
  });
  round.stakes = stakes;
  round.level = settings.level;
  lastOutcome = null;
  hidePanel();
  selected = null;
  for (const e of round.log) announce(e, true);
  save();
  diceToast(match.dealer);
  run();
  if (match.hands === 0 && match.dealerMoves === 0 && match.streak === 0) {
    setTimeout(() => bubble(match.dealer, `${NAMES[match.dealer]} 起莊（東）`, 'gold'), 350);
  }
}

function save() {
  store.saveMatch(match);
  if (round && round.phase !== 'over') store.saveRound(round.toJSON());
}

function act(seat, action) {
  const events = round.act(seat, action);
  for (const e of events) announce(e);
}

let run = async function runLoop() {
  if (running) return;
  running = true;
  try {
    render();
    while (round.phase !== 'over') {
      const pend = round.pending();
      if ('0' in pend) {
        // AI seats in the same claim window answer first; resolution waits for the player.
        for (const s of Object.keys(pend)) if (s !== '0') act(Number(s), decide(round, Number(s), levelOf()));
        if (round.phase === 'over' || !('0' in round.pending())) continue;
        save();
        render();
        const mine = round.pending()[0];
        if (round.phase === 'turn' && round.players[0].declared && !mine.some((o) => o.type === 'hu')) {
          // 報聽: hand is frozen — the drawn tile goes straight out.
          await sleep(650);
          act(0, mine.find((o) => o.type === 'discard'));
          save();
          render();
          continue;
        }
        const a = await new Promise((res) => { humanResolve = res; });
        humanResolve = null;
        selected = null;
        declareMode = false;
        act(0, a);
        save();
        render();
        continue;
      }
      await sleep(round.phase === 'turn' ? 520 : 280);
      for (const s of Object.keys(pend)) {
        if (round.phase === 'over' || !(s in round.pending())) continue;
        act(Number(s), decide(round, Number(s), levelOf()));
      }
      save();
      render();
    }
  } finally {
    running = false;
  }
  // Settle immediately (so a reload can't undo the last action); the pause is display-only.
  settleHand();
  const outcome = lastOutcome;
  // Give the table money a moment to visibly move before the result sheet covers it.
  await sleep(outcome.lz?.events.length || outcome.aiPaid.length ? 1500 : 800);
  // The player may already have tapped 下一局 during the pause.
  if (lastOutcome === outcome && round.phase === 'over') showResult(outcome);
}

function settleHand() {
  const res = round.result;
  const before = match;
  const out = settle(match, res, round.rules);
  match = out.match;
  // 拉莊: computer debtors decide now whether to pay out on their 3rd/6th/9th loss.
  const aiPaid = [];
  for (const c of out.choices) {
    if (c.from !== 0 && aiPaysOut(c, round.rules)) { match = payOutPile(match, c.from, c.to); aiPaid.push(c); }
  }
  store.saveMatch(match);
  store.clearRound();
  for (const e of out.lz.events) {
    if (e.type === 'half') pileNotes.set(`${e.from}-${e.to}`, `俾一半 $${e.amount}`);
    if (e.type === 'payout') pileNotes.set(`${e.from}-${e.to}`, `俾清 $${e.amount}`);
  }
  for (const c of aiPaid) pileNotes.set(`${c.from}-${c.to}`, `埋單 $${c.amount}`);
  lastOutcome = { res, pay: out.pay, before, lz: out.lz, win: out.win, aiPaid,
    myChoices: out.choices.filter((c) => c.from === 0) };
  render();
  if (res.type === 'win' && res.winners.some((w) => w.seat === 0)) sfx.win();
  else if (res.type !== 'draw') sfx.lose();
}

// ---------------- announcements ----------------

const BUBBLE = { declare: '聽牌！', pung: '碰', chow: '上', kong: '槓', angang: '暗槓', jiagang: '加槓', flower: '補花', falseWin: '詐糊!' };

function bubble(seat, text, soft = false) {
  const anchor = seat === 0 ? $('hand') : $(`seat-${seat}`);
  if (!anchor || document.hidden) return;
  const r = anchor.getBoundingClientRect();
  const b = document.createElement('div');
  b.className = 'bubble' + (soft === 'gold' ? ' gold' : soft ? ' soft' : '');
  b.textContent = text;
  b.style.left = `${r.left + r.width / 2}px`;
  b.style.top = `${r.top + Math.min(r.height / 2, 40)}px`;
  $('bubbles').appendChild(b);
  setTimeout(() => b.remove(), soft === 'gold' ? 1850 : 1150);
}

// A short-lived "+$120" style label that floats up from an element (display-only).
function floater(el, text, cls) {
  if (!el || document.hidden) return;
  const r = el.getBoundingClientRect();
  if (!r.width) return;
  const f = document.createElement('div');
  f.className = `floater ${cls}`;
  f.textContent = text;
  f.style.left = `${r.left + r.width / 2}px`;
  f.style.top = `${r.top - 6}px`;
  $('bubbles').appendChild(f);
  setTimeout(() => f.remove(), 1550);
}

let freshKey = null; // seat:length of the discard to animate on the next render

function announce(e, quiet = false) {
  if (e.type === 'discard') {
    freshKey = `${e.seat}:${round.players[e.seat].discards.length}`;
    if (!quiet) sfx.discard();
    return;
  }
  if (e.type === 'flower') { if (!quiet) { sfx.flower(); bubble(e.seat, `補花 ${tileName(e.tile)}`, true); } return; }
  if (e.type === 'win') {
    const text = e.special === 'eightFlowers' ? '八仙過海' : e.special === 'sevenRobOne' ? '七搶一（花糊）' : e.selfDraw ? '自摸' : '食糊';
    for (const s of e.seats) bubble(s, text);
    if (!quiet && !e.selfDraw && !e.special && e.payer === 0) {
      // 中招: I dealt in.
      setTimeout(() => bubble(0, '出銃！'), 250);
      shake();
    }
    return;
  }
  if (e.type === 'exhausted') { bubble(0, '流局', true); return; }
  if (e.type === 'angang' || e.type === 'flowerSet' || e.type === 'chase' || e.type === 'dragon') {
    const amt = round.rules.instant?.[e.type] ?? 0;
    if (!amt && e.type !== 'angang') return;
    sfx.claim();
    if (!amt) { bubble(e.seat, '暗槓', true); return; }
    const txt = e.type === 'chase' ? `追！${NAMES[e.seat]} 每家賠 ${amt}` : `${INSTANT_NAMES[e.type]} +${amt * 3}`;
    if (!quiet) setTimeout(() => sfx.coins(), 150);
    bubble(e.seat, txt, e.type !== 'angang');
    return;
  }
  if (BUBBLE[e.type]) { sfx.claim(); bubble(e.seat, BUBBLE[e.type], e.type === 'jiagang-try'); }
}

// ---------------- rendering ----------------

// 暗槓 view: 'own' (my kong while playing: ends face down, middle shown so I know what it is),
// 'hidden' (someone else's while playing: all four face down), 'reveal' (hand over: all face up).
const meldHTML = (m, size = 'sm', view = 'own') => {
  if (m.type === 'chow') return `<span class="meld">${[0, 1, 2].map((k) => tileHTML(m.tile + k, { cls: size })).join('')}</span>`;
  const n = m.type === 'kong' ? 4 : 3;
  const back = (k) => m.concealed && (view === 'hidden' || (view === 'own' && (k === 0 || k === 3)));
  return `<span class="meld${m.concealed ? ' ak' : ''}">${Array.from({ length: n }, (_, k) =>
    tileHTML(m.tile, { cls: size, back: back(k) })).join('')}</span>`;
};

const flowersHTML = (fl, size = 'xs') => fl.map((t) => tileHTML(t, { cls: size, label: tileName(t) })).join('');

// 起始籌碼: everyone starts with this many chips; shown as a chip stack (0 = show ±$ instead).
const startChips = () => settings.startChips ?? 1000;
const chipText = (v) => (startChips() ? `$${startChips() + v}` : `${v > 0 ? '+' : v < 0 ? '-' : ''}$${Math.abs(v)}`);
// 拉莊 money each player has on the table: what they owe (欠) and what is waiting for them (收).
function tableMoneyHTML(seat) {
  const ps = match.piles || [];
  const owe = ps.filter((x) => x.from === seat).reduce((a, x) => a + x.amount, 0);
  const due = ps.filter((x) => x.to === seat).reduce((a, x) => a + x.amount, 0);
  if (!owe && !due) return '';
  return `<span class="tmoney" title="拉莊擺喺枱面嘅錢">枱面${owe ? ` <b class="neg">欠$${owe}</b>` : ''}${due ? ` <b class="pos">收$${due}</b>` : ''}</span>`;
}
const balHTML = (v, seat) => `<span class="bal ${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}"${seat !== undefined ? ` data-bal="${seat}"` : ''}>${chipText(v)}</span>`;

// Name plate: 門風 badge (red when dealer), name, 莊/連莊, 起莊 marker, 聽.
function plateHTML(seat) {
  const isDealer = seat === round.dealer;
  const wind = WIND_NAMES[round.seatWind(seat)];
  const dealer = isDealer ? `<span class="zhuang" title="莊家">莊${round.streak ? `<small>連${round.streak}</small>` : ''}</span>` : '';
  const qi = seat === startDealerOf(match) ? '<span class="qi" title="起莊（第一局嘅莊家）">起</span>' : '';
  const ting = round.players[seat].declared ? '<span class="ting-badge">聽</span>' : '';
  return `<div class="plate${isDealer ? ' is-dealer' : ''}"><span class="wb" title="門風：${wind}風">${wind}</span>` +
    `<b class="nm">${NAMES[seat]}</b>${dealer}${qi}${ting}</div>`;
}

// ---- table centre: compass ----
// Taiwanese naming: 圈風 + which seat (relative to 起莊) is dealing — 東風東局, 東風南局 … 南風東局.
const handOfRoundNow = () => (round.dealer - startDealerOf(match) + 4) % 4;
const roundLabel = () => `${WIND_NAMES[round.roundWind]}風${WIND_NAMES[handOfRoundNow()]}局`;

function compassHTML() {
  const qi = startDealerOf(match);
  const hand = handOfRoundNow();
  const on = round.phase === 'turn' ? round.turn : null;
  const edges = [0, 1, 2, 3].map((s) => {
    const cls = ['cw', `cw-${s}`, s === round.dealer ? 'dl' : '', s === qi ? 'cw-qi' : '', s === on ? 'on' : ''].join(' ');
    return `<span class="${cls}">${WIND_NAMES[round.seatWind(s)]}${s === round.dealer ? '<i>莊</i>' : ''}</span>`;
  }).join('');
  return `${edges}<span class="cc"><span class="cc-r">${WIND_NAMES[round.roundWind]}風圈</span>` +
    `<span class="cc-h">${WIND_NAMES[hand]}局</span>` +
    (round.streak ? `<span class="cc-s">連${round.streak}</span>` : '') +
    `<span class="cc-dots">${[0, 1, 2, 3].map((i) => `<i class="${i < hand ? 'done' : i === hand ? 'cur' : ''}"></i>`).join('')}</span></span>`;
}

// ---- table centre: 拉莊 money trays ----
// Screen positions of the seats, for the "owed to" arrow on a tray.
const SEAT_XY = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const ARROWS = { '0,-1': '↑', '1,-1': '↗', '1,0': '→', '1,1': '↘', '0,1': '↓', '-1,1': '↙', '-1,0': '←', '-1,-1': '↖' };
const arrowTo = (from, to) => ARROWS[`${Math.sign(SEAT_XY[to][0] - SEAT_XY[from][0])},${Math.sign(SEAT_XY[to][1] - SEAT_XY[from][1])}`];

function trayHTML(p) {
  const base = round?.rules.base || 30;
  const n = Math.max(1, Math.min(6, Math.ceil(p.amount / (base * 2))));
  const cls = p.from === 0 ? 'owe' : p.to === 0 ? 'owed' : '';
  return `<div class="tray ${cls}" data-k="${p.from}-${p.to}" title="拉莊：${NAMES[p.from]} 欠 ${NAMES[p.to]} $${p.amount}，連輸 ${p.losses} 鋪">` +
    `<span class="coins" style="--n:${n}">${Array.from({ length: n }, (_, k) => `<i style="--k:${k}"></i>`).join('')}</span>` +
    `<span class="tray-t"><b>$${p.amount}</b><small>欠${p.to === 0 ? '我' : NAMES[p.to]}<em>${arrowTo(p.from, p.to)}</em>` +
    `${p.losses > 1 ? `<u>連輸${p.losses}</u>` : ''}</small></span></div>`;
}

let prevPiles = null;          // key "from-to" → amount at the last tray render
let traySig = '';
const pileNotes = new Map();   // key → label for a pile that is about to leave the table

const plateOf = (seat) => (seat === 0 ? $('me-info') : $(`seat-${seat}`)).querySelector('.plate');

function renderTrays() {
  const piles = match.piles || [];
  const sig = JSON.stringify([piles, round?.rules.base]);
  if (sig === traySig) return; // untouched: keep running animations
  traySig = sig;
  const animate = prevPiles && !document.hidden;
  const old = new Map();
  if (animate) for (const el of document.querySelectorAll('.tray[data-k]')) old.set(el.dataset.k, { rect: el.getBoundingClientRect(), html: el.outerHTML });
  for (let s = 0; s < 4; s++) $(`tray-${s}`).innerHTML = piles.filter((p) => p.from === s).map(trayHTML).join('');
  const now = new Map(piles.map((p) => [`${p.from}-${p.to}`, p.amount]));
  if (animate) {
    let moved = false;
    for (const [k, amt] of now) {
      const el = document.querySelector(`.tray[data-k="${k}"]`);
      if (!prevPiles.has(k)) { el.classList.add('pop'); moved = true; }
      else if (amt !== prevPiles.get(k)) { el.classList.add('grow'); floater(el, `+$${amt - prevPiles.get(k)}`, 'gold'); moved = true; }
    }
    for (const [k, o] of old) {
      if (now.has(k)) continue;
      moved = true;
      const to = Number(k.split('-')[1]);
      const target = plateOf(to)?.getBoundingClientRect();
      if (!target || !o.rect.width) continue;
      const g = document.createElement('div');
      g.innerHTML = o.html;
      const t = g.firstElementChild;
      t.classList.add('tray-ghost');
      t.classList.remove('pop', 'grow');
      Object.assign(t.style, { left: `${o.rect.left}px`, top: `${o.rect.top}px`, width: `${o.rect.width}px` });
      t.style.setProperty('--dx', `${target.left + target.width / 2 - (o.rect.left + o.rect.width / 2)}px`);
      t.style.setProperty('--dy', `${target.top + target.height / 2 - (o.rect.top + o.rect.height / 2)}px`);
      t.insertAdjacentHTML('beforeend', `<span class="gl">${pileNotes.get(k) || '俾清'}</span>`);
      $('bubbles').appendChild(t);
      setTimeout(() => t.remove(), 1100);
    }
    if (moved) sfx.coins();
  }
  pileNotes.clear();
  prevPiles = now;
}

// Floating +/- when a balance changes (hand settled, 即時收錢, 埋單).
let prevBal = null;
function balanceFloaters() {
  const now = [0, 1, 2, 3].map(liveBalance);
  if (prevBal && !document.hidden) {
    now.forEach((v, s) => {
      const d = v - prevBal[s];
      if (d) floater(document.querySelector(`[data-bal="${s}"]`), `${d > 0 ? '+' : '-'}$${Math.abs(d)}`, d > 0 ? 'pos' : 'neg');
    });
  }
  prevBal = now;
}

function isTurn(seat) {
  return round.phase === 'turn' && round.turn === seat;
}

function render() {
  if (!round) return;
  const over = round.phase === 'over';
  $('round-info').innerHTML =
    `<span class="chip gold">${roundLabel()}${round.streak ? `<small>連${round.streak}</small>` : ''}</span>` +
    `<span class="chip">第 ${over && lastOutcome && lastOutcome.res.type !== 'falseWin' ? match.hands : match.hands + 1} 局</span>` +
    `<span class="chip game">${GAME_NAMES[MODE]}</span>` +
    (HK ? `<span class="chip">${round.rules.minFan}番起・${round.rules.flowers === false ? '冇花・' : ''}$${round.rules.unit}</span>`
      : `<span class="chip">${round.rules.base}/${round.rules.perTai}</span>`) +
    `<span class="chip lvl">${LEVEL_NAMES[levelOf()]}</span>`;

  for (const seat of [1, 2, 3]) {
    const p = round.players[seat];
    const el = $(`seat-${seat}`);
    el.classList.toggle('turn', isTurn(seat));
    el.classList.toggle('danger', round.phase !== 'over' && isDanger(seat));
    const hidden = over
      ? `<div class="backs">${sortTiles(p.hand).map((t) => tileHTML(t, { cls: 'xs' })).join('')}</div>`
      : seat === 2
        ? `<div class="backs">${p.hand.map(() => tileHTML(0, { cls: 'xs', back: true })).join('')}</div>`
        : `<div class="count">🀫 ${p.hand.length}</div>`;
    el.innerHTML = `${plateHTML(seat)}<div class="sub">${balHTML(liveBalance(seat), seat)}${seat === 2 ? '' : hidden}</div>${tableMoneyHTML(seat)}${seat === 2 ? hidden : ''}` +
      `<div class="melds">${p.melds.map((m) => meldHTML(m, 'xs', over ? 'reveal' : 'hidden')).join('')}</div>` +
      `<div class="flowers">${flowersHTML(p.flowers)}</div>`;
  }

  const last = round.lastDiscard;
  for (let seat = 0; seat < 4; seat++) {
    const ds = round.players[seat].discards;
    $(`river-${seat}`).innerHTML = ds.map((t, i) => {
      const isLast = !over && last && last.from === seat && i === ds.length - 1 && round.claimWindow?.kind !== 'robKong';
      const fresh = last && last.from === seat && i === ds.length - 1 && freshKey === `${seat}:${ds.length}`;
      return tileHTML(t, { cls: [isLast ? 'last' : '', fresh ? 'fresh' : ''].join(' '), label: tileName(t) });
    }).join('');
  }
  freshKey = null;
  $('compass').innerHTML = compassHTML();
  const left = Math.max(0, round.remaining - round.rules.reserve);
  $('wall').className = 'wall-pill' + (left <= 8 ? ' low' : '');
  $('wall').innerHTML = `${left <= 12 ? '牌尾！' : ''}剩 <b>${left}</b> 隻`;
  $('wall').classList.toggle('low', left <= 12);

  renderMe();
  renderTrays();
  fitCenter();
  balanceFloaters();
}

// Shrink the rivers a step at a time until the table centre fits (long hands on phones).
function fitCenter() {
  const c = $('center');
  for (let lvl = 0; lvl <= 4; lvl++) {
    c.dataset.dense = lvl;
    if (c.scrollHeight <= c.clientHeight + 1 && c.scrollWidth <= c.clientWidth + 1) break;
  }
}

function displayHand() {
  const p = round.players[0];
  const drawnSep = isTurn(0) && p.lastDrawn !== null && p.hand.includes(p.lastDrawn);
  const rest = p.hand.slice();
  if (drawnSep) rest.splice(rest.indexOf(p.lastDrawn), 1);
  const tiles = sortTiles(rest);
  if (drawnSep) tiles.push(p.lastDrawn);
  return { tiles, drawnSep };
}

function unseenForMe() {
  const c = toCounts(round.players[0].hand);
  for (const p of round.players) {
    for (const t of p.discards) c[t]++;
    for (const m of p.melds) {
      if (m.type === 'chow') { c[m.tile]++; c[m.tile + 1]++; c[m.tile + 2]++; } else c[m.tile] += m.type === 'kong' ? 4 : 3;
    }
  }
  return c.map((n) => Math.max(0, 4 - n));
}

function waitsHTML(list) {
  const un = unseenForMe();
  return list.map((t) => `<span class="w">${tileHTML(t, { cls: 'xs' })}<small>${un[t]}</small></span>`).join('');
}

function renderMe() {
  const p = round.players[0];
  const pend = round.pending()[0];
  const myTurn = isTurn(0) && !!pend;
  $('me-info').className = 'me-info' + (myTurn ? ' turn' : '');
  $('me-info').innerHTML = `<span class="menfeng">門風</span>${plateHTML(0)}${balHTML(liveBalance(0), 0)}${tableMoneyHTML(0)}`;
  // My flowers sit above the hand at nearly hand size so they're easy to notice.
  $('me-melds').innerHTML = p.melds.map((m) => meldHTML(m)).join('') +
    (p.flowers.length ? `<span class="my-flowers">${flowersHTML(p.flowers, 'fl')}</span>` : '');

  const { tiles, drawnSep } = displayHand();
  const sets = round.setsNeeded(0);

  // 聽 hint: on my turn mark discards that leave me ready; otherwise list my waits.
  const tingAfter = new Map();
  if (myTurn) {
    const c = toCounts(p.hand);
    for (let t = 0; t < 34; t++) {
      if (!c[t]) continue;
      c[t]--;
      const w = waits(c, sets);
      if (w.length) tingAfter.set(t, w);
      c[t]++;
    }
  }
  $('hand').classList.toggle('locked', !myTurn);
  $('hand').innerHTML = tiles.map((t, i) => {
    const cls = ['hd'];
    if (i === selected) cls.push('sel');
    if (drawnSep && i === tiles.length - 1) cls.push('drawn');
    if (tingAfter.has(t)) cls.push('ting');
    return tileHTML(t, { cls: cls.join(' '), attrs: `data-i="${i}"`, label: tileName(t) });
  }).join('');

  let hint = '';
  if (round.phase !== 'over') {
    if (myTurn && selected !== null && tingAfter.has(tiles[selected])) {
      hint = `打 ${tileName(tiles[selected])} 就聽：${waitsHTML(tingAfter.get(tiles[selected]))}`;
    } else if (myTurn && tingAfter.size) {
      hint = '打有 ● 嘅牌就聽牌';
    } else if (!myTurn && p.hand.length % 3 === 1) {
      const w = waits(toCounts(p.hand), sets);
      if (w.length) hint = `聽牌：${waitsHTML(w)}`;
    }
    if (myTurn && !hint) hint = '撳一下揀牌，再撳一下打出';
    if (declareMode && myTurn && !(selected !== null && tingAfter.has(tiles[selected]))) {
      hint = '<b>叫糊：</b>撳一隻有 ● 嘅牌，再撳一下就打出兼叫糊';
    }
    if (round.players[0].declared && p.hand.length % 3 === 1) {
      hint = `<b>叫咗糊</b>　摸乜打乜　聽：${waitsHTML(waits(toCounts(p.hand), sets))}`;
    }
    if (pend?.some((o) => o.type === 'hu')) hint = `<b class="can-hu">${round.phase === 'turn' ? '自摸呀！撳「自摸」' : '食得糊！撳「食糊」'}</b>`;
    if (round.phase === 'claim' && pend) hint = `<span class="claim-t">${NAMES[round.claimWindow.from]} 打出 ${tileHTML(round.claimWindow.tile, { cls: 'sm' })}<b>${tileName(round.claimWindow.tile)}</b></span>${hint ? '　' + hint : ''}`;
    if (round.passedHu?.[0] && round.phase !== 'turn') hint += '　<span style="color:#ff9c8f">過水中：自己摸牌前唔食得人哋打嘅牌</span>';
    if (round.phase === 'robKong' && pend) hint = `${NAMES[round.claimWindow.from]} 加槓 ${tileHTML(round.claimWindow.tile, { cls: 'xs' })}，搶得槓！`;
  }
  if (round.phase !== 'over') {
    const warn = dangerText();
    if (warn) hint = `<span class="warn">⚠️ ${warn}</span>${hint ? ' ' + hint : ''}`;
  }
  $('hint').innerHTML = hint;
  renderActions(pend, tiles);
}

function renderActions(pend, tiles) {
  const el = $('actions');
  if (round.phase === 'over' && lastOutcome) {
    el.innerHTML = '<button class="act pass" data-ui="result">睇結果</button><button class="act" data-ui="next">下一局 ▶</button>';
    el.dataset.sig = '';
    return;
  }
  if (!pend || round.phase === 'over') { el.innerHTML = ''; el.dataset.sig = ''; return; }
  const btns = [];
  const canHu = pend.some((o) => o.type === 'hu');
  if (round.phase === 'turn') {
    // 打出 on the left, 自摸 far right (only shown when the hand really wins — no 詐胡 at her table).
    if (round.players[0].declared) {
      const o = pend.find((x) => x.type === 'discard');
      btns.push(`<button class="act discard" data-a='${JSON.stringify(o)}'>打出 ${tileHTML(o.tile)}</button>`);
    } else {
      const canDeclare = pend.some((o) => o.declare);
      const t = selected !== null ? tiles[selected] : null;
      const tDeclarable = t !== null && pend.some((o) => o.declare && o.tile === t);
      if (declareMode) {
        if (tDeclarable) btns.push(`<button class="act ting" data-a='${JSON.stringify({ type: 'discard', tile: t, declare: true })}'>聽牌！打出 ${tileHTML(t)}</button>`);
        btns.push('<button class="act pass" data-ui="cancel-declare">取消</button>');
      } else {
        if (t !== null) btns.push(`<button class="act discard" data-a='${JSON.stringify({ type: 'discard', tile: t })}'>打出 ${tileHTML(t)}</button>`);
        // Always visible when 報聽 is possible — no need to pick a tile first.
        if (tDeclarable) btns.push(`<button class="act ting" data-a='${JSON.stringify({ type: 'discard', tile: t, declare: true })}'>聽牌！打出 ${tileHTML(t)}</button>`);
        else if (canDeclare) btns.push('<button class="act ting" data-ui="declare">聽牌</button>');
      }
    }
    for (const o of pend.filter((x) => x.type === 'angang' || x.type === 'jiagang')) {
      btns.push(`<button class="act" data-a='${JSON.stringify(o)}'>槓 ${tileHTML(o.tile)}</button>`);
    }
    btns.push('<span class="act-gap"></span>');
    if (canHu) btns.push(`<button class="act hu ready" data-a='{"type":"hu"}'>自摸！</button>`);
  } else {
    const t = round.claimWindow.tile;
    // 食糊 only appears when this tile really wins (詐胡 is off).
    if (canHu) btns.push(`<button class="act hu ready" data-a='{"type":"hu"}'>食糊！ ${tileHTML(t)}</button>`);
    for (const o of pend) {
      if (o.type === 'kong') btns.push(`<button class="act" data-a='{"type":"kong"}'>槓</button>`);
      if (o.type === 'pung') btns.push(`<button class="act" data-a='{"type":"pung"}'>碰</button>`);
      if (o.type === 'chow') {
        btns.push(`<button class="act" data-a='${JSON.stringify(o)}'>上 ${[0, 1, 2].map((k) => tileHTML(o.tile + k)).join('')}</button>`);
      }
    }
    btns.push(`<button class="act pass" data-a='{"type":"pass"}'>過</button>`);
  }
  const html = btns.join('');
  // Claim prompts slide in so a new chance to 碰/吃/胡 catches the eye.
  el.classList.toggle('pop', round.phase !== 'turn' && el.dataset.sig !== html);
  el.dataset.sig = html;
  el.innerHTML = html;
}

// ---------------- input ----------------

$('hand').addEventListener('click', (ev) => {
  const el = ev.target.closest('.tile');
  if (!el || !humanResolve || round.phase !== 'turn' || round.players[0].declared) return;
  const i = Number(el.dataset.i);
  const { tiles } = displayHand();
  if (selected === i) {
    if (declareMode) {
      if (round.pending()[0].some((o) => o.declare && o.tile === tiles[i])) humanResolve({ type: 'discard', tile: tiles[i], declare: true });
      return;
    }
    humanResolve({ type: 'discard', tile: tiles[i] });
    return;
  }
  selected = i;
  sfx.select();
  renderMe();
});

$('actions').addEventListener('click', (ev) => {
  const ui = ev.target.closest('button[data-ui]');
  if (ui && round.phase === 'turn' && (ui.dataset.ui === 'declare' || ui.dataset.ui === 'cancel-declare')) {
    declareMode = ui.dataset.ui === 'declare';
    if (declareMode && selected !== null) {
      const { tiles } = displayHand();
      if (!round.pending()[0].some((o) => o.declare && o.tile === tiles[selected])) selected = null;
    }
    sfx.select();
    renderMe();
    return;
  }
  if (ui && round.phase === 'over' && lastOutcome) {
    if (ui.dataset.ui === 'next') startHand(); else showResult(lastOutcome);
    return;
  }
  const b = ev.target.closest('button[data-a]');
  if (!b || !humanResolve) return;
  const a = JSON.parse(b.dataset.a);
  humanResolve(a);
});

$('btn-mute').addEventListener('click', () => {
  settings.muted = !settings.muted;
  setMuted(settings.muted);
  store.saveSettings(settings);
  $('btn-mute').textContent = settings.muted ? '🔇' : '🔊';
});

$('btn-settings').addEventListener('click', showSettings);
$('compass').addEventListener('click', showCompassHelp);

function showCompassHelp() {
  if (!round) return;
  const qi = startDealerOf(match);
  const hand = handOfRoundNow();
  const order = [0, 1, 2, 3].map((i) => (qi + i) % 4);
  showPanel(`<div class="compass-help">
    <h2>${roundLabel()}${round.streak ? `　連${round.streak}` : ''}</h2>
    <p>莊家：<b>${NAMES[round.dealer]}</b>（坐東${round.streak ? `，已經連莊 ${round.streak} 次` : ''}）　起莊：<b>${NAMES[qi]}</b></p>
    <h3>呢個圈嘅莊家次序</h3>
    <div class="demo">${order.map((s, i) => `<span class="${i === hand ? 'cur' : ''}">${WIND_NAMES[i]}局：${NAMES[s]}</span>`).join('')}</div>
    <h3>圈風</h3>
    <div class="demo">${[0, 1, 2, 3].map((w) => `<span class="${w === round.roundWind ? 'cur' : ''}">${WIND_NAMES[w]}風圈</span>`).join('')}</div>
    <h3>呢局嘅門風</h3>
    <div class="demo">${[0, 1, 2, 3].map((s) => `<span class="${s === 0 ? 'cur' : ''}">${NAMES[s]}：${WIND_NAMES[round.seatWind(s)]}</span>`).join('')}</div>
    <p class="note">由起莊開始，莊家食糊或者流局就連莊；第二家食糊就換下家做莊。每換一次莊就去下一局（東局→南局→西局→北局），四局輪完返到起莊，圈風就行落去（東風圈→南風圈…）。莊家永遠係東，下家南、對家西、上家北。</p>
    <div class="btns"><button class="btn" id="ch-ok">知道喇</button></div></div>`);
  $('ch-ok').addEventListener('click', hidePanel);
}
$('btn-help').addEventListener('click', showHelp);

function showHelp() {
  if (HK) return showHelpHK();
  showPanel(`
    <h2>點樣玩</h2>
    <p><b>${APP_NAME}</b>（台灣十六張）：你坐喺下面，對手係三個電腦（右邊下家、上面對家、左邊上家）。湊夠 <b>5 副牌 + 1 對眼</b> 就食糊。</p>
    <h3>操作</h3>
    <p>• 輪到你嗰陣，<b>撳一下</b>揀牌，<b>再撳一下</b>（或者撳「打出」）就打出去。<br>
    • 最右邊隔開嗰隻係啱啱摸到嘅牌。<br>
    • 有人打出你用得著嘅牌，就會出現 <b>食糊 / 槓 / 碰 / 上 / 過</b> 掣。淨係可以上上家嘅牌。<br>
    • 花牌會自動補花。<br>
    • <b>暗槓</b>：其他人嘅暗槓四隻全部蓋住，唔知係咩牌，一局完先至反開；你自己嘅暗槓你睇得到中間兩隻。<br>
    • <b>叫糊</b>：未上過、碰過（槓咗都得），打出某隻牌之後又聽牌嘅話，下面會出現綠色「聽牌」掣：撳一下，再撳兩下一隻有 ● 嘅牌，就打出兼叫糊。叫咗糊之後唔可以換牌，摸乜打乜，直至食糊；食咗另加「聽牌」番數。<br>
    • <b>拉莊</b>：輸咗嘅錢先擺喺枱面，唔使即刻俾。下一局你贏返收你錢嗰個（佢出銃俾你或者你自摸），枱面只係俾一半；佢再食你（你出銃或者佢自摸），枱面加一半再加新輸嘅錢，繼續擺；連輸 3、6、9 鋪可以揀埋單；收你錢嗰個繼續食糊（食邊個都好），你嗰份就繼續擺喺枱面唔使俾；第二家食糊就要全數俾清；流局就繼續留喺枱面。<br>
    • <b>即時收錢</b>：暗槓、湊齊一套四隻花（花槓）、一局完嗰陣手上有同一門 1 到 9（青龍，流局都計），其他三家每家即刻俾錢；四家連續打同一隻牌（追），第一個打嘅人賠每家。銀碼喺 ⚙️ 設定度改。<br>
    • 放過食得糊嘅牌（過水）之後，要等自己摸咗牌先可以再食人哋打嘅牌。<br>
    • 牌上面有 <b style="color:#b8860b">●</b> 嘅，打出去就聽牌；聽牌嗰陣上面會顯示等緊邊啲牌同仲剩幾多隻。</p>
    <h3>莊家同風圈</h3>
    <p>• 每家名前面嗰個細牌仔係佢嘅<b>門風</b>（東南西北）；變紅、旁邊有「莊」字嘅就係<b>莊家</b>，「連N」係連莊次數。莊家永遠坐東。<br>
    • 金色「起」係<b>起莊</b>：成場第一局嘅莊家。<br>
    • 枱中間個羅盤：外圈係每家嘅門風（下面係你），中間係<b>圈風</b>、而家第幾局（東局＝起莊做莊，下家接莊係南局…）同剩幾多隻牌。撳羅盤可以睇說明。<br>
    • 莊家食糊或者流局就連莊；第二家食糊就換下家做莊。換莊四次（輪返去起莊）就入下一圈。<br>
    • 拉莊嘅錢放喺每家前面嘅金色錢盤：寫住欠邊個、幾多錢、連輸幾鋪，箭嘴指住要收錢嗰個。</p>
    <p>「食糊」／「自摸」掣淨係真係食得糊先會出現，唔會詐糊。</p>
    <h3>算錢</h3>
    <p>每家俾 底 + 番數 × 每番。出銃就淨係出銃嗰個俾；自摸三家都要俾。同莊家有關嘅另加莊家番：莊家 1 番，每連一局再加 2 番（連1 = 3 番、連2 = 5 番、連3 = 7 番…）。番數表喺 ⚙️ 設定度。</p>
    <p class="note">遊戲入面嘅錢同籌碼全部係假嘅，純娛樂，唔涉及真錢。牌局同設定淨係儲喺你部機入面，唔會上網，亦唔會收集任何資料；刪除遊戲就會清走晒。</p>
    <p class="note ver">${APP_NAME}　版本 ${VERSION}</p>
    <div class="btns"><button class="btn" id="help-ok">開始玩</button></div>`);
  $('help-ok').addEventListener('click', () => {
    settings = { ...settings, seenHelp: true };
    store.saveSettings(settings);
    hidePanel();
  });
}

// ---------------- overlays ----------------

function showPanel(html) { $('panel').innerHTML = html; $('overlay').hidden = false; }
function hidePanel() { $('overlay').hidden = true; }

function handRowHTML(seat, winTile) {
  const p = round.players[seat];
  const hand = sortTiles(p.hand);
  if (winTile !== null && winTile !== undefined) {
    const i = hand.lastIndexOf(winTile);
    if (i !== -1) hand.splice(i, 1);
  }
  return `<div class="row">${p.melds.map((m) => meldHTML(m, 'sm', 'reveal')).join('<span class="gap"></span>')}` +
    `${p.melds.length ? '<span class="gap"></span>' : ''}${hand.map((t) => tileHTML(t)).join('')}` +
    `${winTile !== null && winTile !== undefined ? `<span class="gap"></span>${tileHTML(winTile, { cls: 'last' })}` : ''}</div>` +
    (p.flowers.length ? `<div class="row">${flowersHTML(p.flowers, 'sm')}</div>` : '');
}

function lzLines(lz) {
  const n = (s) => NAMES[s];
  return lz.events.map((e) => {
    if (e.type === 'new') return `<tr><td>${n(e.from)} 欠 ${n(e.to)}，擺上枱面</td><td class="n">${e.amount}</td></tr>`;
    if (e.type === 'grow') return `<tr><td>${n(e.from)} 再輸 ${n(e.to)}：${e.before}×1.5 + ${e.added}（連輸 ${e.losses} 鋪）</td><td class="n">${e.amount}</td></tr>`;
    if (e.type === 'half') return `<tr><td>${n(e.from)} 贏返 ${n(e.to)}：枱面 ${e.before} 只俾一半</td><td class="n pos">${e.amount}</td></tr>`;
    if (e.type === 'keep') return `<tr><td>${n(e.to)} 繼續食糊：${n(e.from)} 嗰份繼續擺喺枱面（連輸 ${e.losses} 鋪）</td><td class="n">${e.amount}</td></tr>`;
    return `<tr><td>${n(e.from)} 枱面錢全數俾 ${n(e.to)}</td><td class="n">${e.amount}</td></tr>`;
  }).join('');
}

function transferTable(list, R) {
  return '<table>' + list.map((t) => {
    const how = HK ? `${t.tai} 番${t.bao ? '（包）' : ''}`
      : t.instant ? INSTANT_NAMES[t.instant] : t.lz ? (t.lz === 'half' ? '拉莊（一半）' : '拉莊（俾清）')
      : `${t.fine ? '詐糊罰 ' : ''}${R.base} + ${t.tai + t.dealerTai}番×${R.perTai}`;
    return `<tr><td>${NAMES[t.from]} → ${NAMES[t.to]}</td><td class="n">${how}</td><td class="n">${t.amount}</td></tr>`;
  }).join('') + '</table>';
}

// ---- drama: who is dangerous, 中招, and a plain-words headline of what just happened to me ----

// An opponent who has declared 聽, or has 3+ sets on show, may well be ready.
function isDanger(seat) {
  const p = round.players[seat];
  return p.declared || p.melds.filter((m) => !m.concealed).length >= 3;
}

function dangerText() {
  const declared = [1, 2, 3].filter((s) => round.players[s].declared).map((s) => NAMES[s]);
  if (declared.length) return `小心！${declared.join('、')} 叫咗糊`;
  const open = [1, 2, 3].filter((s) => isDanger(s)).map((s) => NAMES[s]);
  if (open.length) return `小心！${open.join('、')} 落咗三副以上，可能聽緊`;
  const left = Math.max(0, round.remaining - round.rules.reserve);
  if (left <= 12) return `牌尾！淨係剩 ${left} 隻`;
  return '';
}

function shake() {
  if (document.hidden) return;
  const app = $('app');
  app.classList.remove('shake');
  void app.offsetWidth; // restart the animation
  app.classList.add('shake');
  setTimeout(() => app.classList.remove('shake'), 650);
}

function headlineHTML({ res, pay, lz }) {
  const lines = [];
  const L = (cls, text) => lines.push(`<div class="hl ${cls}">${text}</div>`);
  const n = (s) => NAMES[s];
  if (res.type === 'win') {
    const me = res.winners.find((w) => w.seat === 0);
    if (me) L('good', `🎉 ${res.selfDraw ? '你自摸！' : '你食糊！'}${me.tai} 番`);
    else if (!res.selfDraw && !res.special && res.payer === 0) L('bad', `💥 中招！你出銃俾 ${res.winners.map((w) => n(w.seat)).join('、')}`);
    else if (res.selfDraw) L('bad', `${res.winners.map((w) => n(w.seat)).join('、')} 自摸，你都要俾`);
  } else if (res.type === 'falseWin' && res.seat === 0) {
    L('bad', '😱 你詐糊呀！');
  }
  if (res.type === 'win' && res.bao !== undefined) {
    if (res.bao === 0) L('bad', `😵 你要包！${res.selfDraw ? '你供咗第四副俾佢，佢自摸全數由你俾' : '佢已經落咗九張，你出銃要全包'}`);
    else L('', `${NAMES[res.bao]} 包晒（${res.selfDraw ? '十二張包自摸' : '九張包出銃'}），其他人唔使俾`);
  }
  for (const e of lz?.events || []) {
    if (e.from !== 0 && e.to !== 0) continue;
    const other = n(e.from === 0 ? e.to : e.from);
    if (e.type === 'half') {
      if (e.from === 0) L('good', `💪 你拉返 ${other} 一半！枱面 $${e.before} 只俾 $${e.amount}`);
      else L('bad', `${other} 拉返你一半，枱面 $${e.before} 只收到 $${e.amount}`);
    } else if (e.type === 'grow') {
      if (e.from === 0) L('bad', `🔥 你俾 ${other} 拉緊 ${e.losses} 鋪！枱面欠 $${e.amount}`);
      else L('good', `🔥 你拉緊 ${other} ${e.losses} 鋪！枱面 $${e.amount}`);
    } else if (e.type === 'payout') {
      if (e.from === 0) L('bad', `你枱面 $${e.amount} 全數俾 ${other}`);
      else L('good', `${other} 枱面 $${e.amount} 全數俾你`);
    } else if (e.type === 'keep') {
      if (e.from === 0) L('bad', `你欠 ${other} 嘅 $${e.amount} 繼續擺喺枱面`);
      else L('good', `${other} 欠你嘅 $${e.amount} 繼續擺喺枱面`);
    } else if (e.type === 'new') {
      if (e.from === 0) L('bad', `你欠 ${other} $${e.amount}（擺上枱面）`);
      else L('good', `${other} 欠你 $${e.amount}（擺上枱面）`);
    }
  }
  const d = pay.delta[0];
  if (lines.length || d) L(d > 0 ? 'good net' : d < 0 ? 'bad net' : 'net', `呢局實收 ${d > 0 ? '+' : d < 0 ? '-' : ''}$${Math.abs(d)}`);
  return lines.length ? `<div class="headline">${lines.join('')}</div>` : '';
}

function showResult({ res, pay, before, lz, win, aiPaid = [], myChoices = [] }) {
  const R = round.rules;
  let html = '';
  if (res.type === 'win') {
    const title = res.special === 'eightFlowers' ? '八仙過海' : res.special === 'sevenRobOne' ? '七搶一（花糊）'
      : res.kongPay ? `槓上開花（${NAMES[res.payer]} 放槓）`
      : res.selfDraw ? '自摸' : `${NAMES[res.payer]} 出銃`;
    const baoNote = res.bao !== undefined ? `・${NAMES[res.bao]} 包` : '';
    // Header colour by how much it concerns me: green = I won, red = I dealt in,
    // orange = someone 自摸'd and I pay, soft yellow = not my business.
    const iWon = res.winners.some((w) => w.seat === 0);
    const iDealtIn = !res.selfDraw && res.payer === 0;
    const headCls = iWon ? ' good' : iDealtIn ? ' bad' : res.selfDraw ? ' pay' : ' other';
    html += `<div class="res-head${headCls}"><h2>${res.winners.map((w) => NAMES[w.seat]).join('、')} 食糊！ <small>${title}${baoNote}</small></h2>` +
      `<div class="sub2">${roundLabel()}${before.streak ? ` 連${before.streak}` : ''}・莊家 ${NAMES[before.dealer]}</div></div>`;
    for (const w of res.winners) {
      // 一炮多響: only the first winner physically holds the tile.
      const holds = round.players[w.seat].hand.length % 3 === 2;
      html += `<h3>${NAMES[w.seat]}（${WIND_NAMES[round.seatWind(w.seat)]}）</h3>`;
      html += res.special ? '' : holds ? handRowHTML(w.seat, res.winTile) : handRowHTML(w.seat, null).replace('</div>', `<span class="gap"></span>${tileHTML(res.winTile, { cls: 'last' })}</div>`);
      html += '<table>' + (w.items.length ? '' : '<tr><td>屁糊</td><td class="n">0 番</td></tr>');
      for (const g of TAI_GROUPS) {
        const rows = w.items.filter((i) => g.keys.includes(i.key));
        if (!rows.length) continue;
        html += `<tr class="grp"><td colspan="2">${g.name}</td></tr>` +
          rows.map((i) => `<tr><td>${i.name}</td><td class="n">${i.tai} 番</td></tr>`).join('');
      }
      const dealerT = HK ? 0 : R.tai.dealer + R.tai.streak * before.streak;
      const dealerNote = w.seat === before.dealer ? '（莊家，每家另加）'
        : res.selfDraw || res.payer === before.dealer ? '（莊家俾錢時另加）' : null;
      // (dealer note is informational; the payment table below is authoritative)
      const raw = w.items.reduce((a, i) => a + i.tai, 0);
      html += `<tr class="total"><td>合計${HK && raw > w.tai ? `（${raw} 番，爆棚）` : ''}</td><td class="n">${w.tai} 番</td></tr>`;
      if (HK) html += `<tr class="note"><td>每份 $${R.unit} × ${fanValue(w.tai, R.scale)}（${R.scale === 'full' ? '全辣上' : '半辣上'}）</td><td class="n">$${R.unit * fanValue(w.tai, R.scale)}</td></tr>`;
      if (!HK && dealerNote) html += `<tr class="note"><td>＋ 莊家 ${R.tai.dealer}${before.streak ? ` 連${before.streak}` : ''} ${dealerNote}</td><td class="n">+${dealerT} 番</td></tr>`;
      html += '</table>';
    }
    html += R.lazhuang && win
      ? '<h3>呢局應俾（拉莊：擺上枱面，唔即俾）</h3>' + transferTable(win.transfers, R)
      : '<h3>俾錢</h3>' + transferTable(pay.transfers.filter((t) => !t.instant), R);
  } else if (res.type === 'draw') {
    html += `<div class="res-head draw"><h2>流局</h2><div class="sub2">${roundLabel()}・莊家 ${NAMES[before.dealer]}</div></div><p>牌摸晒，冇人食糊。莊家連莊${HK ? '' : `（連${before.streak + 1}，下一局莊家另加 ${R.tai.dealer + R.tai.streak * (before.streak + 1)} 番）`}。${(match.piles || []).length ? '枱面上嘅錢繼續留住。' : ''}</p>`;
  } else {
    const why = res.reason === 'passWater' ? '過水中唔食得人哋打嘅牌（要等自己摸牌）。'
      : res.seat === 0 ? '你啲牌仲未糊㗎。' : '';
    html += `<div class="res-head${res.seat === 0 ? ' bad' : ' other'}"><h2>${NAMES[res.seat]} 詐糊！</h2></div><p>${why}呢局重打，莊家唔變。</p>`;
    html += handRowHTML(res.seat, null);
    html += '<h3>罰錢</h3>' + transferTable(pay.transfers.filter((t) => !t.instant), R);
  }
  const inst = pay.transfers.filter((t) => t.instant);
  if (inst.length) html += '<h3>即時收錢（暗槓／花槓／追／青龍）</h3>' + transferTable(inst, R);
  if (res.penalties?.length) html += `<p class="neg">${res.penalties.map((s) => NAMES[s]).join('、')} 詐糊，另外賠每家。</p>`;
  if (lz?.events.length) html += `<h3><span class="lz-coin"></span>拉莊</h3><table>${lzLines(lz)}</table>`;
  for (const c of aiPaid) html += `<p class="note">${NAMES[c.from]} 連輸 ${NAMES[c.to]} 三鋪，揀咗埋單俾 ${c.amount}。</p>`;
  for (const c of myChoices) {
    html += `<div class="choice" data-to="${c.to}"><p><b>你已經連輸 ${NAMES[c.to]} ${(match.piles.find((p) => p.from === 0 && p.to === c.to) || {}).losses} 鋪</b>，枱面欠 $${c.amount}。
      而家埋單，定係繼續擺？（繼續擺：下次贏返佢只俾一半；再輸就再加一半）</p>
      <div class="btns" style="justify-content:flex-start"><button class="btn danger" data-pay="${c.to}">埋單 $${c.amount}</button><button class="btn ghost" data-keep="${c.to}">繼續擺</button></div></div>`;
  }
  const onTable = match.piles || [];
  if (onTable.length) html += '<h3><span class="lz-coin"></span>枱面上</h3><table>' + onTable.map((p) => `<tr><td>${NAMES[p.from]} 欠 ${NAMES[p.to]}${p.losses > 1 ? `（連輸 ${p.losses} 鋪）` : ''}</td><td class="n">${p.amount}</td></tr>`).join('') + '</table>';
  html += `<h3>呢局實際輸贏 <small class="note">（細字係${startChips() ? '手上籌碼' : '累計'}）</small></h3><div class="delta-cards">` + [0, 1, 2, 3].map((s) =>
    `<div class="dc${s === 0 ? ' me' : ''}"><span class="dc-n">${WIND_NAMES[round.seatWind(s)]}・${NAMES[s]}${s === before.dealer ? ' 莊' : ''}</span>` +
    `<b class="${pay.delta[s] > 0 ? 'pos' : pay.delta[s] < 0 ? 'neg' : ''}">${pay.delta[s] > 0 ? '+' : ''}${pay.delta[s]}</b>` +
    `<small>${startChips() ? startChips() + match.balances[s] : match.balances[s]}</small></div>`).join('') + '</div>';
  html += `<div class="btns"><button class="btn ghost" id="res-table">睇牌枱</button><button class="btn" id="res-next">下一局</button></div>`;
  const hl = headlineHTML({ res, pay, lz });
  // Function replacer: the headline contains "$16"-style amounts, which a replacement *string*
  // would read as "$1" (re-inserting the header).
  if (hl) html = html.replace(/(<div class="res-head[^>]*>[\s\S]*?<\/h2>(?:<div class="sub2">[^<]*<\/div>)?<\/div>)/, (head) => head + hl);
  showPanel(html);
  $('res-next').addEventListener('click', () => { hidePanel(); startHand(); });
  $('res-table').addEventListener('click', () => { hidePanel(); render(); });
  for (const b of document.querySelectorAll('[data-pay]')) {
    b.addEventListener('click', () => {
      const to = Number(b.dataset.pay);
      const pile = match.piles.find((p) => p.from === 0 && p.to === to);
      if (pile) pileNotes.set(`0-${to}`, `埋單 $${pile.amount}`);
      match = payOutPile(match, 0, to);
      store.saveMatch(match);
      lastOutcome = { ...lastOutcome, myChoices: lastOutcome.myChoices.filter((c) => c.to !== to) };
      showResult(lastOutcome);
      render();
    });
  }
  for (const b of document.querySelectorAll('[data-keep]')) {
    b.addEventListener('click', () => {
      const to = Number(b.dataset.keep);
      lastOutcome = { ...lastOutcome, myChoices: lastOutcome.myChoices.filter((c) => c.to !== to) };
      showResult(lastOutcome);
    });
  }
}

function showSettings() {
  if (HK) return showSettingsHK();
  const cur = taiNow();
  const taiRow = (k) =>
    `<label><span>${TAI_NAMES[k]}</span><input type="number" inputmode="numeric" min="0" data-tai="${k}" value="${cur[k]}"${cur[k] !== TAI[k] ? ' class="changed"' : ''}></label>`;
  const taiRows = TAI_GROUPS.map((g) =>
    `<h4 class="taigroup">${g.name}</h4><div class="taitable">${g.keys.map(taiRow).join('')}</div>`).join('');
  const s = match.stats;
  showPanel(`
    <h2>設定 <small class="ver">版本 ${VERSION}</small></h2>
    <div class="field"><label for="f-base">底</label><input id="f-base" type="number" inputmode="numeric" min="0" value="${settings.base}"></div>
    <div class="field"><label for="f-tai">每番</label><input id="f-tai" type="number" inputmode="numeric" min="0" value="${settings.perTai}"></div>
    <div class="field"><label for="f-start">起始籌碼（每人開局有幾多錢；0 = 淨係顯示輸贏）</label><input id="f-start" type="number" inputmode="numeric" min="0" value="${startChips()}"></div>
    <h3>即時收錢 <small class="note">（其他三家每家俾）</small></h3>
    ${Object.keys(INSTANT_NAMES).map((k) => `<div class="field"><label for="f-inst-${k}">${INSTANT_NAMES[k]}${k === 'dragon' ? '（一局完嗰陣手上有同一門 1 到 9）' : k === 'chase' ? '（四家連續打同一隻，第一個打嘅人賠每家）' : k === 'flowerSet' ? '（一套四隻花）' : ''}</label><input id="f-inst-${k}" type="number" inputmode="numeric" min="0" value="${instantNow()[k]}"></div>`).join('')}
    <div class="field"><label for="f-bd">十六不搭定義</label><select id="f-bd" style="width:auto">
      ${[['gap3', '同花色相差 3 以上'], ['knitted', '只限 147／258／369'], ['knittedDistinct', '147／258／369 三門不同']]
        .map(([v, n]) => `<option value="${v}" ${(settings.bdMode || 'gap3') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="field"><label for="f-lz">拉莊（輸錢先擺枱面）</label><input id="f-lz" type="checkbox" ${(settings.lazhuang ?? true) ? 'checked' : ''} style="width:auto;transform:scale(1.4)"></div>
    <div class="field"><label for="f-level">電腦難度</label>
      <select id="f-level">${Object.entries(LEVEL_NAMES).map(([k, n]) => `<option value="${k}" ${k === settings.level ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <p class="note">底、番同難度由下一局開始生效。</p>
    <h3>戰績</h3>
    <p>總局數 ${match.hands}　食糊 ${s.wins}（自摸 ${s.selfDraws}）　出銃 ${s.dealIns}　最大 ${s.biggestTai} 番</p>
    <h3>番數表 <small class="note">（撳數字就改得，下一局開始生效）</small></h3>
    ${taiRows}
    <div class="btns" style="justify-content:flex-start;margin-top:6px"><button class="btn ghost" id="f-tai-reset">番數還原預設</button><button class="btn ghost" id="f-export">匯出設定</button></div>
    <p class="note">淨係上得上家；一炮多響、搶槓都得；過水唔食得糊（輪到自己摸牌先解除）；明槓之後槓上開花計自摸（三家都要俾）；莊家永遠坐東風；流局連莊；留牌 16 隻。</p>
    ${switchGameHTML()}
    <div class="btns">
      <button class="btn danger" id="f-reset">新遊戲</button>
      <button class="btn" id="f-save">完成</button>
    </div>`);
  wireSwitchGame();
  $('f-save').addEventListener('click', () => {
    // Empty or invalid input keeps the previous value; amounts are whole numbers.
    const num = (id, d) => {
      const el = id.startsWith('[') ? document.querySelector(id) : $(id);
      const raw = el.value.trim();
      const v = Number(raw);
      return raw !== '' && Number.isFinite(v) && v >= 0 ? Math.round(v) : d;
    };
    settings = { ...settings, base: num('f-base', settings.base), perTai: num('f-tai', settings.perTai),
      level: $('f-level').value,
      startChips: num('f-start', startChips()) };
    const tai = {};
    for (const el of document.querySelectorAll('[data-tai]')) {
      const k = el.dataset.tai;
      const v = num(`[data-tai="${k}"]`, cur[k]);
      if (v !== TAI[k]) tai[k] = v; // store only what differs from the defaults
    }
    settings.tai = tai;
    const instant = {};
    for (const k of Object.keys(INSTANT_NAMES)) instant[k] = num(`f-inst-${k}`, instantNow()[k]);
    settings.instant = instant;
    settings.lazhuang = $('f-lz').checked;
    settings.bdMode = $('f-bd').value;
    store.saveSettings(settings);
    hidePanel();
    render();
  });
  // Export every rule value as text the owner can paste back to make it the new default.
  $('f-export').addEventListener('click', () => {
    const data = { base: settings.base, perTai: settings.perTai, falseWinTai: settings.falseWinTai,
      lazhuang: settings.lazhuang ?? true, bdMode: settings.bdMode || 'gap3', instant: instantNow(), tai: taiNow() };
    const text = 'MJSETTINGS ' + JSON.stringify(data);
    showPanel(`
      <h2>匯出設定</h2>
      <p>撳「複製」，再將呢段字貼俾 Claude，就可以變成預設。</p>
      <textarea id="exp-text" readonly style="width:100%;height:9em;font-size:.8rem;font-family:monospace">${text}</textarea>
      <p class="note" id="exp-msg"></p>
      <div class="btns"><button class="btn ghost" id="exp-back">返回設定</button><button class="btn" id="exp-copy">複製</button></div>`);
    $('exp-back').addEventListener('click', showSettings);
    $('exp-copy').addEventListener('click', async () => {
      const ta = $('exp-text');
      ta.focus(); ta.select();
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch { /* fall back below */ }
      if (!ok) { try { ok = document.execCommand('copy'); } catch { ok = false; } }
      $('exp-msg').textContent = ok ? '複製咗！可以貼喇。' : '自動複製唔成功：請長按上面啲字，揀「全選」再「複製」。';
    });
  });
  $('f-tai-reset').addEventListener('click', () => {
    for (const el of document.querySelectorAll('[data-tai]')) { el.value = TAI[el.dataset.tai]; el.classList.remove('changed'); }
  });
  $('f-reset').addEventListener('click', () => {
    // Use a 起始籌碼 typed just now even if 完成 wasn't pressed yet.
    const raw = $('f-start').value.trim();
    const start = raw !== '' && Number(raw) >= 0 ? Math.round(Number(raw)) : startChips();
    // In-page confirmation: browser confirm() dialogs are blocked inside the artifact frame.
    showPanel(`
      <h2>開新遊戲？</h2>
      <p>由<b>東風東局</b>重新開始，${start ? `所有人返到起始籌碼 <b>$${start}</b>` : '所有人嘅輸贏歸零'}，枱面上嘅錢同戰績都會清除。</p>
      <p class="note">番數表同其他設定唔會變。</p>
      <div class="btns"><button class="btn ghost" id="ng-cancel">取消</button><button class="btn danger" id="ng-go">開新遊戲</button></div>`);
    $('ng-cancel').addEventListener('click', showSettings);
    $('ng-go').addEventListener('click', () => {
      settings = { ...settings, startChips: start };
      store.saveSettings(settings);
      store.saveMatch({ ...newMatch(), needDice: true }); // 起莊 decided by the dice after reload
      store.clearRound();
      location.reload(); // start cleanly: no half-played hand or pending decision carries over
    });
  });
}

// ---------------- choosing the game ----------------

// Switch games: each game keeps its own settings, chips and saved hand.
function pickGame(m) {
  store.saveMode(m);
  location.reload();
}

function showGamePicker(cancellable) {
  showPanel(`
    <h2>揀玩法</h2>
    <p>${APP_NAME}有兩種玩法，之後喺 ⚙️ 設定度隨時可以轉。兩邊嘅籌碼、戰績同番數表各自分開保存。</p>
    <div class="game-pick">
      <button class="btn pick${MODE === 'hk' ? ' cur' : ''}" data-game="hk"><b>廣東牌</b><small>十三張・3 番起糊・10 番爆棚・半辣上</small></button>
      <button class="btn pick${MODE === 'tw' ? ' cur' : ''}" data-game="tw"><b>台灣牌</b><small>十六張・底同每番・拉莊</small></button>
    </div>
    ${cancellable ? '<div class="btns"><button class="btn ghost" id="pick-cancel">取消</button></div>' : ''}`);
  for (const b of document.querySelectorAll('[data-game]')) {
    b.addEventListener('click', () => (b.dataset.game === MODE ? hidePanel() : pickGame(b.dataset.game)));
  }
  if (cancellable) $('pick-cancel').addEventListener('click', showSettings);
}

const switchGameHTML = () => `<h3>玩法</h3>
  <p>而家玩緊 <b>${GAME_NAMES[MODE]}</b>。<button class="btn ghost" id="f-switch" style="margin-left:6px">轉玩${GAME_NAMES[HK ? 'tw' : 'hk']}</button></p>`;
const wireSwitchGame = () => $('f-switch').addEventListener('click', () => showGamePicker(true));

// ---------------- 廣東牌 help + settings ----------------

function showHelpHK() {
  const R = rulesFor(stakesNow());
  const v = (n) => R.unit * fanValue(n, R.scale);
  const fans = [];
  for (let n = R.minFan; n <= R.limitFan; n++) fans.push(n);
  showPanel(`
    <h2>點樣玩</h2>
    <p><b>${APP_NAME}・廣東牌</b>（十三張）：你坐喺下面，對手係三個電腦（右邊下家、上面對家、左邊上家）。湊夠 <b>4 副牌 + 1 對眼</b>，而且夠 <b>${R.minFan} 番</b> 就食得糊。</p>
    <h3>操作</h3>
    <p>• 輪到你嗰陣，<b>撳一下</b>揀牌，<b>再撳一下</b>（或者撳「打出」）就打出去。<br>
    • 最右邊隔開嗰隻係啱啱摸到嘅牌。<br>
    • 有人打出你用得著嘅牌，就會出現 <b>食糊 / 槓 / 碰 / 上 / 過</b> 掣。淨係可以上上家嘅牌。<br>
    • 「食糊」／「自摸」掣淨係牌型啱<b>兼且夠番</b>先會出現（雞糊唔食得）。<br>
    • 牌上面有 <b style="color:#b8860b">●</b> 嘅，打出去就聽牌（只係牌型，未必夠番）。<br>
    • ${R.flowers === false ? "而家玩冇花（設定度改得）。" : "花牌會自動補花（設定度可以改做冇花）。"}其他人嘅暗槓蓋住，一局完先反開。<br>
    • <b>截糊</b>：幾家都食得同一隻牌，由出銃嗰個嘅下家數起，第一家食。<br>
    • 放過食得糊嘅牌（過水）之後，要等自己摸咗牌先可以再食人哋打嘅牌。</p>
    <h3>俾錢</h3>
    <p>• <b>${R.payMode === 'full' ? '全銃' : '半銃'}</b>：${R.payMode === 'full' ? '出銃嗰個俾晒（4 份）' : '出銃嗰個俾 2 份，其他兩家各俾 1 份'}；<b>自摸</b>三家各俾 2 份。<br>
    • 一份嘅錢睇番數（${R.scale === 'full' ? '全辣上' : '半辣上'}），${R.limitFan} 番爆棚：<br>
    ${fans.map((n) => `${n} 番 $${v(n)}`).join('・')}<br>
    ${R.bao9 ? '• <b>九張包</b>：有人已經落咗三副（九張）牌，你出銃俾佢，就由你一個人全包（4 份）。<br>' : ''}
    ${R.bao12 ? '• <b>十二張包</b>：你打牌俾人落第四副（十二張），之後佢自摸（6 份）或者你出銃俾佢，都係你全包；其他人出銃俾佢就唔關你事。<br>' : ''}
    • 莊家食糊或者流局就連莊（廣東牌莊家冇額外番）。番數表同錢喺 ⚙️ 設定度改。</p>
    <p class="note">遊戲入面嘅錢同籌碼全部係假嘅，純娛樂，唔涉及真錢。牌局同設定淨係儲喺你部機入面，唔會上網，亦唔會收集任何資料；刪除遊戲就會清走晒。</p>
    <p class="note ver">${APP_NAME}　版本 ${VERSION}</p>
    <div class="btns"><button class="btn" id="help-ok">開始玩</button></div>`);
  $('help-ok').addEventListener('click', () => {
    settings = { ...settings, seenHelp: true };
    store.saveSettings(settings);
    hidePanel();
  });
}

function showSettingsHK() {
  const cur = taiNow();
  const taiRow = (k) =>
    `<label><span>${TAI_NAMES[k]}</span><input type="number" inputmode="numeric" min="0" data-tai="${k}" value="${cur[k]}"${cur[k] !== TAI[k] ? ' class="changed"' : ''}></label>`;
  const taiRows = TAI_GROUPS.map((g) =>
    `<h4 class="taigroup">${g.name}</h4><div class="taitable">${g.keys.map(taiRow).join('')}</div>`).join('');
  const sel = (id, val, opts) => `<select id="${id}" style="width:auto">${opts.map(([v, n]) => `<option value="${v}" ${val === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  const chk = (id, on) => `<input id="${id}" type="checkbox" ${on ? 'checked' : ''} style="width:auto;transform:scale(1.4)">`;
  const s = match.stats;
  showPanel(`
    <h2>設定・廣東牌 <small class="ver">版本 ${VERSION}</small></h2>
    <div class="field"><label for="f-unit">每份幾錢</label><input id="f-unit" type="number" inputmode="numeric" min="1" value="${settings.unit}"></div>
    <div class="field"><label for="f-min">幾多番起糊</label><input id="f-min" type="number" inputmode="numeric" min="0" value="${settings.minFan}"></div>
    <div class="field"><label for="f-limit">幾多番爆棚</label><input id="f-limit" type="number" inputmode="numeric" min="1" value="${settings.limitFan}"></div>
    <div class="field"><label for="f-flowers">花</label>${sel('f-flowers', settings.flowers === false ? 'off' : 'on', [['on', '有花（144 隻牌，計花番）'], ['off', '冇花（136 隻牌，唔計花，冇「無花」番）']])}</div>
    <div class="field"><label for="f-scale">計法</label>${sel('f-scale', settings.scale, [['half', '半辣上（16、24、32、48…）'], ['full', '全辣上（每番翻一倍）']])}</div>
    <div class="field"><label for="f-pay">出銃</label>${sel('f-pay', settings.payMode, [['half', '半銃（出銃俾雙份，其他兩家俾一份）'], ['full', '全銃（出銃嗰個俾晒）']])}</div>
    <div class="field"><label for="f-bao9">九張包（出銃俾九張落地嘅人要全包）</label>${chk('f-bao9', settings.bao9)}</div>
    <div class="field"><label for="f-bao12">十二張包（供第四副嘅人包自摸）</label>${chk('f-bao12', settings.bao12)}</div>
    <div class="field"><label for="f-start">起始籌碼（每人開局有幾多錢；0 = 淨係顯示輸贏）</label><input id="f-start" type="number" inputmode="numeric" min="0" value="${startChips()}"></div>
    <div class="field"><label for="f-level">電腦難度</label>
      <select id="f-level">${Object.entries(LEVEL_NAMES).map(([k, n]) => `<option value="${k}" ${k === settings.level ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <p class="note">改咗嘅設定由下一局開始生效。</p>
    <h3>戰績</h3>
    <p>總局數 ${match.hands}　食糊 ${s.wins}（自摸 ${s.selfDraws}）　出銃 ${s.dealIns}　最大 ${s.biggestTai} 番</p>
    <h3>番數表 <small class="note">（撳數字就改得；0 = 唔計）</small></h3>
    ${taiRows}
    <div class="btns" style="justify-content:flex-start;margin-top:6px"><button class="btn ghost" id="f-tai-reset">番數還原預設</button></div>
    <p class="note">淨係上得上家；截糊；搶槓都得；過水唔食得糊（輪到自己摸牌先解除）；莊家永遠坐東風；莊家食糊或者流局連莊；冇留牌。</p>
    ${switchGameHTML()}
    <div class="btns">
      <button class="btn danger" id="f-reset">新遊戲</button>
      <button class="btn" id="f-save">完成</button>
    </div>`);
  wireSwitchGame();
  const num = (id, d, min = 0) => {
    const el = id.startsWith('[') ? document.querySelector(id) : $(id);
    const raw = el.value.trim();
    const v = Number(raw);
    return raw !== '' && Number.isFinite(v) && v >= min ? Math.round(v) : d;
  };
  $('f-save').addEventListener('click', () => {
    const minFan = num('f-min', settings.minFan);
    const limitFan = Math.max(num('f-limit', settings.limitFan, 1), minFan);
    settings = { ...settings, unit: num('f-unit', settings.unit, 1), minFan, limitFan,
      scale: $('f-scale').value, payMode: $('f-pay').value, bao9: $('f-bao9').checked, bao12: $('f-bao12').checked, flowers: $('f-flowers').value === 'on',
      level: $('f-level').value, startChips: num('f-start', startChips()) };
    const tai = {};
    for (const el of document.querySelectorAll('[data-tai]')) {
      const k = el.dataset.tai;
      const v = num(`[data-tai="${k}"]`, cur[k]);
      if (v !== TAI[k]) tai[k] = v; // store only what differs from the defaults
    }
    settings.tai = tai;
    store.saveSettings(settings);
    hidePanel();
    render();
  });
  $('f-tai-reset').addEventListener('click', () => {
    for (const el of document.querySelectorAll('[data-tai]')) { el.value = TAI[el.dataset.tai]; el.classList.remove('changed'); }
  });
  $('f-reset').addEventListener('click', () => {
    const start = num('f-start', startChips());
    showPanel(`
      <h2>開新遊戲？</h2>
      <p>廣東牌由<b>東風東局</b>重新開始，${start ? `所有人返到起始籌碼 <b>$${start}</b>` : '所有人嘅輸贏歸零'}，戰績都會清除。台灣牌唔受影響。</p>
      <p class="note">番數表同其他設定唔會變。</p>
      <div class="btns"><button class="btn ghost" id="ng-cancel">取消</button><button class="btn danger" id="ng-go">開新遊戲</button></div>`);
    $('ng-cancel').addEventListener('click', showSettings);
    $('ng-go').addEventListener('click', () => {
      settings = { ...settings, startChips: start };
      store.saveSettings(settings);
      store.saveMatch({ ...newMatch(), needDice: true });
      store.clearRound();
      location.reload();
    });
  });
}

// ---------------- dice 擲骰 ----------------

const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const roll3 = () => [0, 0, 0].map(() => 1 + Math.floor(Math.random() * 6));
// Chinese dice: the 1 and the 4 are red.
const dieHTML = (v) => `<span class="die">${Array.from({ length: 9 }, (_, i) =>
  `<i class="${PIPS[v].includes(i) ? `pip${v === 1 || v === 4 ? ' red' : ''}` : ''}"></i>`).join('')}</span>`;
const diceHTML = (vals) => `<span class="dice">${vals.map(dieHTML).join('')}</span>`;

// Spin the dice in `el` for ~0.9 s, then show `final`. Hidden tabs skip straight to the result.
function spinDice(el, final, done) {
  if (document.hidden) { el.innerHTML = diceHTML(final); done(); return; }
  el.classList.add('rolling');
  sfx.dice();
  let n = 0;
  const tick = () => {
    if (++n < 10 && !document.hidden) { el.innerHTML = diceHTML(roll3()); setTimeout(tick, 85); return; }
    el.classList.remove('rolling');
    el.innerHTML = diceHTML(final);
    done();
  };
  tick();
}

// 擲骰定起莊: the player rolls three dice; count the total counter-clockwise from the player.
function rollForDealer() {
  return new Promise((resolve) => {
    showPanel(`
      <h2>擲骰定莊</h2>
      <p>擲三粒骰，由你開始逆時針數（你 → ${NAMES[1]} → ${NAMES[2]} → ${NAMES[3]}），數到邊個，邊個就起莊。</p>
      <div class="dice-stage" id="dice-stage">${diceHTML([6, 6, 6])}</div>
      <p class="dice-result" id="dice-result"></p>
      <div class="btns"><button class="btn" id="dice-go">擲骰</button></div>`);
    $('dice-go').addEventListener('click', () => {
      $('dice-go').disabled = true;
      const final = roll3();
      const seat = dealerFromDice(final, 0);
      spinDice($('dice-stage'), final, () => {
        const total = final.reduce((a, b) => a + b, 0);
        $('dice-result').innerHTML = `擲出 <b>${total}</b> 點 → <b>${NAMES[seat]}</b> 起莊（東）`;
        const go = $('dice-go');
        go.textContent = '開始';
        go.disabled = false;
        go.onclick = () => { hidePanel(); resolve(seat); };
      });
    }, { once: true });
  });
}

// Each hand the dealer rolls to open the wall (cosmetic).
function diceToast(dealer) {
  if (document.hidden) return;
  const el = document.createElement('div');
  el.className = 'dice-toast';
  el.innerHTML = `<div class="dt-dice"></div><div class="dt-text"></div>`;
  document.body.appendChild(el);
  const final = roll3();
  spinDice(el.querySelector('.dt-dice'), final, () => {
    el.querySelector('.dt-text').textContent = `${NAMES[dealer]} 擲骰 ${final.reduce((a, b) => a + b, 0)} 點`;
    setTimeout(() => el.remove(), 900);
  });
}

// ---------------- boot ----------------

setMuted(settings.muted);
$('btn-mute').textContent = settings.muted ? '🔇' : '🔊';

// Any failure while restoring or running a hand: drop the saved hand and deal a fresh one.
let recoveries = 0;
function recover(err) {
  console.error(err);
  running = false;
  humanResolve = null;
  store.clearRound();
  if (++recoveries <= 3) startHand();
}
const origRun = run;
run = () => origRun().catch(recover);

const bootGame = () => {
const validSave = (d) => d && Array.isArray(d.players) && d.players.length === 4 && Array.isArray(d.wall) &&
  typeof d.phase === 'string' && d.phase !== 'over' && d.players.every((p) => Array.isArray(p.hand) && Array.isArray(p.melds));
const saved = store.loadRound();
if (validSave(saved)) {
  try {
    round = Round.fromJSON(saved, rulesFor(saved.stakes ?? stakesNow()));
    run();
  } catch (err) { recover(err); }
} else if (match.needDice) {
  if (saved) store.clearRound();
  rollForDealer().then((seat) => {
    match = newMatch({ startDealer: seat });
    store.saveMatch(match);
    startHand();
    if (!settings.seenHelp) showHelp();
  });
} else {
  if (saved) store.clearRound();
  startHand();
}
if (!settings.seenHelp && !match.needDice) showHelp();
};
if (MODE) bootGame(); else showGamePicker(false);
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* offline support is optional */ });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

// Debug / scripted-play handle.
window.__mahjong = {
  mode: MODE, pickGame,
  get round() { return round; }, get match() { return match; }, settings: () => settings,
  act: (a) => humanResolve && humanResolve(a),
};

// One hand of Taiwanese 16-tile mahjong as a pure state machine.
//
// Seats 0–3 play in increasing order (0 → 1 → 2 → 3). Seat winds are fixed:
// seat s has wind s (0 東 … 3 北). The engine never knows who is human:
// callers ask `pending()` who must decide and what they may do, then `act()`.
//
// Actions:
//   { type: 'discard', tile }      own turn
//   { type: 'hu' }                 own turn (自摸) or on a claim/robKong window (illegal → 詐胡)
//   { type: 'angang', tile }       own turn, four in hand
//   { type: 'jiagang', tile }      own turn, exposed pung + fourth in hand
//   { type: 'pung' } { type: 'kong' } { type: 'chow', tile: lowest } { type: 'pass' }   claim window

import { fullSet, toCounts, isSuited, rankOf } from './tiles.js';
import { shuffle } from './rng.js';
import { isWinAny, waitsAny } from './hand.js';
import { scoreHand } from './scoring.js';
import { DEFAULT_RULES } from './rules.js';

const next = (s) => (s + 1) % 4;

export class Round {
  constructor({ rng, wall, dealer = 0, roundWind = 0, streak = 0, rules = DEFAULT_RULES } = {}) {
    this.rules = rules;
    this.wall = wall ? wall.slice() : shuffle(fullSet().filter((t) => rules.flowers !== false || t < 34), rng);
    this.front = 0;
    this.back = this.wall.length;
    this.dealer = dealer;
    this.roundWind = roundWind;
    this.streak = streak;
    this.players = [0, 1, 2, 3].map(() => ({
      hand: [], melds: [], flowers: [], discards: [], turns: 0, lastDrawn: null, declared: false,
    }));
    this.phase = 'deal';
    this.turn = dealer;
    this.lastDiscard = null;
    this.claimWindow = null; // { tile, from, options: {seat: [actions]}, responses: {seat: action}, kind }
    this.claimsHappened = false;
    this.discardCount = 0;
    this.kongDraw = false;   // last draw was a replacement (kong or flower) → 槓上開花
    this.kongFrom = null;    // discarder of the 明槓 tile that led to this replacement draw
    this.passedHu = [false, false, false, false]; // 過水
    this.penalties = [];
    this.bonuses = [];       // 即時收錢: [{ type: 'angang'|'flowerSet'|'chase', seat }]
    this.chain = null;       // 追: { tile, start, count, next } run of identical consecutive discards     // seats that called a false 胡 while someone else really won
    this.result = null;
    this.log = [];
    this._deal();
  }

  get remaining() { return this.back - this.front; }
  get canDraw() { return this.remaining > this.rules.reserve; }

  // ---------- dealing ----------

  _deal() {
    const size = this.rules.handSize ?? 16; // 16 台灣牌, 13 廣東牌
    for (let k = 0; k < size; k++) {
      for (let i = 0; i < 4; i++) this.players[(this.dealer + i) % 4].hand.push(this.wall[this.front++]);
    }
    const d = this.players[this.dealer];
    d.hand.push(this.wall[this.front++]);
    d.lastDrawn = d.hand.at(-1);
    for (let i = 0; i < 4; i++) {
      const s = (this.dealer + i) % 4;
      const p = this.players[s];
      let f;
      while ((f = p.hand.findIndex((t) => t >= 34)) !== -1) {
        const flower = p.hand.splice(f, 1)[0];
        p.flowers.push(flower);
        this._flowerSetCheck(s, flower);
        this._emit({ type: 'flower', seat: s, tile: flower });
        const t = this.wall[--this.back];
        p.hand.push(t);
        if (s === this.dealer) { p.lastDrawn = t; this.kongDraw = true; }
      }
    }
    this.phase = 'turn';
    this.turn = this.dealer;
    d.turns = 1;
    this._checkFlowerSpecials(null);
  }

  _emit(e) { this.log.push(e); }

  // ---------- queries ----------

  // 門風 rotates with the dealer: the dealer is always 東.
  seatWind(seat) { return (seat - this.dealer + 4) % 4; }

  setsNeeded(seat) { return Math.floor((this.rules.handSize ?? 16) / 3) - this.players[seat].melds.length; }

  canWinWith(seat, extra = null) {
    const p = this.players[seat];
    const c = toCounts(p.hand);
    if (extra !== null) c[extra]++;
    return isWinAny(c, this.setsNeeded(seat), this.rules);
  }

  // 廣東牌: a hand must also reach 起糊 (rules.minFan) to be allowed to win.
  _fanOk(seat, { extra = null, selfDraw, flags }) {
    if (!this.rules.minFan) return true;
    const p = this.players[seat];
    const score = scoreHand({
      concealed: extra === null ? p.hand.slice() : [...p.hand, extra], melds: p.melds, winTile: extra ?? p.lastDrawn,
      selfDraw, seatWind: this.seatWind(seat), roundWind: this.roundWind, flowers: p.flowers, flags,
    }, this.rules);
    return !!score && score.tai >= this.rules.minFan;
  }

  _selfFlags(seat) {
    const p = this.players[seat];
    const flags = { kongBloom: this.kongDraw, lastTile: !this.canDraw };
    if (!this.claimsHappened && p.turns === 1) {
      if (seat === this.dealer) flags.heaven = true; else flags.earth = true;
    }
    return flags;
  }

  _claimFlags(kind, from) {
    if (kind === 'robKong') return { robKong: true };
    const flags = {};
    if (!this.canDraw) flags.lastDiscard = true;
    if (this.lastDiscard?.afterKong) flags.kongDiscard = true;
    if (!this.claimsHappened && this.discardCount === 1 && from === this.dealer) flags.human = true;
    return flags;
  }

  _canSelfHu(seat) {
    return this.players[seat].lastDrawn !== null && this.canWinWith(seat) &&
      this._fanOk(seat, { selfDraw: true, flags: this._selfFlags(seat) });
  }

  // Who must decide now, and their legal options.
  pending() {
    if (this.phase === 'turn') return { [this.turn]: this._turnOptions(this.turn) };
    if (this.phase === 'claim' || this.phase === 'robKong') {
      const out = {};
      for (const [s, opts] of Object.entries(this.claimWindow.options)) {
        if (!(s in this.claimWindow.responses)) out[s] = opts;
      }
      return out;
    }
    return {};
  }

  _turnOptions(seat) {
    const p = this.players[seat];
    const opts = [];
    // After 吃/碰 you must discard: 自摸 needs a tile you just drew.
    if (this._canSelfHu(seat)) opts.push({ type: 'hu' });
    const c = toCounts(p.hand);
    // 報聽: after declaring, the hand is frozen — discard whatever you draw.
    if (p.declared) {
      const t = p.lastDrawn ?? p.hand.at(-1);
      opts.push({ type: 'discard', tile: t });
      return opts;
    }
    if (this.canDraw) {
      for (let t = 0; t < 34; t++) if (c[t] === 4) opts.push({ type: 'angang', tile: t });
      for (const m of p.melds) if (m.type === 'pung' && c[m.tile] > 0) opts.push({ type: 'jiagang', tile: m.tile });
    }
    for (let t = 0; t < 34; t++) if (c[t] > 0) opts.push({ type: 'discard', tile: t });
    // 報聽 is possible with no 吃/碰 (any kong — 暗槓, 明槓, 加槓 — is fine)
    // if the discard leaves the hand ready.
    if (this.rules.tai.declaredReady && p.melds.every((m) => m.type === 'kong')) {
      const sets = this.setsNeeded(seat);
      for (let t = 0; t < 34; t++) {
        if (!c[t]) continue;
        c[t]--;
        if (waitsAny(c, sets, this.rules).length) opts.push({ type: 'discard', tile: t, declare: true });
        c[t]++;
      }
    }
    return opts;
  }

  _claimOptions(seat, tile, from, kind = 'claim') {
    const opts = [];
    const blocked = this.rules.passWater && this.passedHu[seat];
    if (!blocked && this.canWinWith(seat, tile) &&
      this._fanOk(seat, { extra: tile, selfDraw: false, flags: this._claimFlags(kind, from) })) opts.push({ type: 'hu' });
    if (this.canDraw && !this.players[seat].declared) {
      const c = toCounts(this.players[seat].hand);
      if (c[tile] >= 2) opts.push({ type: 'pung' });
      if (c[tile] >= 3) opts.push({ type: 'kong' });
      if (seat === next(from) && isSuited(tile)) {
        const r = rankOf(tile);
        for (const low of [tile - 2, tile - 1, tile]) {
          const lr = r - (tile - low);
          if (lr < 1 || lr > 7) continue;
          const need = [low, low + 1, low + 2].filter((x) => x !== tile);
          if (need.every((x) => c[x] > 0)) opts.push({ type: 'chow', tile: low });
        }
      }
    }
    if (opts.length) opts.push({ type: 'pass' });
    return opts;
  }

  // ---------- actions ----------

  act(seat, action) {
    seat = Number(seat);
    const pend = this.pending();
    if (!(seat in pend)) throw new Error(`seat ${seat} is not to act (phase ${this.phase})`);
    const start = this.log.length;
    if (this.phase === 'turn') this._actTurn(seat, action);
    else this._actClaim(seat, action);
    return this.log.slice(start);
  }

  _actTurn(seat, a) {
    const p = this.players[seat];
    if (a.type === 'hu') {
      if (!this._canSelfHu(seat)) {
        if (!this.rules.falseWin) throw new Error('illegal hu (詐胡 is off)');
        return this._falseWin(seat);
      }
      const winTile = p.lastDrawn;
      const flags = this._selfFlags(seat);
      // 槓上開花 after a 明槓: the player who discarded the kong tile pays alone.
      if (this.kongDraw && this.kongFrom !== null && this.rules.openKongPayer) {
        return this._win([seat], { selfDraw: true, payer: this.kongFrom, winTile, flags, payAlone: true });
      // (scored as a discard win: 槓上開花 counts, 自摸 does not)
      }
      return this._win([seat], { selfDraw: true, payer: null, winTile, flags });
    }
    if (a.type === 'discard') {
      const i = p.hand.indexOf(a.tile);
      if (i === -1) throw new Error('tile not in hand');
      if (p.declared && a.tile !== (p.lastDrawn ?? p.hand.at(-1))) throw new Error('declared: must discard the drawn tile');
      if (a.declare) {
        if (!this._turnOptions(seat).some((o) => o.declare && o.tile === a.tile)) throw new Error('cannot declare 聽');
        p.declared = true;
        // 天聽 (dealer) / 地聽 (non-dealer): declared on your very first discard, nobody has claimed yet.
        p.declareKind = !this.claimsHappened && p.turns === 1 ? (seat === this.dealer ? 'heaven' : 'earth') : 'normal';
        this._emit({ type: 'declare', seat });
      }
      p.hand.splice(i, 1);
      p.discards.push(a.tile);
      p.lastDrawn = null;
      const afterKong = this.kongDraw && this.kongReal; // 槓上炮 needs a real kong (not just 補花)
      this.kongDraw = false;
      this.kongFrom = null;
      this.discardCount++;
      this.lastDiscard = { tile: a.tile, from: seat, afterKong };
      // 追: same tile discarded by four players in a row (台灣牌 only).
      if (this.rules.variant !== 'hk') {
        if (this.chain && this.chain.tile === a.tile && this.chain.next === seat) this.chain.count++;
        else this.chain = { tile: a.tile, start: seat, count: 1 };
        this.chain.next = next(seat);
        if (this.chain.count === 4) {
          this.bonuses.push({ type: 'chase', seat: this.chain.start });
          this._emit({ type: 'chase', seat: this.chain.start, tile: a.tile });
          this.chain = null;
        }
      }
      this._emit({ type: 'discard', seat, tile: a.tile });
      return this._openClaims(a.tile, seat, 'claim');
    }
    if (a.type === 'angang') {
      if (p.hand.filter((t) => t === a.tile).length !== 4) throw new Error('no angang');
      p.hand = p.hand.filter((t) => t !== a.tile);
      p.melds.push({ type: 'kong', tile: a.tile, concealed: true });
      if (this.rules.variant !== 'hk') this.bonuses.push({ type: 'angang', seat });
      this.claimsHappened = true;
      this._emit({ type: 'angang', seat, tile: a.tile });
      return this._draw(seat, { fromBack: true, afterKong: true });
    }
    if (a.type === 'jiagang') {
      const m = p.melds.find((x) => x.type === 'pung' && x.tile === a.tile);
      if (!m || !p.hand.includes(a.tile)) throw new Error('no jiagang');
      this._emit({ type: 'jiagang-try', seat, tile: a.tile });
      return this._openClaims(a.tile, seat, 'robKong');
    }
    throw new Error(`bad turn action ${a.type}`);
  }

  _openClaims(tile, from, kind) {
    const options = {};
    for (let s = 0; s < 4; s++) {
      if (s === from) continue;
      let o = this._claimOptions(s, tile, from, kind);
      if (kind === 'robKong') o = o.some((x) => x.type === 'hu') ? [{ type: 'hu' }, { type: 'pass' }] : [];
      if (o.length) options[s] = o;
    }
    this.claimWindow = { tile, from, options, responses: {}, kind };
    this.phase = kind;
    if (!Object.keys(options).length) return this._resolveClaims();
  }

  _actClaim(seat, a) {
    const w = this.claimWindow;
    const legal = w.options[seat];
    if (a.type !== 'hu' && !legal.some((o) => o.type === a.type && (o.tile === undefined || o.tile === a.tile))) {
      throw new Error(`illegal claim ${a.type}`);
    }
    if (a.type === 'hu' && !legal.some((o) => o.type === 'hu')) {
      if (!this.rules.falseWin) throw new Error('illegal hu (詐胡 is off)');
      // Someone else really can win this tile: the false caller is fined, the hand goes on.
      const realWin = Object.entries(w.options).some(([s, o]) => Number(s) !== seat &&
        o.some((x) => x.type === 'hu') && (!(s in w.responses) || w.responses[s].type === 'hu'));
      if (!realWin) {
        const blockedByPassWater = this.rules.passWater && this.passedHu[seat] && this.canWinWith(seat, w.tile);
        return this._falseWin(seat, blockedByPassWater ? 'passWater' : undefined);
      }
      this.penalties.push(seat);
      this._emit({ type: 'falseWin', seat });
      a = { type: 'pass' };
    }
    if (a.type !== 'hu' && legal.some((o) => o.type === 'hu')) this.passedHu[seat] = true;
    w.responses[seat] = a;
    if (Object.keys(w.responses).length === Object.keys(w.options).length) this._resolveClaims();
  }

  _resolveClaims() {
    const w = this.claimWindow;
    const order = [1, 2, 3].map((k) => (w.from + k) % 4);
    const by = (type) => order.filter((s) => w.responses[s]?.type === type);
    let winners = by('hu');
    if (this.rules.headBump) winners = winners.slice(0, 1); // 截糊
    if (winners.length) {
      const flags = this._claimFlags(w.kind, w.from);
      if (w.kind === 'robKong') {
        const p = this.players[w.from];
        p.hand.splice(p.hand.indexOf(w.tile), 1);
      } else {
        this.players[w.from].discards.pop();
      }
      return this._win(winners, { selfDraw: false, payer: w.from, winTile: w.tile, flags });
    }
    this.claimWindow = null;
    if (w.kind === 'robKong') {
      const p = this.players[w.from];
      p.hand.splice(p.hand.indexOf(w.tile), 1);
      p.melds.find((x) => x.type === 'pung' && x.tile === w.tile).type = 'kong';
      this.claimsHappened = true;
      this._emit({ type: 'jiagang', seat: w.from, tile: w.tile });
      return this._draw(w.from, { fromBack: true, afterKong: true });
    }
    const taker = [...by('kong'), ...by('pung'), ...by('chow')][0];
    if (taker === undefined) return this._draw(next(w.from), { newTurn: true });
    const a = w.responses[taker];
    const p = this.players[taker];
    const take = (tiles) => { for (const t of tiles) p.hand.splice(p.hand.indexOf(t), 1); };
    this.players[w.from].discards.pop();
    this.lastDiscard = null;
    this.chain = null;
    this.claimsHappened = true;
    p.turns++;
    if (a.type === 'kong') {
      take([w.tile, w.tile, w.tile]);
      p.melds.push({ type: 'kong', tile: w.tile, concealed: false, from: w.from });
      this._emit({ type: 'kong', seat: taker, tile: w.tile, from: w.from });
      return this._draw(taker, { fromBack: true, afterKong: true, kongFrom: w.from });
    }
    if (a.type === 'pung') {
      take([w.tile, w.tile]);
      p.melds.push({ type: 'pung', tile: w.tile, concealed: false, from: w.from });
    } else {
      const need = [a.tile, a.tile + 1, a.tile + 2];
      need.splice(need.indexOf(w.tile), 1);
      take(need);
      p.melds.push({ type: 'chow', tile: a.tile, concealed: false, from: w.from, claimed: w.tile });
    }
    this._emit({ type: a.type, seat: taker, tile: w.tile, from: w.from });
    p.lastDrawn = null;
    this.phase = 'turn';
    this.turn = taker;
  }

  // Draw for `seat` (from the back after a kong). Flowers are revealed and replaced.
  _draw(seat, { fromBack = false, afterKong = false, newTurn = false, kongFrom = null }) {
    const byKong = afterKong; // a flower replacement also sets afterKong below; remember if a kong started it
    const p = this.players[seat];
    if (newTurn) p.turns++;
    this.passedHu[seat] = false;
    for (;;) {
      if (!this.canDraw) return this._exhausted();
      const t = fromBack ? this.wall[--this.back] : this.wall[this.front++];
      if (t >= 34) {
        p.flowers.push(t);
        this._flowerSetCheck(seat, t);
        this._emit({ type: 'flower', seat, tile: t });
        if (this._checkFlowerSpecials(seat)) return;
        fromBack = true;
        afterKong = true; // a flower replacement also counts for 槓上開花
        continue;
      }
      p.hand.push(t);
      p.lastDrawn = t;
      this.kongDraw = afterKong;
      this.kongReal = byKong;
      this.kongFrom = afterKong ? kongFrom : null;
      this._emit({ type: 'draw', seat });
      this.phase = 'turn';
      this.turn = seat;
      return;
    }
  }

  // 八仙過海 (one seat holds all 8) / 七搶一 (7 vs 1). Returns true if the hand ended.
  _checkFlowerSpecials(drawer) {
    const counts = this.players.map((p) => p.flowers.length);
    const eight = counts.indexOf(8);
    // A value of 0 means the table doesn't play that hand.
    if (eight !== -1 && this.rules.tai.eightFlowers) {
      this._win([eight], { selfDraw: true, payer: null, special: 'eightFlowers' });
      return true;
    }
    const seven = counts.indexOf(7);
    const one = counts.indexOf(1);
    if (seven !== -1 && one !== -1 && this.rules.tai.sevenRobOne) {
      this._win([seven], { selfDraw: false, payer: one, special: 'sevenRobOne' });
      return true;
    }
    return false;
  }

  // 花槓: completing all four of 春夏秋冬 or 梅蘭竹菊 pays on the spot (once per set).
  _flowerSetCheck(seat, flower) {
    const base = flower < 38 ? 34 : 38;
    const fl = this.players[seat].flowers;
    if ([0, 1, 2, 3].every((k) => fl.includes(base + k))) {
      this.bonuses.push({ type: 'flowerSet', seat });
      this._emit({ type: 'flowerSet', seat });
    }
  }

  // 青龍 (即時收錢): at hand end, anyone holding 1–9 of one suit (melds included) collects.
  _dragonBonuses() {
    if (!this.rules.instant?.dragon) return;
    this.players.forEach((p, seat) => {
      const tiles = [...p.hand];
      for (const m of p.melds) {
        if (m.type === 'chow') tiles.push(m.tile, m.tile + 1, m.tile + 2);
        else tiles.push(m.tile);
      }
      for (let s = 0; s < 3; s++) {
        if ([0, 1, 2, 3, 4, 5, 6, 7, 8].every((r) => tiles.includes(s * 9 + r))) {
          this.bonuses.push({ type: 'dragon', seat });
          this._emit({ type: 'dragon', seat });
        }
      }
    });
  }

  // payAlone: scored as 自摸 but only `payer` pays (槓上開花 off a 明槓).
  _win(seats, { selfDraw, payer, winTile = null, flags = {}, special, payAlone = false }) {
    const winners = seats.map((seat, i) => {
      const p = this.players[seat];
      const concealed = selfDraw || special ? p.hand.slice() : [...p.hand, winTile];
      const score = scoreHand({
        concealed, melds: p.melds, winTile, selfDraw: selfDraw && !payAlone, seatWind: this.seatWind(seat), roundWind: this.roundWind,
        flowers: p.flowers, flags: { ...flags, declared: p.declared, declareKind: p.declareKind }, special,
      }, this.rules);
      // 一炮多響: the one physical tile goes to the first winner; others score with it.
      if (!special && winTile !== null && !selfDraw && i === 0) p.hand.push(winTile);
      return { seat, tai: score.tai, items: score.items };
    });
    this._dragonBonuses();
    this.phase = 'over';
    this.claimWindow = null;
    const bao = special ? null : this._bao(seats[0], selfDraw, payer);
    this.result = { type: 'win', winners, ...(bao !== null ? { bao } : {}), selfDraw: special ? special === 'eightFlowers' : selfDraw && !payAlone,
      payer, winTile, special: special ?? null, kongPay: payAlone, penalties: this.penalties.slice(),
      bonuses: this.bonuses.slice() };
    this._emit({ type: 'win', seats, selfDraw, payer, tile: winTile, special });
  }

  // 廣東牌 包: 九張 — shooting into a hand with 3+ exposed melds, the shooter pays all;
  // 十二張 — whoever fed the 4th exposed meld pays all when that hand self-draws (or they shoot).
  _bao(seat, selfDraw, payer) {
    if (this.rules.variant !== 'hk') return null;
    const exposed = this.players[seat].melds.filter((m) => !m.concealed);
    const feeder = exposed.length >= 4 ? exposed[3].from ?? null : null;
    if (selfDraw) return this.rules.bao12 && feeder !== null ? feeder : null;
    if (payer === null || payer === undefined) return null;
    if (this.rules.bao9 && exposed.length >= 3) return payer;
    if (this.rules.bao12 && feeder === payer) return payer;
    return null;
  }

  _falseWin(seat, reason) {
    this.phase = 'over';
    this.claimWindow = null;
    this.result = { type: 'falseWin', seat, ...(reason ? { reason } : {}), bonuses: this.bonuses.slice() };
    this._emit({ type: 'falseWin', seat });
  }

  _exhausted() {
    this._dragonBonuses();
    this.phase = 'over';
    this.claimWindow = null;
    this.result = { type: 'draw', bonuses: this.bonuses.slice() };
    this._emit({ type: 'exhausted' });
  }

  // ---------- persistence ----------

  toJSON() {
    const { rules, ...rest } = this;
    return { ...rest };
  }

  static fromJSON(data, rules = DEFAULT_RULES) {
    const r = Object.create(Round.prototype);
    Object.assign(r, { kongFrom: null, passedHu: [false, false, false, false], penalties: [], bonuses: [], chain: null }, structuredClone(data), { rules });
    return r;
  }
}

// House rules. Every number her table might change lives here.
// Values are the "standard" Taiwanese 16-tile list (pending her confirmation).

// The researched "standard" Taiwanese values (kept for the rule tests).
export const STANDARD_TAI = {
  dealer: 1,            // 莊家 (per transaction involving the dealer)
  streak: 2,            // 連莊: + this per consecutive dealer hand (house: 連1 = 3, 連2 = 5, 連3 = 7 …)
  selfDraw: 1,          // 自摸
  concealed: 1,         // 門清
  concealedSelfDraw: 3, // 門清自摸 / 不求人 (replaces 門清 + 自摸)
  concealedPingSelfDraw: 6, // 門清平胡自摸 (replaces 門清自摸; placeholder value, her table to confirm)
  declaredReady: 7,     // 聽牌 (報聽): declared ready while concealed, then won (placeholder value)
  allClaimed: 2,        // 全求人
  kongBloom: 1,         // 槓上開花
  lastTile: 1,          // 海底撈月
  lastDiscard: 1,       // 河底撈魚
  robKong: 1,           // 搶槓
  singleWait: 1,        // 獨聽 (邊張 / 中洞 / 單吊)
  pingHu: 2,            // 平胡
  allPungs: 4,          // 碰碰胡
  halfFlush: 4,         // 混一色
  fullFlush: 8,         // 清一色
  allHonors: 16,        // 字一色
  dragonPung: 2,        // 三元牌 (each pung of 中/發/白; house rule 2)
  smallDragons: 4,      // 小三元
  bigDragons: 8,        // 大三元
  roundWind: 1,         // 圈風
  seatWind: 1,          // 門風
  smallWinds: 8,        // 小四喜
  bigWinds: 16,         // 大四喜
  concealed2: 0,        // 二暗刻 (not in the standard list)
  concealed3: 2,        // 三暗刻
  concealed4: 5,        // 四暗刻
  concealed5: 8,        // 五暗刻
  seatFlower: 0,        // 正花 (each; only used when 見花見台 is 0)
  flowerSet: 5,         // 花槓 / 一台花 (per full set of four; its flowers aren't counted again)
  eightFlowers: 8,      // 八仙過海
  sevenRobOne: 8,       // 七搶一
  heaven: 24,           // 天胡
  earth: 16,            // 地胡
  human: 8,             // 人胡
  // ---- special shapes (17 concealed tiles; 0 = not played, can't win with it) ----
  shiliuBuda: 8,        // 十六不搭 (definition: DEFAULT_RULES.bdMode)
  ligu: 8,              // 嚦咕嚦咕 (7 pairs + 1 triplet)
  thirteen: 16,         // 十三么 (16-tile form: 13 orphans + pair + 1 set)
  // ---- more patterns ----
  dragonStraight: 2,    // 一條龍（明龍）: 123 456 789 one suit, at least one chow claimed
  concealedDragon: 3,   // 一條龍（暗龍）: all three chows concealed (placeholder value)
  mixedStraight: 1,     // 雜龍 (123 456 789 across three suits)
  threeColorChow: 2,    // 三色同順 (replaces 姊妹)
  sisters: 1,           // 姊妹 (same chow in two suits, e.g. 234筒 + 234條; each)
  threeColorPung: 2,    // 三色同刻
  pureDouble: 1,        // 一般高 (two identical chows)
  twoDragons: 3,        // 雙龍抱 (two 一般高; replaces 一般高)
  tripleChow: 6,        // 一色三同順 (replaces 一般高/雙龍抱)
  oldYoung: 1,          // 老少 (123 + 789 same suit, each)
  allSisters: 0,        // 全姊妹 (house): 平糊 where every chow is 姊妹 or 一般高 with another
  outsideHand: 2,       // 全帶么
  allSimples: 1,        // 斷么九
  noHonors: 1,          // 無字
  noFlowers: 1,         // 無花
  noHonorsNoFlowers: 2, // 無字無花 (replaces 無字 + 無花)
  pair258: 1,           // 二五八將
  allTermHonors: 4,     // 混老頭 (replaces 全帶么, 碰碰胡)
  allTerminals: 16,     // 清老頭 (replaces 混老頭, 全帶么, 碰碰胡)
  allGreen: 16,         // 綠一色 (replaces 混一色/清一色)
  nineGates: 16,        // 九蓮寶燈 (replaces 清一色, 門清)
  fourInOne: 1,         // 四歸一 (each)
  openKong: 0,          // 明槓 / 加槓 (per kong; not in the standard list)
  closedKong: 0,        // 暗槓 (per kong; not in the standard list)
  threeKongs: 2,        // 三槓
  fourKongs: 4,         // 四槓
  fiveKongs: 8,         // 五槓
  threeWinds: 2,        // 三風刻 (replaces 圈風/門風)
  fiveGates: 1,         // 五門齊
  missingSuit: 1,       // 缺一門
  // ---- more situations ----
  halfClaimed: 1,       // 半求人 (all 5 exposed, 自摸; replaces 自摸)
  heavenReady: 8,       // 天聽 (dealer declares on first discard; replaces 聽牌)
  earthReady: 4,        // 地聽 (non-dealer declares on first discard; replaces 聽牌)
  kongDiscard: 1,       // 槓上炮 (win on the discard right after the discarder's kong)
  // ---- alternative modes (0 = off) ----
  anyFlower: 1,         // 見花見台 (every flower; house rule — replaces 正花)
  zeroTai: 5,           // 雞胡（屁胡）: a win worth at most 1 台 (only a flower or 無花) — placeholder value
  anyWind: 1,           // 見風見台 (every wind pung; house rule — 圈風/門風 add on top: 東圈東位碰東 = 3)
};

// Her table (entered in the in-game settings, Dec 2026). These are the game's defaults;
// "台數還原預設" restores them.
export const HOUSE_TAI = {
  ...STANDARD_TAI,
  // 整副牌型
  pingHu: 5, concealedPingSelfDraw: 12, allPungs: 30, halfFlush: 30, fullFlush: 70, allHonors: 100,
  allGreen: 0, nineGates: 0, allTermHonors: 0, allTerminals: 0, outsideHand: 30, allSimples: 5,
  missingSuit: 5, fiveGates: 10, noHonors: 1, noFlowers: 1, noHonorsNoFlowers: 5, smallDragons: 20,
  threeWinds: 30, smallWinds: 50, bigWinds: 100, concealed3: 10, concealed4: 20, concealed5: 100,
  threeKongs: 0, fourKongs: 0, fiveKongs: 0, concealedDragon: 15, dragonStraight: 10, mixedStraight: 0,
  threeColorChow: 10, threeColorPung: 10, twoDragons: 0, tripleChow: 10, allClaimed: 15, halfClaimed: 7,
  shiliuBuda: 30, ligu: 40, thirteen: 100, heaven: 100, earth: 100,
  heavenReady: 30, earthReady: 20, eightFlowers: 0, sevenRobOne: 50, zeroTai: 20,
  // 散番
  dealer: 1, streak: 2, selfDraw: 1, concealed: 5, concealedSelfDraw: 7, declaredReady: 10, singleWait: 2,
  kongBloom: 1, kongDiscard: 1, lastTile: 1, lastDiscard: 1, robKong: 1,
  dragonPung: 2, roundWind: 1, seatWind: 1, anyWind: 1, pureDouble: 5, sisters: 3, oldYoung: 3,
  pair258: 0, fourInOne: 5, seatFlower: 2, flowerSet: 0, anyFlower: 0,
  // follow-up answers (Dec 2026)
  eightFlowers: 80, pair258: 2, nineGates: 100, allTermHonors: 80, allTerminals: 100, twoDragons: 0,
  anyFlower: 1, seatFlower: 1, flowerSet: 1,   // flowers stack: each 1, 正花 +1, full set +1
  openKong: 1, closedKong: 2, concealed2: 5,
  bigDragons: 50, human: 100,
  allSisters: 30,   // 全姊妹 (暫定 30)
};

export const TAI = HOUSE_TAI;

export const TAI_NAMES = {
  dealer: '莊家', streak: '連莊', selfDraw: '自摸', concealed: '門清',
  concealedSelfDraw: '門清自摸', concealedPingSelfDraw: '門清平糊自摸', declaredReady: '聽牌', allClaimed: '全求人', kongBloom: '槓上開花',
  lastTile: '海底撈月', lastDiscard: '河底撈魚', robKong: '搶槓', singleWait: '獨聽',
  pingHu: '平糊', allPungs: '對對糊', halfFlush: '混一色', fullFlush: '清一色',
  allHonors: '字一色', dragonPung: '三元牌', smallDragons: '小三元', bigDragons: '大三元',
  roundWind: '圈風', seatWind: '門風', smallWinds: '小四喜', bigWinds: '大四喜',
  concealed2: '二暗刻', concealed3: '三暗刻', openKong: '明槓', closedKong: '暗槓', concealed4: '四暗刻', concealed5: '五暗刻',
  seatFlower: '正花', flowerSet: '花槓', eightFlowers: '八仙過海', sevenRobOne: '七搶一（花糊）',
  heaven: '天糊', earth: '地糊', human: '人糊',
  shiliuBuda: '十六不搭', ligu: '嚦咕嚦咕', thirteen: '十三么',
  dragonStraight: '一條龍（明龍）', concealedDragon: '一條龍（暗龍）', mixedStraight: '雜龍', threeColorChow: '三色同順', sisters: '姊妹', threeColorPung: '三色同刻', allSisters: '全姊妹',
  pureDouble: '一般高', twoDragons: '雙龍抱', tripleChow: '一色三同順', oldYoung: '老少',
  outsideHand: '全帶么', allSimples: '斷么九', noHonors: '無字', noFlowers: '無花', noHonorsNoFlowers: '無字無花',
  pair258: '二五八將', allTermHonors: '混老頭', allTerminals: '清老頭', allGreen: '綠一色', nineGates: '九蓮寶燈',
  fourInOne: '四歸一', threeKongs: '三槓', fourKongs: '四槓', fiveKongs: '五槓', threeWinds: '三風刻',
  fiveGates: '五門齊', missingSuit: '缺一門', halfClaimed: '半求人', heavenReady: '天聽', earthReady: '地聽',
  kongDiscard: '槓上炮', zeroTai: '雞糊（屁糊）', anyFlower: '見花見番', anyWind: '見風見番',
};

// How the 台數表 is grouped for display: whole-hand patterns vs. incidental 散番.
export const TAI_GROUPS = [
  { name: '成副牌型', keys: [
    'pingHu', 'concealedPingSelfDraw', 'allPungs', 'halfFlush', 'fullFlush', 'allHonors', 'allGreen', 'nineGates',
    'allTermHonors', 'allTerminals', 'outsideHand', 'allSimples', 'missingSuit', 'fiveGates',
    'noHonors', 'noFlowers', 'noHonorsNoFlowers',
    'smallDragons', 'bigDragons', 'threeWinds', 'smallWinds', 'bigWinds',
    'concealed2', 'concealed3', 'concealed4', 'concealed5', 'threeKongs', 'fourKongs', 'fiveKongs',
    'concealedDragon', 'dragonStraight', 'mixedStraight', 'threeColorChow', 'threeColorPung', 'twoDragons', 'tripleChow', 'allSisters',
    'allClaimed', 'halfClaimed',
    'shiliuBuda', 'ligu', 'thirteen',
    'heaven', 'earth', 'human', 'heavenReady', 'earthReady', 'eightFlowers', 'sevenRobOne', 'zeroTai',
  ] },
  { name: '散番', keys: [
    'dealer', 'streak', 'selfDraw', 'concealed', 'concealedSelfDraw', 'declaredReady', 'singleWait',
    'kongBloom', 'kongDiscard', 'lastTile', 'lastDiscard', 'robKong',
    'dragonPung', 'roundWind', 'seatWind', 'anyWind',
    'pureDouble', 'sisters', 'oldYoung', 'pair258', 'fourInOne', 'openKong', 'closedKong',
    'seatFlower', 'flowerSet', 'anyFlower',
  ] },
];

export const DEFAULT_RULES = {
  base: 5,           // 底 (her table)
  perTai: 1,         // 每台 (her table)
  falseWin: false,   // 詐胡 off at her table: 胡 is only accepted when the hand really wins
  falseWinTai: 45,   // 詐胡: pays each other player 底 + N台 (only used when falseWin is on)
  reserve: 16,       // 留牌: tiles never drawn at the end of the wall
  passWater: true,           // 過水: after passing a winning discard, no 胡 on discards until your next draw
  openKongPayer: false,      // 槓上開花 after a 明槓: false = a normal 自摸 (her table); true = only the kong-tile discarder pays
  falseWinDealerTai: true,   // 詐胡 payments involving the dealer add 莊家 + 連莊 台
  // 即時收錢: flat amounts paid on the spot (not 台), each of the other three players.
  //   angang: 暗槓 — the other three pay the kong maker
  //   flowerSet: 花槓 (4 flowers of one set) — the other three pay
  //   chase: 追 — four discards in a row of the same tile; the first discarder pays the other three
  //   dragon: 青龍 — at hand end (win or 流局) a hand holding 1–9 of one suit (melds included);
  //           the other three pay that player
  instant: { angang: 5, flowerSet: 5, chase: 5, dragon: 5 },
  // 拉莊: losses go on the table; win back → pay half, lose again → ×1.5 + new loss
  // (pay-out option every 3rd loss in a row), anything else → pay in full. See match.js.
  lazhuang: true,
  // 十六不搭 definition: 'gap3' (same-suit tiles ≥ 3 apart), 'knitted' (147/258/369),
  // 'knittedDistinct' (147/258/369 with the three suits all different)
  bdMode: 'gap3',
  tai: TAI,
};

// The standard values with the original 底 30 / 每台 10 / 詐胡 3 — what the rule tests were written against.
export const STANDARD_RULES = { ...DEFAULT_RULES, base: 30, perTai: 10, falseWin: true, openKongPayer: true, falseWinTai: 3, tai: STANDARD_TAI };

// ======================= 廣東牌 (Hong Kong 13-tile) =======================
// Common HK table: 3番起糊, 10番爆棚 (anything above counts as 10). Values the owner can
// edit in 設定; 0 = not played. Keys reuse the Taiwanese ones where the meaning matches.
export const HK_FAN = {
  // 牌型
  pingHu: 1,          // 平糊: four chows + any pair
  allPungs: 3,        // 對對糊
  kanKan: 8,          // 坎坎糊: four concealed pungs/kongs (replaces 對對糊)
  halfFlush: 3,       // 混一色
  fullFlush: 7,       // 清一色 (replaces 混一色)
  allHonors: 10,      // 字一色 (爆棚)
  allTermHonors: 1,   // 混么九: only 1s, 9s and honors
  allTerminals: 10,   // 清么九 (爆棚)
  smallDragons: 5,    // 小三元 (replaces 三元牌)
  bigDragons: 8,      // 大三元 (replaces 三元牌)
  smallWinds: 6,      // 小四喜 (replaces 門風/圈風)
  bigWinds: 10,       // 大四喜 (爆棚)
  thirteen: 10,       // 十三么 (爆棚)
  nineGates: 10,      // 九子連環 (爆棚)
  fourKongs: 10,      // 十八羅漢 (爆棚)
  heaven: 10, earth: 10, human: 0, // 天糊 / 地糊 / 人糊
  eightFlowers: 10,   // 八仙過海 (all eight flowers)
  sevenRobOne: 0,     // 七搶一 (off by default)
  // 散番
  selfDraw: 1,        // 自摸
  concealed: 1,       // 門前清: no 上/碰/明槓 (暗槓 is fine)
  dragonPung: 1,      // 三元牌 (each 中/發/白 pung)
  seatWind: 1,        // 門風
  roundWind: 1,       // 圈風
  kongBloom: 1,       // 槓上開花
  lastTile: 1,        // 海底撈月
  robKong: 1,         // 搶槓
  noFlowers: 1,       // 無花
  seatFlower: 1,      // 正花 (each)
  flowerSet: 2,       // 一台花 (all four of one set)
};

export const HK_NAMES = {
  ...TAI_NAMES,
  pingHu: '平糊', concealed: '門前清', kanKan: '坎坎糊', allTermHonors: '混么九', allTerminals: '清么九',
  nineGates: '九子連環', fourKongs: '十八羅漢', flowerSet: '一台花', sevenRobOne: '七搶一（花糊）',
};

export const HK_GROUPS = [
  { name: '牌型', keys: ['pingHu', 'allPungs', 'kanKan', 'halfFlush', 'fullFlush', 'allHonors', 'allTermHonors', 'allTerminals',
    'smallDragons', 'bigDragons', 'smallWinds', 'bigWinds', 'thirteen', 'nineGates', 'fourKongs',
    'heaven', 'earth', 'human', 'eightFlowers', 'sevenRobOne'] },
  { name: '散番', keys: ['selfDraw', 'concealed', 'dragonPung', 'seatWind', 'roundWind', 'kongBloom', 'lastTile', 'robKong',
    'noFlowers', 'seatFlower', 'flowerSet'] },
];

// 半辣上: doubles up to 4番, then 1.5× / 2× alternately (16, 24, 32, 48, 64, 96, 128 …).
// 全辣上: doubles every 番.
export function fanValue(fan, scale = 'half') {
  if (scale === 'full' || fan <= 4) return 2 ** fan;
  const k = fan - 4;
  return 16 * 2 ** Math.floor(k / 2) * (k % 2 ? 1.5 : 1);
}

export const HK_RULES = {
  variant: 'hk',
  handSize: 13,
  minFan: 3,          // 起糊
  limitFan: 10,       // 爆棚
  flowers: true,      // 有花 (false = 冇花: no flower tiles, no flower 番)
  unit: 1,            // $ per share (一份)
  scale: 'half',      // 'half' 半辣上 | 'full' 全辣上
  payMode: 'half',    // 'half' 半銃: shooter 2 shares, the other two 1 each | 'full' 全銃: shooter pays all 4
  bao9: true,         // 九張: shooting into a hand with 3+ exposed melds → the shooter pays everything
  bao12: true,        // 十二張: whoever fed the 4th exposed meld pays everything if that hand self-draws (or they shoot)
  headBump: true,     // 截糊: only the first player after the discarder can win a discard
  reserve: 0,         // no 留牌
  passWater: true,
  falseWin: false,
  openKongPayer: false,
  lazhuang: false,
  instant: { angang: 0, flowerSet: 0, chase: 0, dragon: 0 },
  tai: HK_FAN,
};

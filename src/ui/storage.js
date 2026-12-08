// localStorage persistence with graceful failure (private mode, quotas).
// Two games share the app: 'tw' 台灣牌 (keeps the original keys, so existing saves carry
// over) and 'hk' 廣東牌. The chosen game lives under MODE_KEY.

const MODE_KEY = 'mahjong:mode';
const KEYSETS = {
  tw: { settings: 'mahjong:settings:v1', match: 'mahjong:match:v1', round: 'mahjong:round:v1' },
  hk: { settings: 'mahjong:hk:settings:v1', match: 'mahjong:hk:match:v1', round: 'mahjong:hk:round:v1' },
};

const DEFAULTS = {
  tw: { base: 5, perTai: 1, falseWinTai: 45, level: 'normal', muted: false },
  hk: { unit: 1, scale: 'half', payMode: 'half', minFan: 3, limitFan: 10, bao9: true, bao12: true, flowers: true, level: 'normal', muted: false },
};
export const DEFAULT_SETTINGS = DEFAULTS.tw;

function load(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function save(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* play on without persistence */ }
}

// null until the player has picked a game.
export const loadMode = () => { const m = load(MODE_KEY); return m === 'tw' || m === 'hk' ? m : null; };
export const saveMode = (m) => save(MODE_KEY, m);
const mode = loadMode() || 'tw';
const KEYS = KEYSETS[mode];

export const defaultSettings = () => DEFAULTS[mode];
export const loadSettings = () => ({ ...DEFAULTS[mode], ...(load(KEYS.settings) || {}) });
export const saveSettings = (s) => save(KEYS.settings, s);
export const loadMatch = () => load(KEYS.match);
export const saveMatch = (m) => save(KEYS.match, m);
export const loadRound = () => load(KEYS.round);
export const saveRound = (r) => save(KEYS.round, r);
export const clearRound = () => { try { localStorage.removeItem(KEYS.round); } catch { /* ignore */ } };

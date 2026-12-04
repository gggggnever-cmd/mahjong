// localStorage persistence with graceful failure (private mode, quotas).

const KEYS = { settings: 'mahjong:settings:v1', match: 'mahjong:match:v1', round: 'mahjong:round:v1' };

export const DEFAULT_SETTINGS = { base: 5, perTai: 1, falseWinTai: 45, level: 'normal', muted: false };

function load(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function save(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* play on without persistence */ }
}

export const loadSettings = () => ({ ...DEFAULT_SETTINGS, ...(load(KEYS.settings) || {}) });
export const saveSettings = (s) => save(KEYS.settings, s);
export const loadMatch = () => load(KEYS.match);
export const saveMatch = (m) => save(KEYS.match, m);
export const loadRound = () => load(KEYS.round);
export const saveRound = (r) => save(KEYS.round, r);
export const clearRound = () => { try { localStorage.removeItem(KEYS.round); } catch { /* ignore */ } };

// WebAudio-synthesized sound. No files; context created on first gesture.

let ctx = null;
let muted = false;

export function setMuted(m) { muted = m; }

function ac() {
  if (muted) return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}

function tone({ freq = 440, dur = 0.1, type = 'sine', gain = 0.2, when = 0, slide = 0 }) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(c.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

// A tile clack: short noise-ish square burst dropping in pitch.
export const sfx = {
  dice() { // a short rattle
    for (let i = 0; i < 7; i++) tone({ freq: 900 + Math.random() * 900, dur: 0.03, type: 'square', gain: 0.05, when: i * 0.11 });
  },
  select() { tone({ freq: 900, dur: 0.03, type: 'triangle', gain: 0.06 }); },
  discard() {
    tone({ freq: 520, dur: 0.05, type: 'square', gain: 0.07, slide: -300 });
    tone({ freq: 180, dur: 0.06, type: 'triangle', gain: 0.12, when: 0.01 });
  },
  claim() { tone({ freq: 440, dur: 0.12, type: 'triangle', gain: 0.14 }); tone({ freq: 660, dur: 0.14, type: 'triangle', gain: 0.12, when: 0.08 }); },
  flower() { tone({ freq: 1046, dur: 0.12, type: 'sine', gain: 0.08 }); },
  win() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'triangle', gain: 0.12, when: i * 0.09 }));
  },
  // Chips/coins sliding on the table (拉莊 piles, 即時收錢).
  coins() {
    [2200, 2600, 1900, 2400].forEach((f, i) => tone({ freq: f, dur: 0.05, type: 'triangle', gain: 0.045, when: i * 0.055 }));
  },
  lose() { [392, 330, 262].forEach((f, i) => tone({ freq: f, dur: 0.2, type: 'triangle', gain: 0.1, when: i * 0.12 })); },
};

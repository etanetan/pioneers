/**
 * Original synthesized game sounds (WebAudio oscillators + noise; no samples, no third-party assets).
 * OFF by default; the choice persists in localStorage ('pioneers.sound' = '1' | '0'). The AudioContext is only created
 * after the user turned sound on (a click), so autoplay policies are satisfied and nothing is allocated for muted players.
 */
export type Sfx = 'dice' | 'place' | 'road' | 'robber' | 'turn' | 'gain' | 'win' | 'click';
const KEY = 'pioneers.sound';
let on: boolean | null = null;
let ctx: AudioContext | null = null;
const listeners = new Set<() => void>();

export function soundOn(): boolean {
  if (on === null) { try { on = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1'; } catch { on = false; } }
  return on;
}
export function setSound(v: boolean) {
  on = v; try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* private mode */ }
  if (v) { ensure(); play('click'); }
  listeners.forEach(f => f());
}
export function subscribeSound(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

function ensure(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch { return null; }
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

function tone(c: AudioContext, t: number, freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.12, slideTo?: number) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(c: AudioContext, t: number, dur: number, vol = 0.1, freq = 1800) {
  const n = Math.max(1, Math.floor(c.sampleRate * dur)), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = c.createBufferSource(); s.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  const g = c.createGain(); g.gain.value = vol;
  s.connect(f).connect(g).connect(c.destination); s.start(t);
}

/** Note recipes. Each is a few short oscillator/noise bursts. */
const RECIPES: Record<Sfx, (c: AudioContext, t: number) => void> = {
  dice: (c, t) => { for (let i = 0; i < 5; i++) noise(c, t + i * 0.07 + (i * i) * 0.004, 0.05, 0.12, 1400 + i * 250); tone(c, t + 0.4, 220, 0.12, 'triangle', 0.08); },
  place: (c, t) => { tone(c, t, 440, 0.09, 'square', 0.06, 330); tone(c, t + 0.02, 180, 0.14, 'sine', 0.14, 90); },
  road: (c, t) => { noise(c, t, 0.06, 0.12, 900); tone(c, t, 260, 0.08, 'triangle', 0.09, 200); },
  robber: (c, t) => { tone(c, t, 196, 0.22, 'sawtooth', 0.07, 98); tone(c, t + 0.18, 87, 0.3, 'sine', 0.16, 65); },
  turn: (c, t) => { tone(c, t, 660, 0.14, 'sine', 0.1); tone(c, t + 0.12, 880, 0.22, 'sine', 0.1); },
  gain: (c, t) => { tone(c, t, 1046, 0.08, 'triangle', 0.07); tone(c, t + 0.06, 1318, 0.12, 'triangle', 0.07); },
  win: (c, t) => { [523, 659, 784, 1046].forEach((f, i) => tone(c, t + i * 0.13, f, 0.3, 'triangle', 0.11)); tone(c, t + 0.52, 1318, 0.5, 'sine', 0.09); },
  click: (c, t) => { tone(c, t, 700, 0.05, 'square', 0.04); },
};

let lastAt: Partial<Record<Sfx, number>> = {};
export function play(name: Sfx) {
  if (!soundOn()) return;
  const now = Date.now(); if (now - (lastAt[name] ?? 0) < 90) return; lastAt[name] = now; // collapse bursts (replay scrubbing)
  const c = ensure(); if (!c) return;
  try { RECIPES[name](c, c.currentTime + 0.01); } catch { /* audio is best-effort */ }
}

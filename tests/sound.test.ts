import { describe, it, expect } from 'vitest';
import { play, setSound, soundOn } from '../src/lib/sound';

describe('sound (original WebAudio synth)', () => {
  it('is off by default and play() is a silent no-op without an AudioContext', () => {
    expect(soundOn()).toBe(false);
    expect(() => { play('dice'); play('place'); play('win'); }).not.toThrow();
  });
  it('setSound persists the choice to localStorage when available and never throws in a non-browser env', () => {
    const store: Record<string, string> = {};
    (globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } };
    expect(() => setSound(true)).not.toThrow();
    expect(store['pioneers.sound']).toBe('1');
    expect(soundOn()).toBe(true);
    setSound(false);
    expect(store['pioneers.sound']).toBe('0');
    expect(soundOn()).toBe(false);
    delete (globalThis as any).localStorage;
  });
});

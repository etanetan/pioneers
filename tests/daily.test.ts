import { describe, it, expect } from 'vitest';
import { Store } from '../server/db';
import { Hub } from '../server/hub';
import { MemoryBackend } from '../server/memory-backend';
import { dailyOp, roomOp } from '../server/room-service';
import { apply, newGame, actorFor } from '../src/engine';
import { totalVP } from '../src/engine';
import { buildDaily, dailyMode, dailySeed, DAILY_MODES } from '../src/bots/daily';
import { nextBotStep, botRng } from '../src/bots';

const rollsOf = (s0: any, seedBots: number, maxRolls: number) => {
  let s = s0; const lv: any = {}; s.players.forEach((_: any, i: number) => (lv[i] = 'smart')); const rnd = botRng(seedBots);
  const out: number[] = []; let n = 0;
  while (s.phase !== 'over' && out.length < maxRolls && n++ < 20000) {
    const st = nextBotStep(s, lv, rnd)!; const before = s;
    s = (apply(s, st.action) as any).state;
    if (st.action.type === 'roll') out.push(s.dice[0] + s.dice[1]);
  }
  return out;
};

describe('daily game', () => {
  it('same date -> identical start position; modes rotate day to day', () => {
    const a = buildDaily('2026-12-17'), b = buildDaily('2026-12-17');
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
    expect(dailyMode('2026-12-17').id).not.toBe(dailyMode('2026-12-18').id);
    expect(dailySeed('2026-12-17')).not.toBe(dailySeed('2026-12-18'));
  });
  it('every mode builds a playable position with seat 0 about to roll', () => {
    for (let i = 0; i < DAILY_MODES.length; i++) {
      const date = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      const { state, mode } = buildDaily(date);
      expect(state.phase).toBe('roll'); expect(state.current).toBe(0); expect(state.players.length).toBe(mode.players);
    }
  });
  it('dice sequence is the same no matter how the game is played (base + C&K)', () => {
    for (const date of ['2026-12-17', '2026-12-19']) { // base3, ck3
      const { state } = buildDaily(date);
      const r1 = rollsOf(state, 1, 25), r2 = rollsOf(state, 999, 25);
      expect(r1.length).toBeGreaterThan(10);
      expect(r2.slice(0, r1.length)).toEqual(r1.slice(0, r2.length));
    }
  });
  it('how far in the game you land varies by date, and nobody is about to win', () => {
    const shares = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const { state } = buildDaily(new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));
      const lead = Math.max(...state.players.map(p => totalVP(state, p.id)));
      expect(state.phase).toBe('roll'); expect(lead).toBeLessThan(state.vpTarget);
      shares.add(String(Math.round(state.turn / state.players.length)));
    }
    expect(shares.size).toBeGreaterThan(5);
  });
  it('a game without fixedDice is unchanged (no diceRng)', () => {
    expect(newGame(5, ['a', 'b', 'c']).diceRng).toBeUndefined();
  });
  it('dailyOp creates once per user per day, resumes, counts human rolls, blocks rematch', async () => {
    const backend = new MemoryBackend(); const store = new Store(':memory:');
    const u = store.createGuest('Gus'); const now = Date.parse('2026-12-17T15:00:00Z');
    const r1 = await dailyOp(backend, u, now); const r2 = await dailyOp(backend, u, now + 3600_000);
    expect(r1.body.code).toBe(r2.body.code); expect(r2.body.resumed).toBe(true);
    const r3 = await dailyOp(backend, u, Date.parse('2026-12-18T01:00:00Z')); expect(r3.body.code).not.toBe(r1.body.code);
    const v = await roomOp(backend, r1.body.code, u, null, { fast: true, now });
    expect(v.body.room.daily.date).toBe('2026-12-17'); expect(v.body.room.mySeat).toBe(0);
    const roll = await roomOp(backend, r1.body.code, u, { t: 'action', action: { type: 'roll' } }, { fast: true, now });
    expect(roll.body.error).toBeUndefined(); expect(roll.body.room.daily.turns).toBe(1);
    const rm = await roomOp(backend, r1.body.code, u, { t: 'rematch' }, { fast: true, now });
    expect(rm.body.error).toMatch(/daily/);
  });
});

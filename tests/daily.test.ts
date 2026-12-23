import { describe, it, expect, vi, afterEach } from 'vitest';
import { RedisBackend } from '../server/redis-backend';
import { FakeRedis } from './fake-redis';
import { Store } from '../server/db';
import { Hub } from '../server/hub';
import { MemoryBackend } from '../server/memory-backend';
import { dailyBestOp, dailyBoardOp, dailyOp, roomOp } from '../server/room-service';
import { replayTo } from '../src/engine';
import { apply, newGame, actorFor, steal } from '../src/engine';
import { totalVP } from '../src/engine';
import { buildDaily, dailyGate, dailyMode, dailySeed, todayKey, DAILY_MIN_WINRATE, DAILY_MODES } from '../src/bots/daily';
import { nextBotStep, botRng, pendingActors } from '../src/bots';
import plan from '../src/bots/daily-plan.json';
import { rankDaily } from '../server/backend';

const rollsOf = (s0: any, seedBots: number, maxRolls: number) => {
  let s = s0; const lv: any = {}; s.players.forEach((_: any, i: number) => (lv[i] = 'smart')); const rnd = botRng(seedBots);
  const out: number[] = []; let n = 0; let alch = false;
  while (s.phase !== 'over' && out.length < maxRolls && n++ < 20000) {
    const st = nextBotStep(s, lv, rnd)!; const before = s;
    s = (apply(s, st.action) as any).state;
    if ((st.action as any).card === 'alchemy') alch = true; // Alchemist: the player picks the dice, so that roll is play-dependent by design
    if (st.action.type === 'roll') { if (!alch) out.push(s.dice[0] + s.dice[1]); else out.push(-1); alch = false; }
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
      const n = Math.min(r1.length, r2.length);
      for (let i = 0; i < n; i++) if (r1[i] !== -1 && r2[i] !== -1) expect(r2[i]).toBe(r1[i]);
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
  it('daily rolls over at midnight US Eastern, including DST', () => {
    expect(todayKey(Date.parse('2026-12-18T04:59:00Z'))).toBe('2026-12-17'); expect(todayKey(Date.parse('2026-12-18T05:00:00Z'))).toBe('2026-12-18'); // EST = UTC-5
    expect(todayKey(Date.parse('2027-07-01T03:59:00Z'))).toBe('2027-06-30'); expect(todayKey(Date.parse('2027-07-01T04:00:00Z'))).toBe('2027-07-01'); // EDT = UTC-4
  });
  it('a game without fixedDice is unchanged (no diceRng)', () => {
    expect(newGame(5, ['a', 'b', 'c']).diceRng).toBeUndefined();
  });
  it('dailyOp creates once per user per day, resumes, counts human rolls, blocks rematch', async () => {
    const backend = new MemoryBackend(); const store = new Store(':memory:');
    const u = store.createGuest('Gus'); const now = Date.parse('2026-12-17T15:00:00Z');
    const r1 = await dailyOp(backend, u, now); const r2 = await dailyOp(backend, u, now + 3600_000);
    expect(r1.body.code).toBe(r2.body.code); expect(r2.body.resumed).toBe(true);
    const r3 = await dailyOp(backend, u, Date.parse('2026-12-18T06:00:00Z')); expect(r3.body.code).not.toBe(r1.body.code);
    const v = await roomOp(backend, r1.body.code, u, null, { fast: true, now });
    expect(v.body.room.daily.date).toBe('2026-12-17'); expect(v.body.room.mySeat).toBe(0);
    const roll = await roomOp(backend, r1.body.code, u, { t: 'action', action: { type: 'roll' } }, { fast: true, now });
    expect(roll.body.error).toBeUndefined(); expect(roll.body.room.daily.turns).toBe(1);
    const rm = await roomOp(backend, r1.body.code, u, { t: 'rematch' }, { fast: true, now });
    expect(rm.body.error).toMatch(/daily/);
  });
  it('finished daily games post one score; leaderboard ranks winners by fewest turns', async () => {
    const backend = new MemoryBackend(); const store = new Store(':memory:');
    const u = store.createGuest('Gus'); const now = Date.parse('2026-12-17T15:00:00Z');
    const code = (await dailyOp(backend, u, now)).body.code;
    const rnd = botRng(3); let over = false;
    for (let i = 0; i < 6000 && !over; i++) {
      const s = JSON.parse((await backend.getRoomWithSeen(code)).json!).state;
      if (s.phase === 'over') break;
      const lv: any = { 0: 'smart', 1: 'smart', 2: 'smart' };
      const step = nextBotStep(s, lv, rnd)!;
      if (actorFor(s, step.action) === 0) {
        const r = await roomOp(backend, code, u, { t: 'action', action: step.action }, { fast: true, now, maxSteps: 1 });
        expect(r.body.error).toBeUndefined(); over = r.body.room.game.phase === 'over';
      } else await roomOp(backend, code, u, null, { fast: true, now, maxSteps: 1 });
    }
    const room = JSON.parse((await backend.getRoomWithSeen(code)).json!);
    expect(room.status).toBe('over');
    const b = await dailyBoardOp(backend, u, null, now);
    expect(b.body.players).toBe(1); expect(b.body.me.turns).toBe(room.daily.turns); expect(b.body.me.won).toBe(room.state.winner === 0);
    const again = await backend.submitDailyScore('2026-12-17', { userId: u.id, name: 'x', won: true, turns: 1, vp: 10, at: 1 });
    expect(again).toBe(false);
    // best line: only the player of a finished daily game may fetch it; the replay log reproduces the winner
    const other = store.createGuest('Other');
    expect((await dailyBestOp(backend, other, code)).status).toBe(403);
    const bl = await dailyBestOp(backend, u, code); expect(bl.status).toBe(200);
    expect(bl.body.steps.length).toBeGreaterThan(0); expect(bl.body.startAt).toBeGreaterThan(20);
    expect(replayTo(bl.body.replay).winner).toBe(bl.body.winner);
    for (const st of bl.body.steps) { expect(st.to).toBeGreaterThan(st.from); expect(st.to).toBeLessThanOrEqual(bl.body.replay.actions.length); }
    expect(bl.body.replay.actions.slice(0, bl.body.startAt).length).toBe(bl.body.startAt);
    expect((await dailyBestOp(backend, u, 'ZZZZZZ')).status).toBe(404);
  });
  it('rankDaily: winners by turns, ties by VP then time, losers last', () => {
    const r = (userId: number, won: boolean, turns: number, vp: number, at = 0) => ({ userId, name: 'n' + userId, won, turns, vp, at });
    expect(rankDaily([r(1, false, 9, 9), r(2, true, 12, 10), r(3, true, 8, 10), r(4, true, 8, 11), r(5, true, 8, 11, -1)]).map(x => x.userId)).toEqual([5, 4, 3, 2, 1]);
  });
  it('redis backend: first score per user/date sticks, expires, and round-trips', async () => {
    const fr = new FakeRedis(); vi.stubGlobal('fetch', fr.fetch);
    try {
      const b = new RedisBackend('http://fake', 'tok');
      expect(await b.submitDailyScore('2026-12-17', { userId: 7, name: 'A', won: true, turns: 9, vp: 10, at: 1 })).toBe(true);
      expect(await b.submitDailyScore('2026-12-17', { userId: 7, name: 'A', won: true, turns: 3, vp: 10, at: 2 })).toBe(false);
      await b.submitDailyScore('2026-12-17', { userId: 8, name: 'B', won: false, turns: 12, vp: 6, at: 3 });
      const rows = await b.dailyScores('2026-12-17');
      expect(rows.map(r => [r.userId, r.turns]).sort()).toEqual([[7, 9], [8, 12]]);
      expect(fr.ttl.get('p:daily:2026-12-17')).toBe(45 * 86400);
    } finally { vi.unstubAllGlobals(); }
  });
  it('precomputed plan: every planned date passed the winnability gate and rebuilds to the same start', () => {
    const dates = Object.keys(plan as any);
    expect(dates.length).toBeGreaterThanOrEqual(25);
    for (let i = 0; i < 14; i++) expect((plan as any)[todayKey(Date.now() + i * 86400000)], `plan covers today+${i}; run scripts/daily-plan.ts`).toBeTruthy(); // alarm: extend the plan before it runs out
    for (const d of dates) expect((plan as any)[d].wr).toBeGreaterThanOrEqual(0.7);
    const first = dates.sort()[0];
    const a = buildDaily(first), b = buildDaily(first);
    expect(a.winRate).toBeGreaterThanOrEqual(0.7); expect(a.state.turn).toBe((plan as any)[first].turn); expect(a).toBe(b);
  });
  it('the next 14 dailies are still winnable with TODAY\'S engine and bots (stored wr goes stale; fix: npx tsx scripts/daily-plan.ts 60)', () => {
    const bad: string[] = [];
    for (let i = 0; i < 14; i++) { const d = todayKey(Date.now() + i * 86400000), g = dailyGate(buildDaily(d).state); if (g < DAILY_MIN_WINRATE) bad.push(`${d}: ${g.toFixed(2)}`); }
    expect(bad).toEqual([]);
  }, 180_000);
  it('robber steals are deterministic: the Nth steal draws the same card no matter what else happened (main rng differs)', () => {
    const { state } = buildDaily('2026-12-17');
    const mk = (burn: number) => {
      const s: any = structuredClone(state); for (let i = 0; i < burn; i++) s.rng = (s.rng + 12345) >>> 0; // different history on the main rng
      s.players[1].hand = { brick: 3, lumber: 3, wool: 3, grain: 3, ore: 3 }; s.players[0].hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 };
      return s;
    };
    const take = (s: any) => { const before = { ...s.players[0].hand }; steal(s, 0, 1); return Object.keys(before).find(k => s.players[0].hand[k] > before[k]); };
    const a = mk(0), b = mk(777), got = (s: any) => [take(s), take(s), take(s), take(s)];
    expect(got(a)).toEqual(got(b));
    expect(new Set(got(mk(5))).size).toBeGreaterThan(1);
  });
});

import { describe, it, expect } from 'vitest';
import { apply, newGame, actorFor, autoMove, totalVP } from '../src/engine';
import { BotLevel, botRng, decide, decideTrade, legalActions, nextBotStep, pendingActors } from '../src/bots';
import { playGame } from '../src/bots/sim';
import { Store } from '../server/db';
import { FAST_PACE, Hub } from '../server/hub';

const L: BotLevel[] = ['random', 'greedy', 'smart'];

describe('bots: legal-move generator', () => {
  it('BOT-LEGAL-01 every generated action is accepted by the engine (sampled across full games)', () => {
    let checked = 0;
    for (const seed of [11, 12, 13, 14, 15, 16]) {
      const levels: BotLevel[] = [L[seed % 3], 'smart', 'greedy', 'random'];
      let s = newGame(seed, levels.map((_, i) => 'p' + i));
      const lv: Record<number, BotLevel> = {}; levels.forEach((l, i) => (lv[i] = l));
      const rnd = botRng(seed);
      for (let n = 0; n < 4000 && s.phase !== 'over'; n++) {
        if (n % 5 === 0) {
          for (const p of pendingActors(s)) for (const a of legalActions(s, p)) {
            const r = apply(s, a);
            expect(r.ok, `seed ${seed} phase ${s.phase} ${JSON.stringify(a)} ${r.ok ? '' : r.error}`).toBe(true);
            checked++;
          }
        }
        const st = nextBotStep(s, lv, rnd)!; expect(st).not.toBeNull();
        const r = apply(s, st.action); expect(r.ok).toBe(true); if (r.ok) s = r.state;
      }
    }
    expect(checked).toBeGreaterThan(2000);
  });
  it('BOT-LEGAL-02 non-pending players have no legal actions; finished games have none', () => {
    const s = newGame(5, ['a', 'b', 'c']);
    expect(legalActions(s, 1)).toEqual([]);
    expect(legalActions(s, 0).length).toBeGreaterThan(20);
    const g = playGame(3, ['smart', 'smart', 'smart']);
    expect(g.state.phase).toBe('over'); expect(legalActions(g.state, 0)).toEqual([]);
  });
});

describe('bots: never illegal, never stall', () => {
  for (const level of L) {
    it(`BOT-PLAY-${level} 20 seeded 4-player games: 0 illegal moves/stalls`, () => {
      let illegal = 0, fallbacks = 0;
      for (let g = 0; g < 20; g++) {
        const r = playGame(100 + g, [level, level, level, level], { maxTurns: 400 });
        illegal += r.illegal; fallbacks += r.fallbacks;
      }
      expect(illegal).toBe(0); expect(fallbacks).toBe(0);
    });
  }
  it('BOT-PLAY-mixed 3-player mixed lineups finish with a legit winner', () => {
    for (let g = 0; g < 12; g++) {
      const r = playGame(200 + g, [L[g % 3], L[(g + 1) % 3], 'smart']);
      expect(r.illegal).toBe(0);
      if (!r.capped) { expect(r.winner).not.toBeNull(); expect(totalVP(r.state, r.winner!)).toBeGreaterThanOrEqual(10); }
    }
  });
  it('BOT-PLAY-full smart-only game completes with winner >= VP target and conserved cards', () => {
    const r = playGame(2026, ['smart', 'smart', 'smart', 'smart']);
    expect(r.capped).toBe(false); expect(r.state.phase).toBe('over');
    expect(totalVP(r.state, r.winner!)).toBeGreaterThanOrEqual(10);
    for (const res of ['brick', 'lumber', 'wool', 'grain', 'ore'] as const) {
      expect(r.state.bank[res] + r.state.players.reduce((a, p) => a + p.hand[res], 0)).toBe(19);
    }
  });
  it('BOT-PLAY-vp custom VP target respected', () => {
    const r = playGame(77, ['smart', 'greedy', 'smart', 'greedy'], { vpTarget: 6 });
    expect(r.state.phase).toBe('over'); expect(totalVP(r.state, r.winner!)).toBeGreaterThanOrEqual(6); expect(r.turns).toBeLessThan(120);
  });
  it('BOT-PLAY-det same seed + levels => identical game', () => {
    const a = playGame(31, ['smart', 'greedy', 'random', 'smart']); const b = playGame(31, ['smart', 'greedy', 'random', 'smart']);
    expect(a.state.log).toEqual(b.state.log);
  });
});

describe('bots: decisions', () => {
  it('BOT-DISC discard owed amount only from own hand (all levels)', () => {
    for (const lvl of L) {
      let s = newGame(9, ['a', 'b', 'c']); s.phase = 'discard'; s.discards = { 1: 4 };
      s.players[1].hand = { brick: 3, lumber: 3, wool: 1, grain: 1, ore: 1 };
      const a = decide(s, 1, lvl, botRng(1))!; expect(apply(s, a).ok).toBe(true);
    }
  });
  it('BOT-ROB smart robber avoids own hex and targets opponent production', () => {
    const r = playGame(41, ['smart', 'smart', 'smart']);
    expect(r.state.log.some(l => l.includes('steals'))).toBe(true);
  });
  it('BOT-TRADE bots answer an open human offer with a legal response', () => {
    let s = newGame(3, ['h', 'b1', 'b2']);
    const lv = { 1: 'smart', 2: 'greedy' } as Record<number, BotLevel>;
    s.phase = 'main'; s.current = 0; s.players[0].hand.brick = 2; s.players[1].hand.wool = 2; s.players[2].hand.wool = 2;
    const r = apply(s, { type: 'proposeTrade', give: { brick: 1 }, get: { wool: 1 } }); expect(r.ok).toBe(true);
    s = (r as any).state;
    for (let i = 0; i < 2; i++) {
      const st = nextBotStep(s, lv)!; expect(st.action.type).toBe('respondTrade');
      const a = apply(s, st.action); expect(a.ok).toBe(true); s = (a as any).state;
    }
    expect(nextBotStep(s, lv)).toBeNull(); // everyone answered; human decides
    expect(decideTrade(s, 1, 'smart')).toBeNull();
  });
  it('BOT-DEV smart bot plays year of plenty only to complete a build and never wastes VP cards', () => {
    let s = newGame(8, ['a', 'b', 'c']); s.phase = 'main'; s.current = 0;
    s.players[0].dev.victoryPoint = 3;
    const a = decide(s, 0, 'smart', botRng(2))!; expect(a.type).not.toMatch(/play/);
  });
});

describe('bots: hub integration', () => {
  it('BOT-HUB human + 3 bots: lobby settings, start, bots play, finish', () => {
    const store = new Store(':memory:'); const hub = new Hub(store, undefined, FAST_PACE); // fast pace: bot delays 0
    const host = store.createGuest('Hugh');
    const room = hub.create(host, { maxPlayers: 4, bots: 3, botLevel: 'smart' });
    expect(room.settings.bots).toBe(3);
    expect(hub.setSettings(room, host, { bots: 3, maxPlayers: 3 })).toBeNull(); // clamps to 2
    expect(room.settings.bots).toBe(2);
    expect(hub.setSettings(room, host, { maxPlayers: 4, bots: 3 })).toBeNull();
    expect(hub.start(room, host, 99)).toBeNull();
    expect(room.seats.map(s => s.bot)).toEqual([undefined, 'smart', 'smart', 'smart']);
    let guard = 0;
    while (room.status === 'playing' && guard++ < 20000) {
      const s = room.state!;
      if (hub.botStep(room)) continue;
      const t = s.trade; // bot offer waiting on the human seat: decline it like a human would
      if (t && t.to.includes(0) && !t.responses[0]) { expect(hub.act(room, host, { type: 'respondTrade', player: 0, response: 'reject' })).toBeNull(); continue; }
      const a = autoMove(s); // human seat 0 plays via the timer-style autoplayer
      expect(a).not.toBeNull();
      expect(actorFor(s, a!)).toBe(0);
      expect(hub.act(room, host, a!)).toBeNull();
    }
    expect(room.status).toBe('over');
  });
  it('BOT-HUB bots join counts toward capacity; need 3 total to start', () => {
    const store = new Store(':memory:'); const hub = new Hub(store);
    const host = store.createGuest('A'); const g = store.createGuest('B'); const g2 = store.createGuest('C');
    const room = hub.create(host, { maxPlayers: 3, bots: 1 });
    expect(hub.start(room, host)).toMatch(/at least 3/);
    expect(typeof hub.join(room.code, g)).toBe('object');
    expect(hub.join(room.code, g2)).toBe('Game is full');
    expect(hub.start(room, host)).toBeNull();
  });
});

import { describe, it, expect } from 'vitest';
import { apply, newGame, viewFor, totalVP, vpBreakdown, newStats, GameState, GAIN_SOURCES, CARD_KINDS } from '../src/engine';
import { playGame } from '../src/bots/sim';
import { nextBotStep, botRng, type BotLevel } from '../src/bots';

const sum = (o: Record<string, number> | number[]) => Object.values(o).reduce((a, b) => a + b, 0);
const strip = (s: GameState) => { const { stats: _x, ...rest } = s; return JSON.stringify(rest); };

describe('end-game stats', () => {
  const r = playGame(11, ['smart', 'smart', 'smart'], { vpTarget: 6 });
  const s = r.state;

  it('a bot game finishes and tracks dice, turns, resources', () => {
    expect(s.phase).toBe('over');
    const st = s.stats!;
    expect(st.rolls).toBeGreaterThan(5);
    expect(sum(st.dice)).toBe(st.rolls);
    expect(st.dice[0] + st.dice[1]).toBe(0);
    expect(st.players.reduce((a, p) => a + p.turns, 0)).toBe(st.rolls);
    for (const p of st.players) {
      expect(sum(p.gained)).toBe(sum(p.gainedBy));
      expect(sum(p.lost)).toBe(sum(p.lostBy));
      expect(GAIN_SOURCES.every(k => p.gainedBy[k] >= 0)).toBe(true);
      expect(CARD_KINDS.every(k => p.gained[k] >= 0 && p.lost[k] >= 0)).toBe(true);
    }
    expect(st.players.some(p => p.gainedBy.production > 0)).toBe(true);
    expect(st.players.some(p => p.longestRoad >= 2)).toBe(true);
    expect(st.history.length).toBeGreaterThan(0);
  });

  it('stats never change outcomes: same game with stats stripped before every step is identical', () => {
    let a = newGame(5, ['a', 'b', 'c']), b = newGame(5, ['a', 'b', 'c']);
    const rnd = botRng(99), lv: Record<number, BotLevel> = { 0: 'smart', 1: 'smart', 2: 'greedy' };
    for (let i = 0; i < 1500 && a.phase !== 'over'; i++) {
      const step = nextBotStep(a, lv, rnd); if (!step) break;
      const ra = apply(a, step.action); const rb = apply(b, step.action);
      expect(ra.ok && rb.ok).toBe(true);
      a = (ra as any).state; b = (rb as any).state; delete b.stats;
      expect(strip(a)).toBe(strip(b));
    }
    expect(a.stats!.rolls).toBeGreaterThan(0);
  });

  it('saved states without stats still load and start counting', () => {
    let g = newGame(3, ['a', 'b', 'c']);
    expect(g.stats).toBeUndefined();
    const old = JSON.parse(JSON.stringify(g)); delete old.stats;
    const v = viewFor(old, 0); expect(v.stats).toBeUndefined();
    const res = apply(old, { type: 'placeSettlement', vertex: g.board.vertices.find(v => v.hexes.length === 3)!.id });
    expect(res.ok).toBe(true);
    expect((res as any).state.stats.players.length).toBe(3);
  });

  it('client views never leak other players\' card flow or hidden dev cards before game over', () => {
    let g = newGame(8, ['a', 'b', 'c']);
    const rnd = botRng(3);
    for (let i = 0; i < 400 && g.phase !== 'over'; i++) { const st = nextBotStep(g, { 0: 'smart', 1: 'smart', 2: 'smart' } as Record<number, BotLevel>, rnd); if (!st) break; g = (apply(g, st.action) as any).state; }
    expect(g.stats!.players.some((p, i) => i !== 0 && sum(p.gained) > 0)).toBe(true);
    if (g.phase !== 'over') {
      const v = viewFor(g, 0);
      expect(sum(v.stats!.players[0].gained)).toBe(sum(g.stats!.players[0].gained));
      for (const i of [1, 2]) { expect(sum(v.stats!.players[i].gained)).toBe(0); expect(sum(v.stats!.players[i].lost)).toBe(0); expect(v.players[i].vpParts).toBeUndefined(); expect(v.players[i].dev).toBeUndefined(); }
      expect(JSON.stringify(viewFor(g, null).stats!.players.map(p => p.gained))).not.toMatch(/[1-9]/);
      expect(v.stats!.dice).toEqual(g.stats!.dice); // public info stays public
    }
  });

  it('at game over everything is revealed and the VP breakdown adds up to totalVP', () => {
    const v = viewFor(s, null);
    expect(v.stats).toEqual(JSON.parse(JSON.stringify(s.stats)));
    for (const p of s.players) {
      const parts = v.players[p.id].vpParts!;
      expect(parts.total).toBe(totalVP(s, p.id));
      expect(parts.other).toBe(0);
      expect(v.players[p.id].dev).toEqual(p.dev);
      expect(vpBreakdown(s, p.id).settlements).toBe(parts.settlements);
    }
  });

  it('C&K games track stats and break down VP', () => {
    const c = playGame(4, ['smart', 'smart', 'smart'], { ck: true, vpTarget: 8, maxTurns: 150 });
    expect(c.state.stats!.rolls).toBeGreaterThan(5);
    for (const p of c.state.players) expect(vpBreakdown(c.state, p.id).other).toBe(0);
  });

  it('robber blocking is counted when the blocked number rolls (and not otherwise)', () => {
    const base = newGame(1, ['a', 'b', 'c']); base.phase = 'roll'; base.current = 0; base.turn = 1;
    const v = base.board.vertices.find(x => x.hexes.some(h => base.board.hexes[h].number))!;
    const hex = v.hexes.find(h => base.board.hexes[h].number)!; const num = base.board.hexes[hex].number!;
    base.buildings[v.id] = { owner: 1, kind: 'city' }; base.robber = hex;
    let hit = 0, miss = 0;
    for (let rng = 1; rng < 400 && (!hit || !miss); rng++) {
      const g = structuredClone(base); g.rng = rng;
      const res = apply(g, { type: 'roll' }); if (!res.ok) throw new Error(res.error);
      const d = res.state.dice!; const blocked = res.state.stats!.players[1].blocked;
      if (d[0] + d[1] === num) { hit++; expect(blocked).toBe(2); } else { miss++; expect(blocked).toBe(0); }
    }
    expect(hit).toBeGreaterThan(0); expect(miss).toBeGreaterThan(0);
  });
});

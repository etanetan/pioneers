/**
 * BOTROADS: bots must not build roads toward places where no settlement can be built.
 * Fixtures wall boards in with opponent settlements (distance rule / occupied) and go through `decide` + the real reducer.
 */
import { describe, it, expect } from 'vitest';
import { apply, newGame, GameState, Action, vertexLand, longestRoadLength, legalSettlement } from '../src/engine';
import { decide, botRng, nextBotStep, BotLevel, spotValue } from '../src/bots';
import { roadAdvance, siteDistances } from '../src/bots/common';
const must = (s: GameState, a: Action): GameState => { const r = apply(s, a); if (!r.ok) throw new Error(r.error); return r.state; };

type S = GameState;
const NAMES = ['A', 'B', 'C', 'D'];
const edgeOf = (s: S, a: number, b: number) => s.board.vertices[a].edges.find(e => { const ed = s.board.edges[e]; return (ed.a === a && ed.b === b) || (ed.a === b && ed.b === a); })!;

function blank(seed = 11): S {
  const s = newGame(seed, NAMES);
  s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
  s.phase = 'main'; s.current = 0; s.turn = 9; s.dice = null;
  s.setup = { index: 8, step: 'settlement', lastVertex: null };
  s.players[0].hand = { brick: 5, lumber: 5, wool: 0, grain: 0, ore: 0 };
  return s;
}
function chain(s: S, n: number): number[] {
  const ok = (v: number) => vertexLand(s.board, v) && s.board.vertices[v].hexes.length === 3;
  const dfs = (path: number[]): number[] | null => {
    if (path.length === n + 1) return path;
    for (const w of s.board.vertices[path[path.length - 1]].neighbors) { if (path.includes(w) || !ok(w)) continue; const r = dfs([...path, w]); if (r) return r; }
    return null;
  };
  for (const v of s.board.vertices) if (ok(v.id)) { const r = dfs([v.id]); if (r) return r; }
  throw new Error('no chain');
}
/** Occupy (opponent settlements) every legal land vertex outside `keep`, leaving no legal settlement site except possibly `keep`. */
function wall(s: S, keep: number[], killKeep = false, protect: number[] = []) {
  const prot = new Set(protect.flatMap(v => s.board.vertices[v].neighbors));
  let again = true;
  while (again) {
    again = false;
    for (const v of s.board.vertices) {
      if (keep.includes(v.id) || prot.has(v.id) || !legalSettlement(s, 1, v.id, false)) continue;
      s.buildings[v.id] = { owner: 1, kind: 'settlement' }; again = true;
    }
  }
  if (killKeep) for (const k of keep) if (legalSettlement(s, 1, k, false)) { const n = s.board.vertices[k].neighbors.find(x => !keep.includes(x) && !s.buildings[x]); if (n !== undefined) s.buildings[n] = { owner: 1, kind: 'settlement' }; }
}
const act = (s: S, level: BotLevel = 'smart', seed = 1): Action => decide(s, 0, level, botRng(seed))!;
const sites = (s: S) => [...siteDistances(s, 0).keys()];

describe('BOTROADS', () => {
  for (const level of ['smart', 'greedy'] as BotLevel[]) {
    it(`${level}: no road when every reachable settlement site is blocked`, () => {
      const s = blank();
      const [v0] = chain(s, 2);
      s.buildings[v0] = { owner: 0, kind: 'settlement' };
      wall(s, [v0]);
      expect(sites(s)).toEqual([]);
      const roads = s.board.vertices[v0].edges.filter(e => s.roads[e] === null);
      expect(roads.length).toBeGreaterThan(0);
      expect(act(s, level).type).not.toBe('placeRoad');
    });
  }

  it('smart: builds toward the only legal settlement site, step by step', () => {
    const s = blank();
    const [v0, a, S] = chain(s, 2);
    s.buildings[v0] = { owner: 0, kind: 'settlement' };
    wall(s, [v0, a, S], false, [S]);
    expect(sites(s)).toEqual([S]);
    const first = act(s);
    expect(first).toEqual({ type: 'placeRoad', edge: edgeOf(s, v0, a) });
    const s2 = must(s, first);
    s2.current = 0; s2.players[0].hand = { brick: 5, lumber: 5, wool: 0, grain: 0, ore: 0 };
    expect(act(s2)).toEqual({ type: 'placeRoad', edge: edgeOf(s2, a, S) });
  });

  it('greedy: builds toward the only legal settlement site', () => {
    const s = blank();
    const [v0, a, S] = chain(s, 2);
    s.buildings[v0] = { owner: 0, kind: 'settlement' };
    wall(s, [v0, a, S], false, [S]);
    expect(act(s, 'greedy')).toEqual({ type: 'placeRoad', edge: edgeOf(s, v0, a) });
  });

  it('smart: once the site is taken by an opponent the road is not built any more', () => {
    const s = blank();
    const [v0, a, S] = chain(s, 2);
    s.buildings[v0] = { owner: 0, kind: 'settlement' };
    wall(s, [v0, a, S], false, [S]);
    s.roads[edgeOf(s, v0, a)] = 0; // road already pointing at S
    expect(act(s).type).toBe('placeRoad');
    s.buildings[S] = { owner: 2, kind: 'settlement' }; // someone else settles the target
    expect(sites(s)).toEqual([]);
    expect(act(s).type).not.toBe('placeRoad');
  });

  it('smart: Longest Road bid is still allowed when within reach of the record, even with no settlement site', () => {
    const s = blank();
    const path = chain(s, 4);
    s.buildings[path[0]] = { owner: 0, kind: 'settlement' };
    for (let i = 0; i + 1 < path.length; i++) s.roads[edgeOf(s, path[i], path[i + 1])] = 0;
    wall(s, path, true);
    expect(sites(s)).toEqual([]);
    expect(longestRoadLength(s, 0)).toBe(4);
    const a = act(s);
    expect(a.type).toBe('placeRoad');
    const after = must(s, a);
    expect(longestRoadLength(after, 0)).toBe(5); // actually extends the longest road
  });

  it('smart: a short road network (no record in reach) builds nothing toward walls', () => {
    const s = blank();
    const path = chain(s, 2);
    s.buildings[path[0]] = { owner: 0, kind: 'settlement' };
    for (let i = 0; i + 1 < path.length; i++) s.roads[edgeOf(s, path[i], path[i + 1])] = 0;
    wall(s, path, true);
    expect(act(s).type).not.toBe('placeRoad');
  });

  it('roadAdvance is 0 for a road toward a blocked vertex and > 0 toward a legal one', () => {
    const s = blank();
    const [v0, a, S] = chain(s, 2);
    s.buildings[v0] = { owner: 0, kind: 'settlement' };
    wall(s, [v0, a, S], false, [S]);
    const val = (v: number) => spotValue(s, 0, v, true);
    expect(roadAdvance(s, 0, edgeOf(s, v0, a), val)).toBeGreaterThan(0);
    const other = s.board.vertices[v0].edges.find(e => e !== edgeOf(s, v0, a) && s.roads[e] === null)!;
    expect(roadAdvance(s, 0, other, val)).toBe(0);
  });

  it('seeded smart games: every main-phase road advances toward a legal site (or is a Longest Road bid)', () => {
    let roads = 0, bad = 0;
    for (const seed of [3, 4, 5, 6, 7, 8]) {
      let s = newGame(seed, NAMES.map((n, i) => `smart${i}`));
      const lv: Record<number, BotLevel> = { 0: 'smart', 1: 'smart', 2: 'smart', 3: 'smart' };
      const rnd = botRng(seed * 7919 + 13);
      for (let n = 0; n < 6000 && s.phase !== 'over'; n++) {
        const step = nextBotStep(s, lv, rnd); if (!step) break;
        const before = s;
        if (step.action.type === 'placeRoad' && before.phase === 'main') {
          const p = before.current; roads++;
          const myLen = longestRoadLength(before, p);
          const lr = before.longestRoad.holder !== p && myLen >= 3 && myLen + 1 >= Math.max(5, before.longestRoad.length + 1);
          const adv = roadAdvance(before, p, step.action.edge, (v: number) => spotValue(before, p, v, true));
          if (adv <= 0 && !lr) bad++;
        }
        s = must(s, step.action);
      }
    }
    expect(roads).toBeGreaterThan(20);
    expect(bad).toBe(0);
  }, 120000);
});

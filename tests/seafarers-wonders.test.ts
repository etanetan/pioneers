/**
 * Seafarers scenario "The Wonders of Catan" (CN3083 p.18-19). Titles start with their docs/rules/CHECKLIST.md ID.
 * Costs per wonder level are an assumption, see docs/rules/sf-wonders.md.
 */
import { describe, it, expect } from 'vitest';
import {
  Action, GameState, Hand, RESOURCES, WonderId, actorFor, apply, autoMove, edgeLand, legalSetupSettlement, newGame, vertexLand, vertexRegion,
} from '../src/engine';
import { WONDER_COST, WONDER_IDS } from '../src/engine/sf/wonders';

const must = (s: GameState, a: Action): GameState => { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; };
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const fund = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) { const n = h[r] ?? 0; s.players[p].hand[r] += n; s.bank[r] -= n; } };
const bld = (s: GameState, p: number, v: number, kind: 'settlement' | 'city' = 'settlement') => { s.buildings[v] = { owner: p, kind }; };
const tile = (s: GameState, w: WonderId) => s.sf.wonders!.tiles.find(t => t.id === w)!;

function wonders(seed = 3): GameState {
  const s = newGame(seed, ['A', 'B', 'C', 'D'], { scenario: 'wonders' });
  s.phase = 'main'; s.current = 0; s.turn = 1; s.setup = { index: 8, step: 'settlement', lastVertex: null };
  return s;
}
/** Land vertices of the large island that are not wonder markers and have no neighbours (so distance rule never interferes). */
function freeVertices(s: GameState, n: number): number[] {
  const out: number[] = [];
  for (const v of s.board.vertices) {
    if (vertexRegion(s.board, v.id) !== 0 || !vertexLand(s.board, v.id) || s.sf.noStartVertices.includes(v.id)) continue;
    if (out.some(o => o === v.id || s.board.vertices[o].neighbors.includes(v.id))) continue;
    out.push(v.id); if (out.length === n) break;
  }
  return out;
}
/** A simple land path of `len` edges starting at vertex `from` (for 5-road trade routes). */
function landPath(s: GameState, from: number, len: number): number[] | null {
  const seenV = new Set<number>([from]);
  const dfs = (v: number, acc: number[]): number[] | null => {
    if (acc.length === len) return acc;
    for (const e of s.board.vertices[v].edges) {
      if (!edgeLand(s.board, e)) continue;
      const ed = s.board.edges[e]; const w = ed.a === v ? ed.b : ed.a;
      if (seenV.has(w)) continue;
      seenV.add(w); const r = dfs(w, [...acc, e]); if (r) return r; seenV.delete(w);
    }
    return null;
  };
  return dfs(from, []);
}
const portVertices = (s: GameState) => s.board.harbors.flatMap(h => [s.board.edges[h.edge].a, s.board.edges[h.edge].b]).filter(v => vertexLand(s.board, v));

describe('Wonders of Catan', () => {
  it('SF-053 finishing a wonder (4 levels x 5 resources) wins on the spot', () => {
    let s = wonders();
    tile(s, 'monument').owner = 0;
    expect(WONDER_IDS.every(w => Object.values(WONDER_COST[w]).reduce((a, b) => a + (b ?? 0), 0) === 5)).toBe(true);
    fund(s, 0, { brick: 4, lumber: 4, wool: 4, grain: 4, ore: 4 });
    for (let i = 1; i <= 3; i++) { s = must(s, { type: 'buildWonderLevel' }); expect(tile(s, 'monument').level).toBe(i); expect(s.phase).toBe('main'); }
    expect(s.players[0].hand.brick).toBe(1);
    s = must(s, { type: 'buildWonderLevel' });
    expect(tile(s, 'monument').level).toBe(4);
    expect(s.phase).toBe('over'); expect(s.winner).toBe(0);
    expect(RESOURCES.map(r => s.bank[r] + s.players.reduce((n, p) => n + p.hand[r], 0))).toEqual([19, 19, 19, 19, 19]);
  });

  it('SF-053 a level needs its 5 resources and a claimed wonder; no 5th level', () => {
    let s = wonders();
    expect(err(s, { type: 'buildWonderLevel' })).toMatch(/Claim/);
    tile(s, 'bridge').owner = 0;
    expect(err(s, { type: 'buildWonderLevel' })).toMatch(/afford/);
    fund(s, 0, { brick: 2, lumber: 2, ore: 1 });
    s = must(s, { type: 'buildWonderLevel' });
    expect(s.players[0].hand.brick).toBe(0);
    tile(s, 'bridge').level = 4;
    expect(err(s, { type: 'buildWonderLevel' })).toMatch(/complete/);
  });

  it('SF-053 10+ VP wins only with a strictly higher wonder level than every other player', () => {
    let s = wonders();
    tile(s, 'bridge').owner = 0; tile(s, 'wall').owner = 1;
    tile(s, 'bridge').level = 1; tile(s, 'wall').level = 2;
    s.sf.bonus[0] = 10;
    fund(s, 0, { brick: 4, lumber: 4, ore: 2 });
    s = must(s, { type: 'buildWonderLevel' }); // level 2 = tie with player 1
    expect(s.phase).toBe('main');
    s = must(s, { type: 'buildWonderLevel' }); // level 3 > 2
    expect(s.phase).toBe('over'); expect(s.winner).toBe(0);
    // 10 VP but no wonder level -> no win; a wonder level without 10 VP -> no win
    let u = wonders(); tile(u, 'wall').owner = 0; fund(u, 0, WONDER_COST.wall); u = must(u, { type: 'buildWonderLevel' });
    expect(u.phase).toBe('main');
  });

  it('SF-053 the 10-VP route is not a plain VP win: without the highest wonder 10+ VP does not end the game', () => {
    let s = wonders(); s.sf.bonus[0] = 11; tile(s, 'wall').owner = 1; tile(s, 'wall').level = 1;
    const v = freeVertices(s, 1)[0];
    fund(s, 0, { ore: 3, grain: 2 }); bld(s, 0, v);
    s = must(s, { type: 'buildCity', vertex: v }); // 11 bonus + 2 = 13 VP, no wonder
    expect(s.phase).toBe('main');
    expect(s.winner).toBeNull();
  });

  it('SF-054 Great Bridge / Great Wall need a building at one of their markers', () => {
    const s = wonders();
    const wd = s.sf.wonders!;
    expect(err(s, { type: 'claimWonder', wonder: 'bridge' })).toMatch(/marker/);
    expect(err(s, { type: 'claimWonder', wonder: 'wall' })).toMatch(/marker/);
    bld(s, 0, wd.bridgeMarkers[1]); bld(s, 1, wd.wallMarkers[0]);
    expect(err(s, { type: 'claimWonder', wonder: 'wall' })).toMatch(/marker/); // player 0 has only a bridge marker
    const s2 = must(s, { type: 'claimWonder', wonder: 'bridge' });
    expect(tile(s2, 'bridge').owner).toBe(0);
    const s3 = { ...s2, current: 1 } as GameState;
    expect(err(s3, { type: 'claimWonder', wonder: 'wall' })).toBeNull();
  });

  it('SF-054 Grand Theater needs 2 cities; Grand Castle needs 1 city and 6+ VP', () => {
    const s = wonders(); const [a, b, c] = freeVertices(s, 3);
    bld(s, 0, a, 'city');
    expect(err(s, { type: 'claimWonder', wonder: 'theater' })).toMatch(/2 cities/);
    expect(err(s, { type: 'claimWonder', wonder: 'castle' })).toMatch(/6\+ VP/); // 2 VP
    s.sf.bonus[0] = 4; // 6 VP
    expect(err(s, { type: 'claimWonder', wonder: 'castle' })).toBeNull();
    bld(s, 0, b, 'settlement'); bld(s, 1, c, 'city');
    expect(err(s, { type: 'claimWonder', wonder: 'theater' })).toMatch(/2 cities/);
    bld(s, 0, b, 'city');
    expect(err(s, { type: 'claimWonder', wonder: 'theater' })).toBeNull();
    // only cities count for the castle: a player with 6 VP and only settlements fails
    const t = wonders(); bld(t, 0, a); t.sf.bonus[0] = 5;
    expect(err(t, { type: 'claimWonder', wonder: 'castle' })).toMatch(/city/);
  });

  it('SF-054 Grand Monument needs a city at a port and a 5+ route', () => {
    const s = wonders();
    let pv: number | undefined, path: number[] | null = null;
    for (const v of portVertices(s)) { path = landPath(s, v, 5); if (path) { pv = v; break; } }
    expect(pv).toBeDefined(); expect(path).not.toBeNull();
    bld(s, 0, pv!, 'settlement');
    expect(err(s, { type: 'claimWonder', wonder: 'monument' })).toMatch(/city at a port/);
    bld(s, 0, pv!, 'city');
    expect(err(s, { type: 'claimWonder', wonder: 'monument' })).toMatch(/5\+/);
    for (const e of path!.slice(0, 4)) s.roads[e] = 0;
    expect(err(s, { type: 'claimWonder', wonder: 'monument' })).toMatch(/5\+/);
    s.roads[path![4]] = 0;
    expect(err(s, { type: 'claimWonder', wonder: 'monument' })).toBeNull();
    // a city that is not on a port does not do
    const t = wonders(); const np = freeVertices(t, 6).find(v => !portVertices(t).includes(v))!;
    bld(t, 0, np, 'city'); for (const e of path!) t.roads[e] = 0;
    expect(err(t, { type: 'claimWonder', wonder: 'monument' })).toMatch(/port/);
  });

  it('SF-054 one wonder per player; a claimed wonder is closed to everyone else', () => {
    let s = wonders(); const [a, b] = freeVertices(s, 2);
    bld(s, 0, a, 'city'); bld(s, 0, b, 'city'); s.sf.bonus[0] = 4;
    s = must(s, { type: 'claimWonder', wonder: 'theater' });
    expect(err(s, { type: 'claimWonder', wonder: 'castle' })).toMatch(/already claimed a wonder/);
    expect(err(s, { type: 'claimWonder', wonder: 'theater' })).toBeTruthy();
    const o = { ...s, current: 1 } as GameState; bld(o, 1, freeVertices(o, 5)[4], 'city'); bld(o, 1, s.sf.wonders!.bridgeMarkers[0], 'city');
    o.sf.bonus[1] = 4;
    expect(err(o, { type: 'claimWonder', wonder: 'theater' })).toMatch(/already claimed/);
    expect(err(o, { type: 'claimWonder', wonder: 'castle' })).toBeNull();
    // building a level is only for your own wonder: player 1 owns none yet
    expect(err(o, { type: 'buildWonderLevel' })).toMatch(/Claim/);
    // wonder actions are for the main phase only
    expect(err({ ...wonders(), phase: 'roll' } as GameState, { type: 'claimWonder', wonder: 'bridge' })).toBeTruthy();
  });

  it('SF-055 first settlement on each small island gives +1 VP (once per island)', () => {
    let s = wonders(); s.sf.regions[0] = [0]; // as after real setup on the large island
    const small = s.board.vertices.filter(v => vertexLand(s.board, v.id) && vertexRegion(s.board, v.id) >= 1).map(v => v.id);
    expect(small.length).toBeGreaterThan(0);
    const v1 = small[0]; const reg = vertexRegion(s.board, v1);
    const edge = s.board.vertices[v1].edges[0];
    s.sf.ships[edge] = 0; fund(s, 0, { brick: 2, lumber: 2, wool: 2, grain: 2 });
    const before = s.sf.bonus[0];
    s = must(s, { type: 'placeSettlement', vertex: v1 });
    expect(s.sf.bonus[0]).toBe(before + 1);
    // another settlement on the same island: no further bonus
    const v2 = small.find(v => vertexRegion(s.board, v) === reg && v !== v1 && !s.board.vertices[v].neighbors.includes(v1) && !s.board.vertices[v].neighbors.some(n => s.buildings[n]));
    if (v2 !== undefined) { s.sf.ships[s.board.vertices[v2].edges[0]] = 0; const t = must(s, { type: 'placeSettlement', vertex: v2 }); expect(t.sf.bonus[0]).toBe(before + 1); }
    // large island settlements earn nothing
    let b = wonders(); b.sf.regions[0] = [0]; // as after real setup on the large island
    const l = freeVertices(b, 1)[0]; b.sf.ships[b.board.vertices[l].edges[0]] = 0; fund(b, 0, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    b = must(b, { type: 'placeSettlement', vertex: l });
    expect(b.sf.bonus[0]).toBe(0);
  });

  it('SF-056 start settlements: not on Great Bridge/Wall markers or X markers, only on the large island', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = newGame(seed, ['A', 'B', 'C', 'D'], { scenario: 'wonders' });
      const wd = s.sf.wonders!;
      expect(wd.bridgeMarkers).toHaveLength(2); expect(wd.wallMarkers).toHaveLength(2); expect(wd.xMarkers).toHaveLength(2);
      expect(wd.tiles.map(t => t.id).sort()).toEqual([...WONDER_IDS].sort());
      for (const v of [...wd.bridgeMarkers, ...wd.wallMarkers, ...wd.xMarkers]) {
        expect(vertexRegion(s.board, v)).toBe(0);
        expect(legalSetupSettlement(s, 0, v)).toBe(false);
        expect(err(s, { type: 'placeSettlement', vertex: v })).toBeTruthy();
      }
      wd.xMarkers.forEach(x => expect(wd.bridgeMarkers.some(b => s.board.vertices[b].neighbors.includes(x))).toBe(true));
      // small-island vertices are not legal starts either
      const smallV = s.board.vertices.find(v => vertexLand(s.board, v.id) && vertexRegion(s.board, v.id) >= 1)!;
      expect(legalSetupSettlement(s, 0, smallV.id)).toBe(false);
      // some legal start spot exists
      expect(s.board.vertices.some(v => legalSetupSettlement(s, 0, v.id))).toBe(true);
      expect(s.sf.noStartVertices.slice().sort()).toEqual([...wd.bridgeMarkers, ...wd.wallMarkers, ...wd.xMarkers].sort());
    }
  });

  it('SF-056 the pirate is not used in Wonders of Catan', () => {
    const s = newGame(2, ['A', 'B', 'C', 'D'], { scenario: 'wonders' });
    expect(s.sf.pirateInPlay).toBe(false); expect(s.sf.pirate).toBeNull();
    const m = wonders(); m.phase = 'robber';
    expect(err(m, { type: 'movePirate', hex: null })).toBeTruthy();
  });

  it('SF-053 fuzz: random play incl. wonder actions never throws and conserves resources', () => {
    let wins = 0, claims = 0, levels = 0;
    for (let seed = 1; seed <= 6; seed++) {
      let s = newGame(seed, ['a', 'b', 'c', 'd'], { scenario: 'wonders' });
      let rs = seed * 77 + 5; const rnd = () => { rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0; return rs / 4294967296; };
      const tot = () => RESOURCES.map(r => s.bank[r] + s.players.reduce((n, p) => n + p.hand[r], 0));
      const start = tot();
      for (let step = 0; step < 3000 && s.phase !== 'over'; step++) {
        let a: Action | null = null;
        if (s.phase === 'main') {
          const cands: Action[] = [];
          for (const w of WONDER_IDS) cands.push({ type: 'claimWonder', wonder: w });
          cands.push({ type: 'buildWonderLevel' }, { type: 'buildWonderLevel' });
          for (let i = 0; i < 5; i++) {
            cands.push({ type: 'placeRoad', edge: Math.floor(rnd() * s.board.edges.length) }, { type: 'placeShip', edge: Math.floor(rnd() * s.board.edges.length) });
            cands.push({ type: 'placeSettlement', vertex: Math.floor(rnd() * s.board.vertices.length) }, { type: 'buildCity', vertex: Math.floor(rnd() * s.board.vertices.length) });
          }
          if (rnd() < 0.1) cands.push({ type: 'endTurn' });
          for (const c of cands.sort(() => rnd() - 0.5)) { if (apply(s, c).ok) { a = c; break; } }
          if (!a && rnd() < 0.6) { const p = s.current; for (const r of RESOURCES) if (s.bank[r] > 1) { s.bank[r] -= 2; s.players[p].hand[r] += 2; } continue; }
        }
        a = a ?? autoMove(s, rnd); if (!a) break;
        const r = apply(s, a); if (!r.ok) throw new Error(`illegal ${JSON.stringify(a)}: ${r.error}`);
        void actorFor; s = r.state;
        if (a.type === 'claimWonder') claims++; if (a.type === 'buildWonderLevel') levels++;
        const owners = s.sf.wonders!.tiles.filter(t => t.owner !== null).map(t => t.owner);
        expect(new Set(owners).size).toBe(owners.length);
        expect(s.sf.wonders!.tiles.every(t => t.level >= 0 && t.level <= 4 && (t.owner !== null || t.level === 0))).toBe(true);
      }
      expect(tot()).toEqual(start);
      expect(RESOURCES.every(r => s.bank[r] >= 0 && s.players.every(p => p.hand[r] >= 0))).toBe(true);
      if (s.phase === 'over') wins++;
    }
    expect(claims).toBeGreaterThan(0); expect(levels).toBeGreaterThan(0);
    void wins;
  });
});

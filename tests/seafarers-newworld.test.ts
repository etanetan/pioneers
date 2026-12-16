/**
 * Seafarers variant "New World" (CN3083 p.20): random island map, ports placed in turn, +1 VP for the first
 * settlement on each unexplored island, win at 12 VP. Titles start with their docs/rules/CHECKLIST.md ID.
 * Interpretation choices (random layout instead of players shifting hexes, "one edge away", starting player,
 * component pool) are listed in docs/rules/seafarers.md.
 */
import { describe, it, expect } from 'vitest';
import {
  Action, GameState, Hand, RESOURCES, actorFor, apply, autoMove, edgeCoastal, edgeLand, edgeSea, hexNeighbors, isLandTerrain,
  legalPortEdges, legalSetupSettlement, newGame, portsPlayer, publicVP, setupPlayer, vertexRegion,
} from '../src/engine';
import { playGame } from '../src/bots/sim';
import { fuzzGame } from '../scripts/fuzzsf';

const must = (s: GameState, a: Action): GameState => { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; };
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const fund = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) { const n = h[r] ?? 0; s.players[p].hand[r] += n; s.bank[r] -= n; } };
const NAMES = ['A', 'B', 'C', 'D'];

/** Deterministic pseudo-random pick for scripted play. */
const rng = (seed: number) => { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; };

/** Play the whole 'ports' phase (10 placements) and the setup rounds with autoMove. */
function toMain(seed: number, names = NAMES): GameState {
  let s = newGame(seed, names, { scenario: 'newWorld', rollForFirst: true });
  const rnd = rng(seed * 97 + 1);
  for (let guard = 0; guard < 400 && s.phase !== 'roll' && s.phase !== 'main'; guard++) s = must(s, autoMove(s, rnd)!);
  expect(s.phase).toBe('roll');
  return s;
}
/** All vertices of region `reg` that are free and not next to a building. */
function freeVerticesOn(s: GameState, reg: number): number[] {
  return s.board.vertices.filter(v => vertexRegion(s.board, v.id) === reg && !s.buildings[v.id] && v.neighbors.every(n => !s.buildings[n])).map(v => v.id);
}
/** Place a main-phase settlement for `p` at `v` (a road is put on one of its edges so connectivity is satisfied). */
function settle(s: GameState, p: number, v: number): GameState {
  const t = structuredClone(s) as GameState;
  t.current = p; t.phase = 'main'; t.turn = Math.max(t.turn, 1);
  const e = t.board.vertices[v].edges.find(x => t.roads[x] === null && t.sf.ships[x] === null)!;
  t.roads[e] = p;
  fund(t, p, { brick: 1, lumber: 1, wool: 1, grain: 1 });
  return must(t, { type: 'placeSettlement', vertex: v });
}

describe('New World variant', () => {
  it('SF-057 New World: the game is won at 12 VP (11 is not enough)', () => {
    let s = toMain(5);
    expect(s.scenario).toBe('newWorld'); expect(s.vpTarget).toBe(12);
    // Longest Route (2) + bonus VP bring player 0 to exactly 11 VP
    s.phase = 'main'; s.current = 0; s.turn = 2;
    s.longestRoad = { holder: 0, length: 5 }; s.sf.bonus[0] = 0;
    s.sf.bonus[0] = 11 - publicVP(s, 0);
    expect(publicVP(s, 0)).toBe(11);
    s = must(s, { type: 'endTurn' });
    expect(s.phase).not.toBe('over'); expect(s.current).not.toBe(0);
    s.sf.bonus[0]++; s.current = s.players.length - 1; s.phase = 'main'; // 12 VP while another player ends their turn -> wins at the start of player 0's turn
    expect(publicVP(s, 0)).toBe(12);
    s = must(s, { type: 'endTurn' });
    expect(s.phase).toBe('over'); expect(s.winner).toBe(0);
  });

  it('SF-057 New World: every seed builds random islands from the Seafarers hex set (23 land + 19 sea, 3-5 islands of 3-9 hexes that never touch)', () => {
    const discCounts = new Map<number, number>(); const layouts = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = newGame(seed, NAMES, { scenario: 'newWorld' });
      const b = s.board;
      const sea = b.hexes.filter(h => h.terrain === 'sea'); const land = b.hexes.filter(h => h.terrain !== 'sea');
      expect(sea.length).toBe(19); expect(land.length).toBe(23); expect(b.hexes.length).toBe(42);
      const count = (t: string) => land.filter(h => h.terrain === t).length;
      expect([count('brick'), count('lumber'), count('wool'), count('grain'), count('gold')]).toEqual([5, 5, 5, 4, 4]);
      // 23 number discs, no red on gold, no adjacent 6/8
      expect(land.every(h => h.number !== null)).toBe(true);
      for (const h of land) if (h.terrain === 'gold') expect([6, 8]).not.toContain(h.number);
      const hot = land.filter(h => h.number === 6 || h.number === 8);
      for (const x of hot) for (const y of hot) if (x.id < y.id) expect(x.vertices.some(v => y.vertices.includes(v))).toBe(false);
      if (seed <= 5) for (const h of land) discCounts.set(h.number!, (discCounts.get(h.number!) ?? 0) + 1);
      // islands: 3-5 connected regions, 3-9 hexes each, different islands never adjacent
      const regions = [...new Set(land.map(h => h.region))];
      expect(regions.length).toBeGreaterThanOrEqual(3); expect(regions.length).toBeLessThanOrEqual(5);
      for (const r of regions) {
        const members = land.filter(h => h.region === r); expect(members.length).toBeGreaterThanOrEqual(3); expect(members.length).toBeLessThanOrEqual(9);
        const seen = new Set([members[0].id]); const q = [members[0].id];
        while (q.length) for (const n of hexNeighbors(b, q.pop()!)) if (members.some(m => m.id === n) && !seen.has(n)) { seen.add(n); q.push(n); }
        expect(seen.size).toBe(members.length);
      }
      for (const h of land) for (const n of hexNeighbors(b, h.id)) if (isLandTerrain(b.hexes[n].terrain)) expect(b.hexes[n].region).toBe(h.region);
      layouts.add(JSON.stringify(land.map(h => [h.q, h.r, h.region])));
    }
    // the 23 Seafarers discs appear once each in every 5-seed sample: 1x2, 3x3, 3x4, 3x5, 2x6, 2x8, 3x9, 3x10, 2x11, 1x12
    expect(Object.fromEntries(discCounts)).toEqual({ 2: 5, 3: 15, 4: 15, 5: 15, 6: 10, 8: 10, 9: 15, 10: 15, 11: 10, 12: 5 });
    expect(layouts.size).toBeGreaterThan(35); // the island layout itself is random per seed
  });

  it('SF-058 New World: the first settlement on each unexplored island gives +1 VP per player; home islands and repeats give nothing', () => {
    // find a seed/player 0 where an island is unexplored for player 0 and for at least one other player, with room to build
    let s!: GameState; let unexplored = -1; let other = -1;
    for (let seed = 1; seed <= 60 && unexplored < 0; seed++) {
      const t = toMain(seed);
      for (const p of t.players) expect(t.sf.bonus[p.id]).toBe(0); // setup settlements are on home islands: no bonus
      const home0 = t.sf.regions[0]; expect(home0.length).toBeGreaterThanOrEqual(1); expect(home0.length).toBeLessThanOrEqual(2);
      const islands = [...new Set(t.board.hexes.filter(h => isLandTerrain(h.terrain)).map(h => h.region))];
      const r = islands.find(x => !home0.includes(x) && t.players.some(p => p.id !== 0 && !t.sf.regions[p.id].includes(x)) && freeVerticesOn(t, x).length >= 3);
      if (r !== undefined) { s = t; unexplored = r; other = t.players.find(p => p.id !== 0 && !t.sf.regions[p.id].includes(r))!.id; }
    }
    expect(unexplored).toBeGreaterThanOrEqual(0);
    const before = publicVP(s, 0);
    s = settle(s, 0, freeVerticesOn(s, unexplored)[0]);
    expect(s.sf.bonus[0]).toBe(1); expect(s.sf.regions[0]).toContain(unexplored);
    expect(publicVP(s, 0)).toBe(before + 2); // settlement + 1 bonus VP
    // a second settlement on the same island gives no further bonus
    const v2 = freeVerticesOn(s, unexplored)[0]; expect(v2).toBeDefined();
    s = settle(s, 0, v2);
    expect(s.sf.bonus[0]).toBe(1);
    // the island is "unexplored" per player: another player still gets +1 on the same island
    const v1 = freeVerticesOn(s, unexplored)[0]; expect(v1).toBeDefined();
    s = settle(s, other, v1);
    expect(s.sf.bonus[other]).toBe(1); expect(s.sf.regions[other]).toContain(unexplored);
    // a settlement on a home island later in the game gives no bonus either
    const homeVert = freeVerticesOn(s, s.sf.regions[0][0])[0];
    if (homeVert !== undefined) { const b0 = s.sf.bonus[0]; s = settle(s, 0, homeVert); expect(s.sf.bonus[0]).toBe(b0); }
  });

  it('SF-058 New World: ports are placed alternately in turn order, each a random tile from the 10-port pool, at least one edge from every other port', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      let s = newGame(seed, NAMES, { scenario: 'newWorld', rollForFirst: true });
      expect(s.phase).toBe('ports'); expect(s.sf.portPool.length).toBe(10);
      expect(s.sf.portPool.filter(t => t === 'any').length).toBe(5);
      expect(s.sf.portPool.filter(t => t !== 'any').sort()).toEqual(['brick', 'grain', 'lumber', 'ore', 'wool']);
      const rnd = rng(seed * 13 + 5); const seq: number[] = [];
      for (let i = 0; i < 10; i++) {
        const actor = portsPlayer(s);
        expect(actor).toBe((s.first + i) % 4); // round-robin from the first player
        expect(actorFor(s, { type: 'placePort', edge: 0 })).toBe(actor);
        const edges = legalPortEdges(s); expect(edges.length).toBeGreaterThan(0);
        const edge = edges[Math.floor(rnd() * edges.length)];
        const type = s.sf.portPool[0];
        s = must(s, { type: 'placePort', edge });
        expect(s.board.harbors[s.board.harbors.length - 1]).toEqual({ type, edge });
        expect(s.board.harbors.length).toBe(i + 1); expect(s.sf.portTurn).toBe(i + 1);
        seq.push(edge);
      }
      expect(s.phase).toBe('setup'); expect(s.sf.portPool.length).toBe(0);
      expect(setupPlayer(s)).toBe(s.first); expect(s.current).toBe(s.first);
      orders.add(s.board.harbors.map(h => h.type).join(','));
      // every port on a coastal edge; no two ports share a corner or sit next to each other
      const hs = s.board.harbors; expect(hs.length).toBe(10);
      for (const h of hs) { expect(edgeCoastal(s.board, h.edge)).toBe(true); expect(edgeLand(s.board, h.edge) && edgeSea(s.board, h.edge)).toBe(true); }
      for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
        const a = [s.board.edges[hs[i].edge].a, s.board.edges[hs[i].edge].b]; const b = [s.board.edges[hs[j].edge].a, s.board.edges[hs[j].edge].b];
        expect(a.some(v => b.includes(v))).toBe(false); // no shared corner
        expect(a.some(v => b.some(w => s.board.vertices[v].neighbors.includes(w)))).toBe(false); // at least one edge apart
      }
    }
    expect(orders.size).toBeGreaterThan(6); // the port tile order is random per seed
  });

  it('SF-058 New World: a port may only go on a free coastal edge away from other ports, and only on the placing player\'s turn', () => {
    let s = newGame(3, NAMES, { scenario: 'newWorld', rollForFirst: true });
    const b = s.board;
    const seaSea = b.edges.find(e => e.hexes.length === 1 && b.hexes[e.hexes[0]].terrain === 'sea');
    if (seaSea) expect(err(s, { type: 'placePort', edge: seaSea.id })).toMatch(/Illegal port spot/); // frame water, no land
    const landLand = b.edges.find(e => e.hexes.length === 2 && e.hexes.every(h => isLandTerrain(b.hexes[h].terrain)))!;
    expect(landLand).toBeDefined();
    expect(err(s, { type: 'placePort', edge: landLand.id })).toMatch(/Illegal port spot/);
    // not the actor on the next turn
    const actor = portsPlayer(s); const legal0 = legalPortEdges(s);
    expect(actorFor(s, { type: 'placePort', edge: legal0[0] })).toBe(actor);
    // place one port, then the same edge and every edge touching it (or touching its corners) are refused
    const e1 = legal0[0]; s = must(s, { type: 'placePort', edge: e1 });
    expect(err(s, { type: 'placePort', edge: e1 })).toMatch(/Illegal port spot/);
    const A = b.edges[e1].a, B = b.edges[e1].b;
    const nearV = new Set([A, B, ...b.vertices[A].neighbors, ...b.vertices[B].neighbors]);
    const nearEdges = b.edges.filter(e => e.id !== e1 && (nearV.has(e.a) || nearV.has(e.b)));
    expect(nearEdges.length).toBeGreaterThan(3);
    for (const e of nearEdges) expect(legalPortEdges(s)).not.toContain(e.id);
    const legal1 = legalPortEdges(s); expect(legal1.length).toBeGreaterThan(0);
    for (const e of legal1) expect(edgeCoastal(b, e) && !nearV.has(b.edges[e].a) && !nearV.has(b.edges[e].b)).toBe(true);
    // ports phase only: the action is refused once setup has begun, and in every other scenario
    const t = structuredClone(s) as GameState; t.phase = 'setup';
    expect(err(t, { type: 'placePort', edge: legal1[0] })).toMatch(/Not placing ports/);
    const other = newGame(3, NAMES, { scenario: 'fourIslands' });
    expect(err(other, { type: 'placePort', edge: 0 })).toMatch(/Not placing ports/);
  });

  it('SF-057 New World: bots play the variant to a 12-VP winner with no illegal moves, stalls or fallbacks', () => {
    for (const seed of [1, 2, 3]) {
      const r = playGame(seed, ['smart', 'smart', 'greedy', 'greedy'], { scenario: 'newWorld' });
      expect(r.illegal).toBe(0); expect(r.capped).toBe(false); expect(r.winner).not.toBeNull();
      expect(r.vp[r.winner!]).toBeGreaterThanOrEqual(12); expect(r.fallbacks).toBe(0);
      expect(r.state.sf.portPool.length).toBe(0); expect(r.state.board.harbors.length).toBe(10);
    }
  });

  it('SF-057 New World: random legal play (fuzzer) conserves every resource and gets past the ports phase', () => {
    const r = fuzzGame('newWorld', 1, 1200);
    expect(r.conserved).toBe(true); expect(r.s.phase).not.toBe('ports'); expect(r.applied).toBeGreaterThan(30);
  });
});

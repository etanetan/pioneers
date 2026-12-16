/**
 * Map/board invariants of the 8 Seafarers scenario maps (original layouts, see docs/rules/seafarers.md "Maps"):
 * geometry consistency, island regions, number-disc restrictions, harbours, robber/pirate placement and full random playthroughs.
 */
import { describe, it, expect } from 'vitest';
import {
  newGame, GameState, SCENARIOS, SF_SCENARIOS, ScenarioId, Board, legalSetupSettlement, vertexRegion, edgeCoastal, edgeSea, edgeLand,
  isLandTerrain, hexNeighbors, robberHexes, pirateHexes, setupPlayer,
} from '../src/engine';
import { fuzzGame } from '../scripts/fuzzsf';

const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);
const make = (id: ScenarioId, seed: number) => newGame(seed, ['a', 'b', 'c', 'd'].slice(0, 3 + (seed % 2)), { scenario: id });

describe.each(SF_SCENARIOS)('map %s', (id) => {
  it('MAP-GEOMETRY board builds and vertices/edges/hexes are mutually consistent (50 seeds)', () => {
    for (const seed of SEEDS) {
      const b = make(id, seed).board;
      for (const h of b.hexes) { expect(h.vertices.length).toBe(6); expect(new Set(h.vertices).size).toBe(6); for (const v of h.vertices) expect(b.vertices[v].hexes).toContain(h.id); }
      for (const v of b.vertices) {
        expect(v.hexes.length).toBeGreaterThanOrEqual(1); expect(v.hexes.length).toBeLessThanOrEqual(3);
        expect(v.edges.length).toBe(v.neighbors.length); expect(v.edges.length).toBeGreaterThanOrEqual(2); expect(v.edges.length).toBeLessThanOrEqual(3);
        for (const n of v.neighbors) expect(b.vertices[n].neighbors).toContain(v.id);
        for (const e of v.edges) { const ed = b.edges[e]; expect([ed.a, ed.b]).toContain(v.id); expect(v.neighbors).toContain(ed.a === v.id ? ed.b : ed.a); }
      }
      const seen = new Set<string>();
      for (const e of b.edges) {
        expect(e.hexes.length === 1 || e.hexes.length === 2).toBe(true); expect(e.a).not.toBe(e.b);
        for (const h of e.hexes) { expect(b.hexes[h].vertices).toContain(e.a); expect(b.hexes[h].vertices).toContain(e.b); }
        expect(b.vertices[e.a].edges).toContain(e.id); expect(b.vertices[e.b].edges).toContain(e.id);
        const k = e.a < e.b ? `${e.a}-${e.b}` : `${e.b}-${e.a}`; expect(seen.has(k)).toBe(false); seen.add(k);
      }
      // Euler for a connected planar hex patch (V - E + F = 1 counting inner faces only)
      expect(b.vertices.length - b.edges.length + b.hexes.length).toBe(1);
    }
  });

  it('MAP-REGIONS island regions are consistent: different islands never touch (except through a desert); every island is connected', () => {
    for (const seed of SEEDS) {
      const b = make(id, seed).board;
      for (const h of b.hexes) {
        if (!isLandTerrain(h.terrain)) { expect(h.region).toBe(-1); expect(h.number).toBeNull(); } else expect(h.region).toBeGreaterThanOrEqual(0);
        if (h.terrain === 'desert') expect(h.number).toBeNull();
        if (h.number !== null) { expect(h.number).toBeGreaterThanOrEqual(2); expect(h.number).toBeLessThanOrEqual(12); expect(h.number).not.toBe(7); }
      }
      const land = b.hexes.filter(h => isLandTerrain(h.terrain));
      for (const h of land) for (const n of hexNeighbors(b, h.id)) {
        const o = b.hexes[n]; if (!isLandTerrain(o.terrain) || o.region === h.region) continue;
        expect(h.terrain === 'desert' || o.terrain === 'desert').toBe(true);
      }
      // connectivity inside each region (deserts belong to region 0)
      for (const region of new Set(land.map(h => h.region))) {
        const members = land.filter(h => h.region === region).map(h => h.id); const seen = new Set([members[0]]); const q = [members[0]];
        while (q.length) { const x = q.pop()!; for (const n of hexNeighbors(b, x)) if (members.includes(n) && !seen.has(n)) { seen.add(n); q.push(n); } }
        expect(seen.size).toBe(members.length);
      }
    }
  });

  it('MAP-NUMBERS no 6 and 8 on adjacent hexes (fixed hexes; fog hexes get their discs when discovered), no red number on gold', () => {
    for (const seed of SEEDS) {
      const b = make(id, seed).board;
      const hot = b.hexes.filter(h => h.number === 6 || h.number === 8);
      for (const x of hot) for (const y of hot) if (x.id < y.id) expect(x.vertices.some(v => y.vertices.includes(v))).toBe(false);
      for (const h of b.hexes) if (h.terrain === 'gold') expect([6, 8]).not.toContain(h.number);
      if (id === 'fourIslands') for (const h of b.hexes) if (h.terrain === 'lumber' || h.terrain === 'wool') expect([2, 3, 11, 12]).not.toContain(h.number);
    }
  });

  it('MAP-HARBOURS harbours sit on coastal edges, never share a corner, and match the scenario definition', () => {
    const [n2, n3] = SCENARIOS[id as Exclude<ScenarioId, 'base'>].ports;
    for (const seed of SEEDS) {
      const b = make(id, seed).board;
      // New World: no harbours on the board at the start; the 10 ports are placed in turn during the 'ports' phase (seafarers-newworld.test.ts)
      if (id === 'newWorld') { expect(b.harbors.length).toBe(0); continue; }
      expect(b.harbors.length).toBe(n2 + n3);
      expect(b.harbors.filter(h => h.type === 'any').length).toBe(n3);
      const corners = b.harbors.flatMap(h => [b.edges[h.edge].a, b.edges[h.edge].b]); expect(new Set(corners).size).toBe(corners.length);
      for (const h of b.harbors) { expect(edgeCoastal(b, h.edge)).toBe(true); expect(edgeLand(b, h.edge) && edgeSea(b, h.edge)).toBe(true); }
      expect(new Set(b.harbors.map(h => h.edge)).size).toBe(b.harbors.length);
    }
  });

  it('MAP-PIECES robber and pirate start legally and every player can place all starting settlements (distance + region rules)', () => {
    for (const seed of SEEDS) {
      const s = make(id, seed); const b = s.board;
      if (id === 'pirates') expect(s.robber).toBe(-1);
      else {
        expect(isLandTerrain(b.hexes[s.robber].terrain)).toBe(true); expect(s.sf.noRobberRegions).not.toContain(b.hexes[s.robber].region);
        if (b.hexes.some(h => h.terrain === 'desert')) expect(b.hexes[s.robber].terrain).toBe('desert');
        expect(robberHexes(s).length).toBeGreaterThan(5);
      }
      if (s.sf.pirateInPlay) { expect(s.sf.pirate === null || b.hexes[s.sf.pirate].terrain === 'sea').toBe(true); expect(pirateHexes(s).length).toBeGreaterThan(5); }
      else expect(s.sf.pirate).toBeNull();
      // greedy setup of all starting settlements by legality alone
      const t = structuredClone(s) as GameState; const total = t.sf.setupRounds * t.players.length;
      for (let i = 0; i < total; i++) {
        t.setup.index = i; const p = setupPlayer(t);
        const v = t.board.vertices.find(v => legalSetupSettlement(t, p, v.id));
        expect(v, `${id} seed ${seed}: no start vertex for placement ${i}`).toBeDefined(); t.buildings[v!.id] = { owner: p, kind: 'settlement' };
        if (t.sf.startRegions.length) expect(t.sf.startRegions).toContain(vertexRegion(t.board, v!.id));
      }
    }
  });

  it('MAP-SHAPE the layout (land/sea/fog cells) is the same for every seed and player count, only terrain/numbers/ports vary; same seed gives the same board', () => {
    const shape = (b: Board) => JSON.stringify(b.hexes.map(h => [h.q, h.r, h.region, h.terrain === 'sea' ? 's' : h.terrain === 'fog' ? 'f' : h.terrain === 'desert' ? 'd' : 'l']));
    const ref = shape(make(id, 1).board);
    const variants = new Set<string>();
    const shapes = new Set<string>();
    for (const seed of SEEDS) {
      const s = make(id, seed); shapes.add(shape(s.board));
      if (id !== 'newWorld') expect(shape(s.board)).toBe(ref); // New World: the island layout itself is random per seed
      expect(JSON.stringify(s.board)).toBe(JSON.stringify(make(id, seed).board));
      variants.add(JSON.stringify(s.board.hexes.map(h => [h.terrain, h.number])));
    }
    expect(variants.size).toBeGreaterThan(40);
    if (id === 'newWorld') expect(shapes.size).toBeGreaterThan(40); // 19 sea hexes, 23 land on 3-5 random islands
    expect(shape(newGame(7, ['a', 'b', 'c'], { scenario: id }).board)).toBe(shape(newGame(7, ['a', 'b', 'c', 'd'], { scenario: id }).board)); // 3 and 4 players share the map
  });

  it('MAP-FUZZ scenario games are playable by the random fuzzer without exceptions and conserve every resource (2 seeds x 1200 steps)', () => {
    for (let seed = 1; seed <= 2; seed++) {
      const r = fuzzGame(id, seed, 1200);
      expect(r.conserved, `${id} seed ${seed}`).toBe(true);
      expect(r.s.phase).not.toBe('setup'); expect(r.applied).toBeGreaterThan(30);
    }
  }, 300000);
});

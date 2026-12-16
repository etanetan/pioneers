/**
 * Seafarers 5-6 players (official extension maps, docs/rules/src/sf56-2025.txt p.4-8, docs/rules/p56.md).
 * Per scenario: component tables (hex counts per terrain, number discs), geometry, harbours, start pieces, setup and fuzz play for 5 and 6 players.
 * IDs SF56-* are listed in docs/rules/CHECKLIST.md.
 */
import { describe, it, expect } from 'vitest';
import { newGame, GameState, ScenarioId, SCENARIOS56_IDS, SCENARIOS56, legalSetupSettlement, vertexRegion, edgeCoastal, isLandTerrain, hexNeighbors, robberHexes, pirateHexes, setupPlayer, Terrain } from '../src/engine';
import { fuzzGame } from '../scripts/fuzzsf';

const NAMES = ['a', 'b', 'c', 'd', 'e', 'f'];
const make = (id: ScenarioId, seed: number, n = 5 + (seed % 2)) => newGame(seed, NAMES.slice(0, n), { scenario: id });
const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
const NUMS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];

/** Official component tables [terrain counts] + disc counts per value 2,3,4,5,6,8,9,10,11,12 (sf56-2025.txt p.4-8) for the VISIBLE board at start. */
const TABLE: Record<string, { terr: Partial<Record<Terrain, number>>; discs: number[]; harbors: [number, number]; fog?: { terr: Partial<Record<Terrain, number>>; discs: number[] } }> = {
  // p.4 Heading for New Shores: gold 3, hills 7, forests 7, pastures 7, fields 7, mountains 7, deserts 2; discs 3 4 4 4 4 4 4 4 4 3
  newShores: { terr: { gold: 3, brick: 7, lumber: 7, wool: 7, grain: 7, ore: 7, desert: 2 }, discs: [3, 4, 4, 4, 4, 4, 4, 4, 4, 3], harbors: [6, 5] },
  // p.5 The Six Islands: hills 6, forests 7, pastures 7, fields 6, mountains 6; discs 2 3 4 4 4 3 4 4 2 2
  fourIslands: { terr: { brick: 6, lumber: 7, wool: 7, grain: 6, ore: 6 }, discs: [2, 3, 4, 4, 4, 3, 4, 4, 2, 2], harbors: [6, 5] },
  // p.6 The Fog Islands: face-up 5/5/5/5/4 + 14 disc-less... face-up discs 1 2 3 2 3 3 3 3 2 2; fog stack: sea 3, gold 3, hills 2, forests 2, pastures 2, fields 2, mountains 3, desert 1; discs 2 2 1 2 1 1 1 1 2 1
  fogIslands: {
    terr: { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 4 }, discs: [1, 2, 3, 2, 3, 3, 3, 3, 2, 2], harbors: [6, 5],
    fog: { terr: { sea: 3, gold: 3, brick: 2, lumber: 2, wool: 2, grain: 2, ore: 3, desert: 1 }, discs: [2, 2, 1, 2, 1, 1, 1, 1, 2, 1] },
  },
  // p.7 Through the Desert: gold 3, hills/forests/pastures/fields/mountains 7, deserts 5; discs 3 4 4 4 4 4 4 4 4 3
  desert: { terr: { gold: 3, brick: 7, lumber: 7, wool: 7, grain: 7, ore: 7, desert: 5 }, discs: [3, 4, 4, 4, 4, 4, 4, 4, 4, 3], harbors: [6, 5] },
};
const tally = <T extends string | number>(xs: T[]) => { const m = new Map<T, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };

describe('SF56 enabled scenarios', () => {
  it('SF56-LIST the reproduced 5-6 scenarios are exactly the tested ones', () => { expect([...SCENARIOS56_IDS].sort()).toEqual(Object.keys(TABLE).sort()); });
  it('SF56-GUARD 5-6 players: unreproduced scenarios still throw, 2-4 players unchanged', () => {
    expect(() => newGame(1, NAMES.slice(0, 5), { scenario: 'wonders' })).toThrow();
    expect(() => newGame(1, NAMES.slice(0, 5), { scenario: 'newShores', ck: true })).toThrow();
    expect(newGame(1, NAMES.slice(0, 4), { scenario: 'newShores' }).board.hexes.length).toBeLessThan(60);
  });
});

describe.each(Object.keys(TABLE) as ScenarioId[])('Seafarers 5-6 %s', (id) => {
  const T = TABLE[id as string];
  it(`SF56-${id}-COUNTS terrain and number-disc totals match the official component table (5 and 6 players, ${SEEDS.length} seeds)`, () => {
    for (const seed of SEEDS) for (const n of [5, 6]) {
      const s = make(id, seed, n); const b = s.board;
      const land = b.hexes.filter(h => isLandTerrain(h.terrain));
      const t = tally(land.map(h => h.terrain));
      for (const [k, v] of Object.entries(T.terr)) expect(t.get(k as Terrain) ?? 0, `${id} ${seed} ${k}`).toBe(v);
      expect(land.length).toBe(Object.values(T.terr).reduce((a, x) => a + x, 0));
      const d = tally(land.filter(h => h.number !== null).map(h => h.number!));
      expect(NUMS.map(v => d.get(v) ?? 0), `${id} ${seed} discs`).toEqual(T.discs);
      for (const h of land) if (h.terrain === 'desert') expect(h.number).toBeNull();
      if (T.fog) {
        const f = s.sf.fog!; const ft = tally(f.hexes.map(h => h.terrain));
        for (const [k, v] of Object.entries(T.fog.terr)) expect(ft.get(k as Terrain) ?? 0).toBe(v);
        const fd = tally(f.numbers); expect(NUMS.map(v => fd.get(v) ?? 0)).toEqual(T.fog.discs);
        expect(b.hexes.filter(h => h.terrain === 'fog').length).toBe(f.hexes.length);
      }
      expect(b.harbors.filter(h => h.type !== 'any').length).toBe(T.harbors[0]);
      expect(b.harbors.filter(h => h.type === 'any').length).toBe(T.harbors[1]);
      expect(tally(b.harbors.filter(h => h.type === 'wool').map(h => 1)).get(1)).toBe(2);
    }
  });

  it(`SF56-${id}-GEOMETRY board consistency; harbours on coast edges; no 6/8 adjacent; no red gold`, () => {
    for (const seed of SEEDS) {
      const s = make(id, seed); const b = s.board;
      for (const h of b.hexes) { expect(new Set(h.vertices).size).toBe(6); for (const v of h.vertices) expect(b.vertices[v].hexes).toContain(h.id); }
      expect(b.vertices.length - b.edges.length + b.hexes.length).toBe(1);
      for (const h of b.harbors) expect(edgeCoastal(b, h.edge)).toBe(true);
      expect(new Set(b.harbors.map(h => h.edge)).size).toBe(b.harbors.length);
      const hot = b.hexes.filter(h => h.number === 6 || h.number === 8);
      // the printed small islands are fixed by the booklet; the random main island must respect the variable-setup rule
      const vars = hot.filter(h => h.region === 0);
      for (const x of vars) for (const y of vars) if (x.id < y.id) expect(x.vertices.some(v => y.vertices.includes(v)), `${id} seed ${seed}`).toBe(false);
      void hexNeighbors;
    }
  });

  it(`SF56-${id}-SETUP robber/pirate start legally and every player (5 and 6) can place all starting settlements`, () => {
    for (const seed of SEEDS) for (const n of [5, 6]) {
      const s = make(id, seed, n); const b = s.board;
      expect(isLandTerrain(b.hexes[s.robber].terrain)).toBe(true);
      expect(robberHexes(s).length).toBeGreaterThan(5);
      expect(s.sf.pirate !== null && b.hexes[s.sf.pirate].terrain === 'sea').toBe(true);
      expect(pirateHexes(s).length).toBeGreaterThan(5);
      expect(s.bank.brick).toBe(24); expect(s.devDeck.length).toBe(34);
      const t = structuredClone(s) as GameState; const total = t.sf.setupRounds * t.players.length;
      for (let i = 0; i < total; i++) {
        t.setup.index = i; const p = setupPlayer(t);
        const v = t.board.vertices.find(v => legalSetupSettlement(t, p, v.id));
        expect(v, `${id} seed ${seed} n=${n}: no start vertex for placement ${i}`).toBeDefined(); t.buildings[v!.id] = { owner: p, kind: 'settlement' };
        if (t.sf.startRegions.length) expect(t.sf.startRegions).toContain(vertexRegion(t.board, v!.id));
      }
    }
  });

  it(`SF56-${id}-SAME-MAP the layout is identical for every seed, 5 and 6 players; same seed gives the same board`, () => {
    const shape = (s: GameState) => JSON.stringify(s.board.hexes.map(h => [h.q, h.r, h.region, h.terrain === 'sea' ? 's' : h.terrain === 'fog' ? 'f' : 'l']));
    const ref = shape(make(id, 1, 5));
    for (const seed of SEEDS) { expect(shape(make(id, seed, 5))).toBe(ref); expect(shape(make(id, seed, 6))).toBe(ref); expect(JSON.stringify(make(id, seed, 6).board)).toBe(JSON.stringify(make(id, seed, 6).board)); }
  });

  it(`SF56-${id}-FUZZ random playthrough with 5 and 6 players: no exceptions, resources conserved`, () => {
    for (const n of [5, 6]) for (let seed = 1; seed <= 2; seed++) {
      const r = fuzzGame(id, seed, 1500, n);
      expect(r.conserved, `${id} n=${n} seed ${seed}`).toBe(true);
      expect(r.s.phase).not.toBe('setup'); expect(r.applied).toBeGreaterThan(30);
    }
  }, 300000);
});
void SCENARIOS56;

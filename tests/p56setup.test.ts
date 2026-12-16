/**
 * Official 5-6 player setup (docs/rules/p56.md "Setup"): lettered token spiral, fixed frame harbors, beginner board. IDs P56-SPIRAL-*, P56-HARBOR-*, P56-BEGIN-*.
 */
import { describe, it, expect } from 'vitest';
import { newGame, P56_COORDS, P56_NUMBERS, P56_SPIRAL_VALUES, P56_CORNERS, spiralOrder56, placeTokensSpiral, P56_FIXED_HARBOR_TYPES, edgeCoastal } from '../src/engine';
import { geometry, sixEightAdjacent } from '../src/engine/board';
import { shuffle } from '../src/engine/rng';
import type { Hex, Terrain } from '../src/engine/types';

const names = (n: number) => Array.from({ length: n }, (_, i) => `P${i}`);
const TERR: Terrain[] = [...Array(6).fill('lumber'), ...Array(6).fill('wool'), ...Array(6).fill('grain'), ...Array(5).fill('brick'), ...Array(5).fill('ore'), 'desert', 'desert'];
const sorted = (a: number[]) => [...a].sort((x, y) => x - y);

describe('lettered token spiral [p56-2022 p.4-5]', () => {
  it('P56-SPIRAL-01 28 tokens A..Y,ZA,ZB,ZC: 2 x2, 12 x2, 3-6 and 8-11 x3 each; the letter order is a permutation of exactly that set', () => {
    expect(P56_SPIRAL_VALUES.length).toBe(28);
    expect(sorted(P56_SPIRAL_VALUES)).toEqual(sorted(P56_NUMBERS));
    expect(P56_SPIRAL_VALUES.filter(n => n === 7).length).toBe(0);
  });
  it('P56-SPIRAL-02 the spiral order never puts 6/8 next to 6/8: every start corner x every pair of desert positions (the official sequence is designed this way, no 6/8 rule is enforced separately)', () => {
    const { hexes } = geometry(P56_COORDS);
    for (const start of P56_CORNERS) {
      const order = spiralOrder56(hexes, start);
      expect(order.length).toBe(30); expect(new Set(order).size).toBe(30); expect(order[0]).toBe(start);
      for (let a = 0; a < 30; a++) for (let b = a + 1; b < 30; b++) {
        const hs = hexes.map(h => ({ ...h, terrain: 'lumber' as Terrain, number: null as number | null }));
        hs[a].terrain = 'desert'; hs[b].terrain = 'desert';
        if (hs[start].terrain === 'desert') continue; // A is placed on a non-desert corner
        placeTokensSpiral(hs as Hex[], start);
        expect(sixEightAdjacent(hs as Hex[]), `start ${start} deserts ${a},${b}`).toBe(false);
      }
    }
  });
  it('P56-SPIRAL-03 consecutive spiral positions always touch (one continuous outside-in path); from the upper-right corner it first runs left along the top row (counter-clockwise)', () => {
    const { hexes } = geometry(P56_COORDS);
    for (const start of P56_CORNERS) {
      const o = spiralOrder56(hexes, start); let jumps = 0;
      for (let i = 0; i + 1 < o.length; i++) if (hexes[o[i]].vertices.filter(v => hexes[o[i + 1]].vertices.includes(v)).length !== 2) jumps++;
      expect(jumps).toBe(0);
      if (start === P56_CORNERS[0]) expect(o.slice(0, 4)).toEqual([2, 1, 0, 3]); // the spiral is one continuous path: each ring continues in the ring inside it
    }
  });
  it('P56-SPIRAL-04 variable setup (default): tokens follow the spiral from a corner hex: A..ZC read back along the board gives the official order', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = newGame(seed, names(5 + (seed % 2))); const hs = s.board.hexes;
      const starts = P56_CORNERS.filter(c => {
        const o = spiralOrder56(hs, c); return o.filter(id => hs[id].terrain !== 'desert').map(id => hs[id].number).join() === P56_SPIRAL_VALUES.join();
      });
      expect(starts.length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      expect(hs.every(h => (h.terrain === 'desert') === (h.number === null))).toBe(true);
      expect(sixEightAdjacent(hs)).toBe(false);
    }
  });
  it('P56-SPIRAL-05 variable setup shuffles the 30 hexes (terrain mix 6/6/6/5/5/2) and different seeds give different boards and different start corners', () => {
    const starts = new Set<string>(); const boards = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const s = newGame(seed, names(6)); const hs = s.board.hexes;
      expect(sorted(hs.map(h => TERR.indexOf(h.terrain)))).toEqual(sorted(TERR.map(t => TERR.indexOf(t))));
      boards.add(hs.map(h => h.terrain).join());
      for (const c of P56_CORNERS) if (spiralOrder56(hs, c).filter(id => hs[id].terrain !== 'desert').map(id => hs[id].number).join() === P56_SPIRAL_VALUES.join()) starts.add(String(c));
    }
    expect(boards.size).toBeGreaterThan(50); expect(starts.size).toBeGreaterThanOrEqual(4);
    expect(shuffle({ rng: 1 }, [1, 2, 3]).length).toBe(3);
  });
});

describe('official frame harbors [p56-2022 p.3]', () => {
  it('P56-HARBOR-01 fixed harbors by default: same 11 edges and types in every game, on the coast, no two sharing a corner', () => {
    const a = newGame(1, names(5)).board.harbors, b = newGame(99, names(6)).board.harbors;
    expect(a).toEqual(b); expect(a.map(h => h.type)).toEqual(P56_FIXED_HARBOR_TYPES);
    const board = newGame(1, names(5)).board;
    for (const h of a) expect(edgeCoastal(board, h.edge)).toBe(true);
    expect(new Set(a.flatMap(h => [board.edges[h.edge].a, board.edges[h.edge].b])).size).toBe(22);
  });
  it('P56-HARBOR-02 random harbor option shuffles the 11 pieces over the same 11 frame positions', () => {
    const fixed = newGame(1, names(5)).board.harbors; const types = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const r = newGame(seed, names(5), { randomHarbors: true }).board.harbors;
      expect(r.map(h => h.edge)).toEqual(fixed.map(h => h.edge));
      expect([...r.map(h => h.type)].sort()).toEqual([...fixed.map(h => h.type)].sort());
      types.add(r.map(h => h.type).join());
    }
    expect(types.size).toBeGreaterThan(10);
  });
});

describe('beginner layout [p56-2022 p.5 "Starting Set-up for 5-6 New Players"]', () => {
  const beg = (n = 5) => newGame(3, names(n), { beginnerBoard: true });
  it('P56-BEGIN-01 fixed hexes and tokens (identical for every seed), 28 tokens, deserts at the top right and the left of the 4th row, robber on a desert', () => {
    const a = beg(5).board.hexes, b = newGame(77, names(6), { beginnerBoard: true }).board.hexes;
    expect(a.map(h => [h.terrain, h.number])).toEqual(b.map(h => [h.terrain, h.number]));
    expect(a[2].terrain).toBe('desert'); expect(a[12].terrain).toBe('desert');
    expect(sorted(a.filter(h => h.number !== null).map(h => h.number!))).toEqual(sorted(P56_NUMBERS));
    expect(beg(6).board.hexes[beg(6).robber].terrain).toBe('desert');
  });
  it('P56-BEGIN-02 the beginner board is itself a spiral placement of the official sequence (starting at the upper-right corner, its desert skipped): no 6/8 touch', () => {
    const hs = beg().board.hexes;
    expect(spiralOrder56(hs, P56_CORNERS[0]).filter(id => hs[id].terrain !== 'desert').map(id => hs[id].number)).toEqual(P56_SPIRAL_VALUES);
    expect(sixEightAdjacent(hs)).toBe(false);
  });
  it('P56-BEGIN-03 terrain mix is 6 forest, 6 pasture, 6 fields, 5 hills, 5 mountains, 2 deserts', () => {
    const c: Record<string, number> = {}; for (const h of beg().board.hexes) c[h.terrain] = (c[h.terrain] ?? 0) + 1;
    expect(c).toEqual({ lumber: 6, wool: 6, grain: 6, brick: 5, ore: 5, desert: 2 });
  });
});

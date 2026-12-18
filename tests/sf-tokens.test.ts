/**
 * X-027: every producing land hex carries a number disc; deserts / sea carry none. "Through the Desert" once marked its land strip
 * beyond the desert as numberless ('a' cells), so sheep/gold/grain hexes there showed no token. Disc multiset must equal the pool.
 */
import { describe, it, expect } from 'vitest';
import { newGame, ScenarioId } from '../src/engine';

const DISC_CYCLE = [6, 8, 5, 9, 4, 10, 3, 11, 6, 8, 5, 9, 4, 10, 3, 11, 2, 12];
const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
const SEEDS = Array.from({ length: 80 }, (_, i) => i + 1);

describe.each(['desert', 'newShores', 'fourIslands'] as ScenarioId[])('X-027 number discs: %s', (id) => {
  for (const players of [3, 4, 5, 6]) {
    it(`${players} players: all producing hexes numbered, deserts/sea not, discs = pool (80 seeds)`, () => {
      for (const seed of SEEDS) {
        const g = newGame(seed, ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, players), { scenario: id, maxPlayers: players } as never);
        const hexes = g.board.hexes;
        const producing = hexes.filter(h => !['sea', 'fog', 'desert'].includes(h.terrain));
        for (const h of producing) expect(h.number, `${id} p${players} seed ${seed} hex ${h.id} ${h.terrain}`).toBeTypeOf('number');
        for (const h of hexes.filter(h => ['sea', 'desert'].includes(h.terrain))) expect(h.number).toBeNull();
        if (players <= 4) expect(sorted(producing.map(h => h.number!))).toEqual(sorted(Array.from({ length: producing.length }, (_, i) => DISC_CYCLE[i % DISC_CYCLE.length])));
      }
    });
  }
});

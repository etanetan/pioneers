/**
 * Seafarers 5-6 players: official scenario definitions (maps in maps56.ts). Victory targets are the 3-4 player ones: the 5-6
 * booklets say each scenario "is played as specified in the 3-4 player scenario" and list no different VP target (docs/rules/p56.md).
 * Component tables per scenario: docs/rules/src/sf56-2025.txt p.4-12 (hex / disc / harbour totals checked in tests/sf56.test.ts).
 */
import { Harbor, ScenarioId, Terrain } from './types';
import { SCENARIOS, ScenarioDef } from './scenarios';
import { MAPS56 } from './maps56';
import { P56_TERRAINS } from './p56';

/** Main-island discs of New Shores: the table's 38 discs (2 and 12 x3, others x4) minus the 10 printed on the small islands (one of each 2..12 but 7). */
const NEW_SHORES_MAIN_DISCS = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12];

/** 6 special 2:1 (one per resource + a second wool) and 5 generic 3:1 harbours, drawn at random onto the printed spots. */
const PORT_POOL: Harbor['type'][] = ['brick', 'lumber', 'wool', 'wool', 'grain', 'ore', 'any', 'any', 'any', 'any', 'any'];

type Impl = Exclude<ScenarioId, 'base'>;
function def56(id: Impl, extra: Partial<NonNullable<ScenarioDef['p56']>>): ScenarioDef {
  const m = MAPS56[id]; const base = SCENARIOS[id];
  return { ...base, map: m.rows, p56: { ports: m.ports, pirate: m.pirate, portPool: PORT_POOL, ...extra } };
}

/** Scenarios of Seafarers 5-6 that are fully reproduced and enabled for 5 and 6 players. */
export const SCENARIOS56: Partial<Record<Impl, ScenarioDef>> = {
  // p.4: the 30-hex main island uses the CATAN 5-6 variable setup (30 hexes, 28 discs); ten small-island hexes are fixed
  newShores: def56('newShores', { pool: { terrains: P56_TERRAINS, numbers: NEW_SHORES_MAIN_DISCS } }),
  // p.5: six fixed islands of 5-6 hexes (32 discs); robber on the pasture 12
  fourIslands: def56('fourIslands', { robber: { terrain: 'wool', number: 12 } }),
  // p.6: two fixed islands (24 hexes) + 18 face-down fog hexes (14 discs); harbours are printed (6 x 2:1 incl. 2 wool, 5 x 3:1)
  fogIslands: def56('fogIslands', {
    portTypes: MAPS56.fogIslands.porttypes as Harbor['type'][], portPool: undefined, robber: { terrain: 'grain', number: 12 },
    fog: {
      terrains: [...Array(3).fill('sea'), ...Array(3).fill('gold'), 'brick', 'brick', 'lumber', 'lumber', 'wool', 'wool', 'grain', 'grain', ...Array(3).fill('ore'), 'desert'] as Terrain[],
      numbers: [2, 2, 3, 3, 4, 5, 5, 6, 8, 9, 10, 11, 11, 12],
    },
  }),
  // p.7: fixed map (63 hexes, 38 discs, 5 deserts)
  desert: def56('desert', {}),

  // p.8: three fixed rows of 29 numbered hexes + six numberless 2-hex islets with 10 VP tokens, 6 development cards and 8 harbours on their edges
  tribe: def56('tribe', { portPool: undefined, tokens: MAPS56.tribe.tokens as NonNullable<ScenarioDef['p56']>['tokens'], robber: { terrain: 'desert' } }),
};

export const SCENARIOS56_IDS = Object.keys(SCENARIOS56) as Impl[];
/** Scenario definition for a player count (5-6 players use the official 5-6 map when it is reproduced). */
export function scenarioDef(id: Impl, players: number): ScenarioDef {
  return (players > 4 && SCENARIOS56[id]) || SCENARIOS[id];
}
export const hasScenario56 = (id: ScenarioId): boolean => id !== 'base' && !!SCENARIOS56[id];

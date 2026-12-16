/**
 * 5-6 player extension (base game and Cities & Knights): bigger 30-hex board, extra supply sizes and the
 * Special Building Phase (SBP). Decisions and citations: docs/rules/p56.md.
 */
import { Board, GameState, Harbor, Hex, Terrain } from './types';
import { geometry, sixEightAdjacent } from './board';
import { randInt, shuffle } from './rng';

/** Rows of the 5-6 player frame: 3,4,5,6,5,4,3 = 30 land hexes (pointy-top axial coordinates, centred). */
export const P56_ROWS = [3, 4, 5, 6, 5, 4, 3];
export const P56_COORDS: [number, number][] = [];
P56_ROWS.forEach((len, i) => {
  const r = i - 3;
  const qmin = -(len + r) / 2;
  for (let k = 0; k < len; k++) P56_COORDS.push([qmin + k, r]);
});

/** 30 land hexes: 6 forest, 6 pasture, 6 fields, 5 hills, 5 mountains, 2 deserts. */
export const P56_TERRAINS: Terrain[] = [
  ...Array(6).fill('lumber'), ...Array(6).fill('wool'), ...Array(6).fill('grain'),
  ...Array(5).fill('brick'), ...Array(5).fill('ore'), 'desert', 'desert',
];
/** 28 number tokens of the 2022 rulebook (docs/rules/src/p56-2022.txt p.5): 2 x2, 12 x2, every other value x3 (3-6, 8-11). */
export const P56_NUMBERS = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12];
/**
 * Values of the lettered tokens A..Y, ZA, ZB, ZC in placement order. The letter->value list is NOT printed in the 2022 booklet; it is read back
 * from its "Starting Set-up for 5-6 New Players" board (spiral from the upper-right corner, the desert there is skipped). Verified: this order
 * (and only this order, no rotation of it) never puts a 6/8 next to a 6/8 for any desert placement and any of the six start corners (test P56-SPIRAL-02).
 */
export const P56_SPIRAL_VALUES = [6, 10, 6, 3, 12, 8, 9, 12, 8, 5, 11, 8, 4, 11, 9, 2, 11, 5, 10, 3, 9, 4, 3, 10, 5, 4, 2, 6];
/** Official frame harbors (11): 5 generic 3:1 + 2:1 brick, lumber, grain, ore and TWO wool (the 3-3 frame piece adds a wool harbor, the 5-5 piece a 3:1). */
export const P56_HARBORS: Harbor['type'][] = ['any', 'any', 'any', 'any', 'any', 'brick', 'lumber', 'wool', 'wool', 'grain', 'ore'];
export const P56_BANK = 24;
/** 34 development cards: 20 knights, 5 VP, 3 road building, 3 year of plenty, 3 monopoly. */
export const P56_DEV: Record<string, number> = { knight: 20, victoryPoint: 5, roadBuilding: 3, yearOfPlenty: 3, monopoly: 3 };
/** Commodity supply per type (flag: base C&K is 12; the extension size is not in the repo's text, see p56.md). */
export const P56_COMMODITIES = 18;

export const isP56 = (s: Pick<GameState, 'players'>): boolean => s.players.length >= 5;
/** 5-6 players with the official Paired Players turn structure (the default). */
export const usesPaired = (s: Pick<GameState, 'players' | 'p56'>): boolean => isP56(s) && s.p56 === 'paired';
/** 5-6 players with the classic Special Building Phase (older editions; also games saved before Paired Players existed). */
export const usesSbp = (s: Pick<GameState, 'players' | 'p56'>): boolean => isP56(s) && s.p56 !== 'paired';
/** The third player to the left of player 1 is player 2 (5-6 players: 5p -> two seats before player 1, 6p -> directly opposite). */
export const pairedP2 = (p1: number, n: number): number => (p1 + 3) % n;
/** True while the Paired Players "player 2" part of the turn is running (no player trade, no roll). */
export const isPlayer2Part = (s: Pick<GameState, 'pp'>): boolean => !!s.pp && s.pp.part === 2;

/** (row, index) -> hex id in `P56_COORDS` order (rows 3,4,5,6,5,4,3). */
const ROW_START = [0, 3, 7, 12, 18, 23, 27];
const hid = (row: number, k: number) => ROW_START[row] + k;
/** Spiral rings as (row, index): outer ring from the upper-right corner counter-clockwise, then the second ring, then the centre four. */
const RING1: [number, number][] = [[0, 2], [0, 1], [0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [6, 1], [6, 2], [5, 3], [4, 4], [3, 5], [2, 4], [1, 3]];
const RING2: [number, number][] = [[1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [5, 2], [4, 3], [3, 4], [2, 3]];
const RING3: [number, number][] = [[2, 2], [3, 2], [4, 2], [3, 3]];
/** The six corner hexes of the frame: tokens may start on any of them [p56-2022 p.4 step 3]. */
export const P56_CORNERS = [hid(0, 2), hid(0, 0), hid(3, 0), hid(6, 0), hid(6, 2), hid(3, 5)];

/**
 * Hex ids in token placement order for a spiral starting on corner hex `start` (counter-clockwise, outside in, [p56-2022 p.4 step 3]).
 * Each ring continues in the ring inside it: the second ring starts next to the start hex, the centre ring next to the second ring's first hex.
 */
export function spiralOrder56(hexes: { id: number; vertices: number[] }[], start: number): number[] {
  const ids = (r: [number, number][]) => r.map(([a, b]) => hid(a, b));
  const touch = (a: number, b: number) => hexes[a].vertices.filter(v => hexes[b].vertices.includes(v)).length === 2; // neighbours share an edge
  const rot = <T,>(arr: T[], i: number) => arr.slice(i).concat(arr.slice(0, i));
  const r1 = ids(RING1), r2 = ids(RING2), r3 = ids(RING3);
  const o1 = rot(r1, r1.indexOf(start));
  const j = r2.findIndex(h => touch(h, start)); const o2 = rot(r2, j);
  const k = r3.findIndex(h => touch(h, o2[0])); const o3 = rot(r3, k);
  return [...o1, ...o2, ...o3];
}

/** Official number-token placement: tokens in letter order along the spiral, skipping deserts. */
export function placeTokensSpiral(hexes: Hex[], start: number) {
  let n = 0;
  for (const id of spiralOrder56(hexes, start)) {
    const h = hexes[id];
    h.number = h.terrain === 'desert' ? null : P56_SPIRAL_VALUES[n++];
  }
}

/** Starting Set-up for 5-6 New Players [p56-2022 p.5], row by row: terrain + number. */
const BEGINNER: [Terrain, number | null][] = [
  ['brick', 10], ['wool', 6], ['desert', null],
  ['brick', 6], ['grain', 2], ['ore', 9], ['brick', 11],
  ['lumber', 3], ['ore', 11], ['lumber', 5], ['grain', 10], ['wool', 4],
  ['desert', null], ['wool', 5], ['grain', 4], ['ore', 6], ['wool', 3], ['grain', 8],
  ['lumber', 12], ['ore', 10], ['wool', 2], ['brick', 4], ['lumber', 11],
  ['lumber', 8], ['grain', 3], ['lumber', 9], ['grain', 5],
  ['brick', 9], ['wool', 12], ['ore', 8],
];
/**
 * Fixed harbor frame [p56-2022 p.3 illustration + p.5 board picture]: (row, index, side) of the coast hex edge each harbor piece faces, clockwise from the
 * top left. Types as printed: 5 x 3:1, 2:1 wool x2 (one on the 3-3 frame piece, bottom right), brick, lumber, grain, ore. Read from the picture (+-1 edge).
 */
const HARBOR_SITES: [number, number, 'NE' | 'E' | 'SE' | 'SW' | 'W' | 'NW'][] = [
  [0, 0, 'NW'], [0, 1, 'NE'], [1, 3, 'NE'], [3, 5, 'E'], [4, 4, 'SE'], [6, 2, 'E'], [6, 1, 'SE'], [6, 0, 'SW'], [5, 0, 'W'], [3, 0, 'SW'], [2, 0, 'W'],
];
export const P56_FIXED_HARBOR_TYPES: Harbor['type'][] = ['any', 'wool', 'any', 'any', 'brick', 'wool', 'lumber', 'any', 'grain', 'any', 'ore'];
const SIDE_K = { NE: 0, E: 1, SE: 2, SW: 3, W: 4, NW: 5 } as const;

export interface Board56Options { /** fixed "Starting Set-up for 5-6 New Players" hexes + tokens */ beginner?: boolean; /** shuffle the 11 harbor pieces over the frame sites */ randomHarbors?: boolean }

export function generateBoard56(rng: { rng: number }, opts: Board56Options = {}): Board {
  const { hexes, vertices, edges } = geometry(P56_COORDS);
  hexes.forEach(h => { h.region = 0; h.number = null; });
  if (opts.beginner) hexes.forEach((h, i) => { h.terrain = BEGINNER[i][0]; h.number = BEGINNER[i][1]; });
  else {
    // experienced players: shuffle the 30 hexes, then place the lettered tokens along the spiral from a random non-desert corner (A on a corner)
    const terrains = shuffle(rng, P56_TERRAINS);
    hexes.forEach((h, i) => { h.terrain = terrains[i]; });
    const corners = P56_CORNERS.filter(c => hexes[c].terrain !== 'desert');
    placeTokensSpiral(hexes as Hex[], corners[randInt(rng, corners.length)]);
  }
  const types = opts.randomHarbors ? shuffle(rng, P56_HARBORS) : P56_FIXED_HARBOR_TYPES;
  const harbors: Harbor[] = HARBOR_SITES.map(([row, k, side], i) => {
    const h = hexes[hid(row, k)], a = h.vertices[SIDE_K[side]], b = h.vertices[(SIDE_K[side] + 1) % 6];
    const e = edges.find(x => (x.a === a && x.b === b) || (x.a === b && x.b === a))!;
    return { type: types[i], edge: e.id };
  });
  return { hexes: hexes as Hex[], vertices, edges, harbors };
}

// ---------- Special Building Phase ----------
/** Actions a player may take during their Special Building Phase turn: build / buy a development card / skip. No trading, no card plays. */
export const SBP_ACTIONS = new Set([
  'placeRoad', 'placeSettlement', 'buildCity', 'buyDev', 'endTurn',
  'recruitKnight', 'promoteKnight', 'activateKnight', 'buildWall', 'improveCity', // C&K builds
]);

/** After `turnPlayer` ends their turn, every other player (clockwise) gets one building-only turn. */
export function startSbp(s: GameState, turnPlayer: number) {
  const n = s.players.length;
  const order: number[] = [];
  for (let i = 1; i < n; i++) order.push((turnPlayer + i) % n);
  s.sbp = { turn: turnPlayer, order };
  s.phase = 'sbp'; s.current = order[0]; s.trade = null;
  s.log.push(`Special Building Phase: ${s.players[order[0]].name} may build.`);
}

/** The current SBP player is done: hand over to the next one, or start the next regular turn. */
export function advanceSbp(s: GameState) {
  const sbp = s.sbp!; const me = s.players[s.current];
  for (const k of Object.keys(me.newDev) as (keyof typeof me.newDev)[]) { me.dev[k] += me.newDev[k]; me.newDev[k] = 0; } // cards bought now may be played on their next turn
  sbp.order.shift();
  if (sbp.order.length) { s.current = sbp.order[0]; s.log.push(`${s.players[s.current].name} may build.`); return; }
  s.sbp = null; s.current = (sbp.turn + 1) % s.players.length; s.turn++;
  s.phase = 'roll'; s.dice = null; s.devPlayedThisTurn = false;
}

/**
 * 5-6 player extension (base game and Cities & Knights): bigger 30-hex board, extra supply sizes and the
 * Special Building Phase (SBP). Decisions and citations: docs/rules/p56.md.
 */
import { Board, GameState, Harbor, Hex, Terrain } from './types';
import { geometry, sixEightAdjacent } from './board';
import { shuffle } from './rng';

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
/** 28 number tokens as counted in the official illustration B (docs/rules/src/p56-old.txt p.2): 2 x1, 12 x3, every other value x3. */
export const P56_NUMBERS = [2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12, 12];
/** 11 harbors: 6 generic 3:1 + one 2:1 per resource. */
export const P56_HARBORS: Harbor['type'][] = ['any', 'any', 'any', 'any', 'any', 'any', 'brick', 'lumber', 'wool', 'grain', 'ore'];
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

export function generateBoard56(rng: { rng: number }): Board {
  const { hexes, vertices, edges } = geometry(P56_COORDS);
  const terrains = shuffle(rng, P56_TERRAINS);
  hexes.forEach((h, i) => { h.terrain = terrains[i]; h.region = 0; h.number = null; });
  const land = hexes.filter(h => h.terrain !== 'desert');
  // No adjacent 6/8 whenever possible: reshuffle the tokens (bounded retries; the last attempt is kept if none is clean).
  let best: number[] = shuffle(rng, P56_NUMBERS);
  for (let t = 0; t < 400; t++) {
    const nums = shuffle(rng, P56_NUMBERS);
    land.forEach((h, i) => { h.number = nums[i]; });
    if (!sixEightAdjacent(hexes)) { best = nums; break; }
  }
  land.forEach((h, i) => { h.number = best[i]; });
  // coast edges in angular order; 11 harbors spread evenly, never on neighbouring edges
  const coast = edges.filter(e => e.hexes.length === 1).map(e => {
    const mx = (vertices[e.a].x + vertices[e.b].x) / 2, my = (vertices[e.a].y + vertices[e.b].y) / 2;
    return { id: e.id, ang: Math.atan2(my - 0, mx + Math.sqrt(3) * 0.5) }; // board centre sits at x = -sqrt(3)/2 (rows centred on -0.5 columns)
  }).sort((p, q) => p.ang - q.ang);
  const types = shuffle(rng, P56_HARBORS);
  const harbors: Harbor[] = types.map((type, i) => ({ type, edge: coast[Math.floor((i * coast.length) / types.length)].id }));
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

/** Cloth for Catan (CN3083 p.14-15). STUB — hooks called from game.ts; see docs/rules/seafarers.md. */
import { GameState } from '../types';

/** Called once from newGame: fill s.sf.cloth (villages = board hexes with `village`, 5 cloth each, supply 10, held per player). */
export function initCloth(_s: GameState): void {}
/** After any ship/road/settlement placement or ship move by player p: establish trade with newly connected villages (take 1 cloth each). */
export function clothAfterBuild(_s: GameState, _p: number): void {}
/** Production phase: villages whose number was rolled give 1 cloth to each trader. Called after normal production. */
export function clothProduce(_s: GameState, _sum: number): void {}
/** True if the ship on `edge` belongs to a closed route (building <-> village) and so may not be moved. */
export function clothShipClosed(_s: GameState, _p: number, _edge: number): boolean { return false; }
/** End of a player's turn: end-of-game check (5+ villages empty => most VP wins, tie => most cloth). Sets phase 'over'/winner if so. */
export function clothEndTurn(_s: GameState): void {}
/** VP from cloth (1 per 2 tokens). */
export function clothVP(_s: GameState, _p: number): number { return 0; }
/** May player p move the pirate? (needs a route to a village) */
export function clothPirateAllowed(_s: GameState, _p: number): boolean { return true; }

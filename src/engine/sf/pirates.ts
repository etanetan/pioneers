/** The Pirate Islands (CN3083 p.16-17). STUB — hooks called from game.ts; see docs/rules/seafarers.md. */
import { GameState } from '../types';

/** Called once from newGame: fill s.sf.pirates (track, fortresses, beachheads), prebuild 1 settlement + 1 ship per player, adjust dev deck (3p: remove VP; 4p: VP counts as Knight). */
export function initPirates(_s: GameState): void {}
/** Right after the dice are rolled, BEFORE production / resolving a 7: move the fleet and resolve attacks. */
export function piratesAfterRoll(_s: GameState, _d1: number, _d2: number): void {}
/** Extra legality for a new/moved ship (single unbranched line to beachhead/fortress, shortest path). Return false to forbid. */
export function piratesShipAllowed(_s: GameState, _p: number, _edge: number): boolean { return true; }
/** Playing a Knight in this scenario converts a ship into a warship instead of moving the robber. Return an error or null (and mutate s). */
export function piratesPlayKnight(_s: GameState, _p: number): string | null { return null; }
/** End of Action phase (called from endTurn before the turn passes): attack fortress if route reaches it. Return true if the turn ends immediately. */
export function piratesEndOfAction(_s: GameState, _p: number): void {}
/** Extra win condition: fortress captured. */
export function piratesWinOk(_s: GameState, _p: number): boolean { return true; }
/** Vertices (fortresses) that block settlement placement / distance rule. */
export function piratesBlockedVertex(_s: GameState, _v: number): boolean { return false; }
/** On a 7 (after discards), when the robber is not in play: the roller steals 1 random card from `victim` (any other player with cards; if nobody has cards, just advance). Must set s.phase = s.afterRobber when done. Return an error string or null. */
export function piratesRobber(s: GameState, _victim: number | undefined): string | null { s.phase = s.afterRobber; return null; }

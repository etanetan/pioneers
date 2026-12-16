/** The Wonders of Catan (CN3083 p.18-19). STUB — hooks called from game.ts; see docs/rules/seafarers.md. */
import { GameState, WonderId } from '../types';

export const WONDER_IDS: WonderId[] = ['bridge', 'wall', 'theater', 'castle', 'monument'];
/** Called once from newGame: fill s.sf.wonders (tiles, markers on land vertices) and s.sf.noStartVertices. */
export function initWonders(_s: GameState): void {}
export function claimWonder(_s: GameState, _p: number, _w: WonderId): string | null { return 'Wonders not implemented'; }
export function buildWonderLevel(_s: GameState, _p: number): string | null { return 'Wonders not implemented'; }
/** Win check for the current player (finished wonder, or 10+ VP with the highest wonder level). */
export function wondersWin(_s: GameState, _p: number): boolean { return false; }

import { DevHand, GameState, Hand, Player } from './types';
import { publicVP, totalVP } from './game';

export interface ClientPlayer {
  id: number; name: string; color: string; knightsPlayed: number;
  handCount: number; devCount: number; vp: number;
  hand?: Hand; dev?: DevHand; newDev?: DevHand; // only present for the viewer (or everyone once game is over)
}
export type ClientState = Omit<GameState, 'players' | 'devDeck' | 'rng' | 'seed'> & {
  players: ClientPlayer[]; devDeckCount: number; me: number | null;
};
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

/** Per-viewer redaction: other players' hands/dev cards become counts. viewer=null => spectator. */
export function viewFor(s: GameState, viewer: number | null): ClientState {
  const { players, devDeck, rng: _r, seed: _s, ...rest } = s;
  const over = s.phase === 'over';
  const cp = (p: Player): ClientPlayer => {
    const base: ClientPlayer = {
      id: p.id, name: p.name, color: p.color, knightsPlayed: p.knightsPlayed,
      handCount: sum(p.hand), devCount: sum(p.dev) + sum(p.newDev),
      vp: over ? totalVP(s, p.id) : publicVP(s, p.id),
    };
    if (p.id === viewer || over) { base.hand = p.hand; base.dev = p.dev; base.newDev = p.newDev; }
    return base;
  };
  return structuredClone({ ...rest, players: players.map(cp), devDeckCount: devDeck.length, me: viewer }) as ClientState;
}

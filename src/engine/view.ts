import { CommHand, DevHand, GameState, Hand, Player } from './types';
import { publicVP, totalVP } from './game';
import { GameStats, VpParts, redactStats, vpBreakdown } from './stats';

export interface ClientPlayer {
  id: number; name: string; color: string; knightsPlayed: number;
  handCount: number; devCount: number; vp: number;
  hand?: Hand; dev?: DevHand; newDev?: DevHand; // only present for the viewer (or everyone once game is over)
  /** Cities & Knights only: total commodity cards in hand (always), the commodity hand itself for the viewer / after the game. */
  commCount?: number; comm?: CommHand;
  /** itemised VP; only once the game is over (includes hidden VP cards) */
  vpParts?: VpParts;
}
export type ClientState = Omit<GameState, 'players' | 'devDeck' | 'rng' | 'seed' | 'stats'> & {
  stats?: GameStats;
  players: ClientPlayer[]; devDeckCount: number; me: number | null; fogLeft: number;
};
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

/** Per-viewer redaction: other players' hands/dev cards become counts. viewer=null => spectator. */
export function viewFor(s: GameState, viewer: number | null): ClientState {
  const { players, devDeck, rng: _r, seed: _s, ...rest } = s;
  const over = s.phase === 'over';
  const cp = (p: Player): ClientPlayer => {
    const commCount = s.ck ? sum(p.comm) : 0;
    const base: ClientPlayer = {
      id: p.id, name: p.name, color: p.color, knightsPlayed: p.knightsPlayed,
      handCount: sum(p.hand) + commCount, devCount: sum(p.dev) + sum(p.newDev),
      vp: over ? totalVP(s, p.id) : publicVP(s, p.id),
    };
    if (over) base.vpParts = vpBreakdown(s, p.id);
    if (s.ck) base.commCount = commCount;
    if (p.id === viewer || over) { base.hand = p.hand; base.dev = p.dev; base.newDev = p.newDev; if (s.ck) base.comm = p.comm; }
    return base;
  };
  // Seafarers hidden info: undiscovered fog hexes/numbers and the card lying face-down on a Forgotten Tribe edge.
  const tokens: Record<number, any> = {};
  for (const [e, t] of Object.entries(s.sf.tokens)) tokens[Number(e)] = t.kind === 'dev' ? { kind: 'dev', card: 'knight' } : t;
  const sf = { ...rest.sf, fog: s.sf.fog ? { hexes: [], numbers: [] } : null, tokens };
  // C&K hidden info: progress decks and other players' progress cards (counts only); Guild Dues / Espionage peek for the player deciding
  let ck = rest.ck;
  if (ck) {
    const q = ck.queue[0];
    const peek = viewer !== null && q && (q.kind === 'guild' || q.kind === 'spy') && q.player === viewer
      ? { target: q.target, hand: s.players[q.target].hand, comm: s.players[q.target].comm, progress: q.kind === 'spy' ? ck.hands[q.target] : [] }
      : null;
    ck = { ...ck, decks: { science: [], trade: [], politics: [] }, handCounts: ck.hands.map(h => h.length), hands: ck.hands.map((h, i) => (i === viewer || over ? h : [])), peek };
  }
  // Trade privacy: an auto-decline (target lacks the asked cards) must look identical to a manual decline for everyone but its owner.
  let trade = rest.trade;
  if (trade) {
    const responses: typeof trade.responses = {};
    for (const [k, r] of Object.entries(trade.responses)) responses[Number(k)] = r.auto && Number(k) !== viewer ? { kind: 'reject' } : r;
    trade = { ...trade, responses };
  }
  const stats = s.stats ? redactStats(s.stats, viewer, over) : undefined;
  return structuredClone({ ...rest, trade, stats, ck, sf, players: players.map(cp), devDeckCount: devDeck.length, me: viewer, fogLeft: s.sf.fog?.hexes.length ?? 0 }) as ClientState;
}

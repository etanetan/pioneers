import type { Action, GameState } from './types';
import { RESOURCES, COMMODITIES } from './types';
import { longestRoadLength, publicVP, totalVP } from './game';
import { clothVP } from './sf/cloth';

/** Where a card came from / went. Everything is derived by diffing hands around one `apply()`, so it never touches game logic. */
export type GainSource = 'production' | 'trade' | 'bank' | 'steal' | 'dev' | 'gold' | 'other';
export type LossSource = 'robber' | 'discard' | 'monopoly' | 'other';
export const GAIN_SOURCES: GainSource[] = ['production', 'trade', 'bank', 'steal', 'dev', 'gold', 'other'];
export const LOSS_SOURCES: LossSource[] = ['robber', 'discard', 'monopoly', 'other'];
export type CardKind = 'brick' | 'lumber' | 'wool' | 'grain' | 'ore' | 'paper' | 'cloth' | 'coin';
export const CARD_KINDS: CardKind[] = [...RESOURCES, ...COMMODITIES];
type CardCount = Record<CardKind, number>;

export interface PlayerStats {
  /** cards gained, by card kind and by source */
  gained: CardCount; gainedBy: Record<GainSource, number>;
  /** cards lost to others/forced (robber steal, 7-discard, monopoly), by kind and by source */
  lost: CardCount; lostBy: Record<LossSource, number>;
  /** production cards the robber denied this player (settlement 1, city 2) */
  blocked: number;
  /** times a 7/robber move cost this player (stolen from) */
  robbed: number;
  turns: number; trades: number; devBought: number; longestRoad: number;
}
export interface GameStats {
  /** index = dice sum (0..12; 0,1 unused) */
  dice: number[];
  rolls: number;
  players: PlayerStats[];
  /** public VP of every player at the start of each full round: [turn, vp per player] */
  history: [number, number[]][];
}

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map(k => [k, 0])) as Record<K, number>;
export const newPlayerStats = (): PlayerStats => ({
  gained: zero(CARD_KINDS), gainedBy: zero(GAIN_SOURCES), lost: zero(CARD_KINDS), lostBy: zero(LOSS_SOURCES),
  blocked: 0, robbed: 0, turns: 0, trades: 0, devBought: 0, longestRoad: 0,
});
export const newStats = (n: number): GameStats => ({ dice: new Array(13).fill(0), rolls: 0, players: Array.from({ length: n }, newPlayerStats), history: [] });

const snap = (s: GameState) => s.players.map(p => ({ ...p.hand, ...p.comm }) as CardCount);
const SOURCE_BY_ACTION: Partial<Record<Action['type'], GainSource>> = {
  roll: 'production', placeSettlement: 'production', placeRoad: 'other', bankTrade: 'bank', playerTrade: 'trade', confirmTrade: 'trade',
  playYearOfPlenty: 'dev', playMonopoly: 'dev', chooseGold: 'gold', moveRobber: 'steal', movePirate: 'steal', chaseRobber: 'steal', chasePirate: 'steal',
  playProgress: 'dev', ckRespond: 'other',
};
const ROBBER_ACTIONS = new Set<Action['type']>(['moveRobber', 'movePirate', 'chaseRobber', 'chasePirate']);

/** Update `after.stats` (mutating the already-cloned state) for one successful action. */
export function recordStats(before: GameState, after: GameState, a: Action) {
  const n = after.players.length;
  const st = (after.stats ??= newStats(n));
  while (st.players.length < n) st.players.push(newPlayerStats());
  const b = snap(before), c = snap(after);
  const src = SOURCE_BY_ACTION[a.type] ?? 'other';
  const actor = before.current;
  for (let i = 0; i < n; i++) {
    const ps = st.players[i];
    for (const k of CARD_KINDS) {
      const d = c[i][k] - b[i][k];
      if (d > 0) { ps.gained[k] += d; ps.gainedBy[src] += d; }
      // only involuntary losses count: spending on builds/trades/bank is not "lost"
      else if (d < 0) {
        const kind: LossSource | null = a.type === 'discard' ? 'discard' : ROBBER_ACTIONS.has(a.type) && i !== actor ? 'robber'
          : a.type === 'playMonopoly' && i !== actor ? 'monopoly' : (a.type === 'roll' || a.type === 'playProgress' || a.type === 'ckRespond') && i !== actor ? 'other' : null;
        if (kind) { ps.lost[k] -= d; ps.lostBy[kind] -= d; if (kind === 'robber') ps.robbed++; }
      }
    }
  }
  if (a.type === 'roll' && before.phase === 'roll') {
    const d = after.dice; if (d) {
      const sum = d[0] + d[1];
      st.dice[sum]++; st.rolls++; st.players[actor].turns++;
      if (sum !== 7 && before.robber >= 0 && before.board.hexes[before.robber]?.number === sum) {
        for (const v of before.board.hexes[before.robber].vertices) { const bd = before.buildings[v]; if (bd) st.players[bd.owner].blocked += bd.kind === 'city' ? 2 : 1; }
      }
    }
  }
  if (a.type === 'buyDev') st.players[actor].devBought++;
  if ((a.type === 'confirmTrade' || a.type === 'playerTrade') && before.trade !== after.trade || a.type === 'playerTrade') {
    const other = a.type === 'confirmTrade' || a.type === 'playerTrade' ? a.with : -1;
    if (a.type === 'playerTrade' || (before.trade && !after.trade)) { st.players[actor].trades++; if (other >= 0 && other < n) st.players[other].trades++; }
  }
  // longest road reached: only the builder's own pieces can raise their length
  const pieces = (g: GameState, p: number) => g.roads.filter(r => r === p).length + g.sf.ships.filter(r => r === p).length;
  for (let i = 0; i < n; i++) if (pieces(after, i) > pieces(before, i)) st.players[i].longestRoad = Math.max(st.players[i].longestRoad, longestRoadLength(after, i));
  if (after.turn !== before.turn && (after.turn - 1) % n === 0 && after.phase !== 'over') st.history.push([after.turn, after.players.map(p => publicVP(after, p.id))]);
}

/** Itemised victory points. Only meaningful for everyone once the game is over (it includes hidden VP cards). */
export interface VpParts { settlements: number; cities: number; longestRoad: number; largestArmy: number; vpCards: number; bonus: number; cloth: number; defenders: number; merchant: number; metropolis: number; progressVp: number; other: number; total: number }
export function vpBreakdown(s: GameState, p: number): VpParts {
  let settlements = 0, cities = 0, metros = 0;
  for (const b of s.buildings) if (b && b.owner === p) { if (b.kind === 'settlement') settlements++; else { cities++; if (b.metropolis) metros++; } }
  const pl = s.players[p];
  const o: VpParts = {
    settlements, cities: cities * 2, longestRoad: s.longestRoad.holder === p ? 2 : 0, largestArmy: s.largestArmy.holder === p ? 2 : 0,
    vpCards: pl.dev.victoryPoint + pl.newDev.victoryPoint, bonus: s.sf.bonus[p] ?? 0, cloth: clothVP(s, p),
    defenders: s.ck?.defenderTokens[p] ?? 0, merchant: s.ck?.merchant?.owner === p ? 1 : 0, metropolis: metros * 2, progressVp: s.ck?.vpCards[p].length ?? 0, other: 0, total: totalVP(s, p),
  };
  const known = o.settlements + o.cities + o.longestRoad + o.largestArmy + o.vpCards + o.bonus + o.cloth + o.defenders + o.merchant + o.metropolis + o.progressVp;
  o.other = o.total - known;
  return o;
}

/** Client redaction: before the game ends a player only sees their own card flow (hands are hidden info). */
export function redactStats(st: GameStats, viewer: number | null, over: boolean): GameStats {
  if (over) return st;
  return { ...st, players: st.players.map((p, i) => i === viewer ? p : { ...p, gained: zero(CARD_KINDS), gainedBy: zero(GAIN_SOURCES), lost: zero(CARD_KINDS), lostBy: zero(LOSS_SOURCES) }) };
}

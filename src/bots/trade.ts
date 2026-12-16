/**
 * Bot trading brain: values player-trade offers against the bot's next build and picks a fair, useful offer to make.
 * Pure/no hidden info: only the bot's own hand, the public board (production) and the public log are read.
 */
import { Action, GameState, Hand, RESOURCES } from '../engine/types';
import { RES_W, TRADE_W, missing, production } from './common';
import type { Rnd } from './common';

/** How strongly a trade that shortens the next build by one card counts toward its value. */
const GOAL_WEIGHT = 1.2;
/** Minimum worth a smart bot needs to accept an offer or a counter-offer (card units; 1:1 equal swap = 0). */
export const ACCEPT_WORTH = 0.25;
/** Chance a smart bot with a clear trade to make actually makes it on a turn (keeps offers occasional, not spammy). */
export const PROPOSE_CHANCE = 0.8;

const shortfall = (cost: Partial<Hand>, hand: Partial<Hand>, w = RES_W): number => {
  let n = 0;
  for (const r of RESOURCES) n += Math.max(0, (cost[r] ?? 0) - (hand[r] ?? 0)) * w[r];
  return n;
};

/** Net value to p of receiving `recv` and giving `give` (positive = good deal), valued against p's next build cost. */
export function tradeWorth(s: GameState, p: number, recv: Partial<Hand>, give: Partial<Hand>, cost: Partial<Hand> | null, w = RES_W): number {
  const hand = s.players[p].hand;
  const after: Hand = { ...hand };
  for (const r of RESOURCES) after[r] += (recv[r] ?? 0) - (give[r] ?? 0);
  if (RESOURCES.some(r => after[r] < 0)) return -Infinity;
  let worth = 0;
  for (const r of RESOURCES) worth += ((recv[r] ?? 0) - (give[r] ?? 0)) * w[r];
  if (cost) worth += (shortfall(cost, hand, w) - shortfall(cost, after, w)) * GOAL_WEIGHT;
  return worth;
}

/** True if p already proposed a trade this turn. The log is the durable record: an offer after p's roll. */
export function proposedThisTurn(s: GameState, p: number): boolean {
  const name = s.players[p].name;
  const offer = `${name} offers a trade.`;
  for (let i = s.log.length - 1; i >= 0; i--) {
    const l = s.log[i];
    if (l === offer) return true;
    if (l.startsWith(`${name} rolls `)) return false;
  }
  return false;
}

/**
 * A legal, fair player-trade offer that gets p one card it is short of for `cost`, or null.
 * Rules: only in p's own main phase, no offer already open, at most one proposal per turn; gives only cards that are
 * surplus beyond the build's cost, asks only for a card p lacks, asks only players who produce that card, and never
 * overpays (1:1 first, 2:1 only when the deal is still clearly worth it to p).
 */
export function proposeTradeFor(s: GameState, p: number, cost: Partial<Hand> | null, rnd: Rnd): Action | null {
  if (s.phase !== 'main' || s.current !== p || s.trade || !cost) return null;
  if (proposedThisTurn(s, p)) return null;
  if (rnd() > PROPOSE_CHANCE) return null;
  const hand = s.players[p].hand;
  const miss = missing(hand, cost);
  if (miss < 1 || miss > 2) return null; // not close enough to a build: don't spam trades
  const need = RESOURCES.filter(r => (cost[r] ?? 0) > hand[r]);
  const surplus = RESOURCES.filter(r => hand[r] - (cost[r] ?? 0) >= 1);
  if (!need.length || !surplus.length) return null;
  const prod = s.players.map(o => production(s, o.id));
  let best: { action: Action; score: number } | null = null;
  for (const rN of need) {
    const to = s.players.filter(o => o.id !== p && prod[o.id][rN] > 0).map(o => o.id)
      .sort((x, y) => prod[y][rN] - prod[x][rN]);
    if (!to.length) continue; // nobody produces it: no point asking
    for (const rG of surplus) {
      const spare = hand[rG] - (cost[rG] ?? 0);
      for (const qty of [1, 2]) {
        if (qty > spare) continue;
        const give: Partial<Hand> = { [rG]: qty };
        const get: Partial<Hand> = { [rN]: 1 };
        const worth = tradeWorth(s, p, get, give, cost, TRADE_W);
        if (worth < ACCEPT_WORTH) continue; // not clearly worth it for me
        const score = worth - qty * 0.5; // prefer the cheapest fair deal (1:1 over 2:1)
        if (!best || score > best.score) best = { action: { type: 'proposeTrade', give, get, to }, score };
      }
    }
  }
  return best?.action ?? null;
}

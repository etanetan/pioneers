import { Action, GameState, Hand, RESOURCES, Resource } from '../engine/types';

export type Rnd = () => number;

export const pipOf = (n: number | null) => (n ? 6 - Math.abs(7 - n) : 0);
export const RES_W: Record<Resource, number> = { brick: 1.0, lumber: 1.0, wool: 0.8, grain: 1.05, ore: 1.0 };
/** Card values used when judging player trades (wool counts as a full card: it is part of every settlement/dev buy). */
export const TRADE_W: Record<Resource, number> = { brick: 1.0, lumber: 1.0, wool: 1.0, grain: 1.05, ore: 1.0 };
/** Spot-quality weights for the base-game smart bot (city engines ore/grain, wool feeds dev cards/settlements); tuned with scripts/benchpar.sh. */
export const SPOT_W: Record<Resource, number> = { brick: 1.0, lumber: 1.0, wool: 1.0, grain: 1.25, ore: 1.25 };
export const emptyRes = (): Record<Resource, number> => ({ brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 });
export const total = (h: Partial<Hand>) => Object.values(h).reduce((a, b) => a + (b ?? 0), 0);
export const sumP = (o: Record<Resource, number>) => RESOURCES.reduce((a, r) => a + o[r], 0);
export const missing = (hand: Hand, cost: Partial<Hand>) => RESOURCES.reduce((a, r) => a + Math.max(0, (cost[r] ?? 0) - hand[r]), 0);

export function vertexPips(s: GameState, v: number): Record<Resource, number> {
  const out = emptyRes();
  for (const h of s.board.vertices[v].hexes) {
    const hex = s.board.hexes[h];
    if ((RESOURCES as string[]).includes(hex.terrain)) out[hex.terrain as Resource] += pipOf(hex.number);
  }
  return out;
}
export function production(s: GameState, p: number): Record<Resource, number> {
  const out = emptyRes();
  s.buildings.forEach((b, v) => {
    if (!b || b.owner !== p) return;
    const vp = vertexPips(s, v); const m = b.kind === 'city' ? 2 : 1;
    for (const r of RESOURCES) out[r] += vp[r] * m;
  });
  return out;
}
export function portsAt(s: GameState, v: number) { return s.board.harbors.filter(h => { const e = s.board.edges[h.edge]; return e.a === v || e.b === v; }); }

export function pickBy<T extends Action>(list: T[], score: (a: T) => number): T {
  let best = list[0], bs = -Infinity;
  for (const a of list) { const sc = score(a); if (sc > bs) { bs = sc; best = a; } }
  return best;
}

import { Action, GameState, Hand, RESOURCES, Resource } from '../engine/types';
import { legalSettlement } from '../engine/game';
import { edgeLand } from '../engine/geo';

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

/** How far (in free land edges) a road may usefully aim at a settlement site. */
export const ROAD_AIM = 4;
/**
 * Edge distance from player p's network (own buildings + road/ship ends, plus `extraEdge` as if p had built a road there)
 * to every CURRENTLY LEGAL settlement site (empty, distance rule, land, scenario/knight restrictions), capped at `cap`.
 * Paths run over free land edges and never pass through an opponent's building. Distance 0 = buildable now.
 */
export function siteDistances(s: GameState, p: number, extraEdge?: number, cap = ROAD_AIM): Map<number, number> {
  const b = s.board; const dist = new Map<number, number>(); const q: number[] = [];
  const seed = (v: number) => { if (!dist.has(v)) { dist.set(v, 0); q.push(v); } };
  s.buildings.forEach((x, v) => { if (x && x.owner === p) seed(v); });
  for (const e of b.edges) if (s.roads[e.id] === p || s.sf?.ships[e.id] === p || e.id === extraEdge) { seed(e.a); seed(e.b); }
  for (let i = 0; i < q.length; i++) {
    const v = q[i], d = dist.get(v)!; if (d >= cap) continue;
    const bv = s.buildings[v]; if (bv && bv.owner !== p) continue;
    for (const e of b.vertices[v].edges) {
      if (e === extraEdge || s.roads[e] !== null || (s.sf && s.sf.ships[e] !== null) || !edgeLand(b, e)) continue;
      const ed = b.edges[e]; const w = ed.a === v ? ed.b : ed.a;
      if (!dist.has(w)) { dist.set(w, d + 1); q.push(w); }
    }
  }
  const out = new Map<number, number>();
  for (const [v, d] of dist) if (legalSettlement(s, p, v, false)) out.set(v, d);
  return out;
}
/**
 * "Advance" value of building road `e`: best (site value * 0.85^distance-after) over the currently-legal sites this road brings
 * strictly closer. 0 = the road leads toward no legal settlement site (dead end / blocked / occupied / distance-violating target).
 * `before` may be passed to avoid recomputing the pre-build distances.
 */
export function roadAdvance(s: GameState, p: number, e: number, value: (v: number) => number, before?: Map<number, number>): number {
  const db = before ?? siteDistances(s, p), da = siteDistances(s, p, e);
  let best = 0;
  for (const [v, d] of da) {
    const o = db.get(v);
    if (o !== undefined && d >= o) continue;
    const val = (value(v) + 0.1) * Math.pow(0.85, d); // +0.1: even a poor site counts as a target
    if (val > best) best = val;
  }
  return best;
}

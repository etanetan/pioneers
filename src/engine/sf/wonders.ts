/**
 * The Wonders of Catan (CN3083 p.18-19). See docs/rules/sf-wonders.md.
 * Actions: `claimWonder {wonder}` (free; needs the tile's requirement) and `buildWonderLevel` (pays WONDER_COST of your wonder, level+1).
 */
import { GameState, Hand, RESOURCES, WonderId } from '../types';
import { vertexLand, vertexRegion } from '../geo';
import { count, longestRoadLength, totalVP } from '../game';
import { shuffle } from '../rng';

export const WONDER_IDS: WonderId[] = ['bridge', 'wall', 'theater', 'castle', 'monument'];
export const WONDER_LEVELS = 4;
/** ASSUMPTION: the extracted rules text has no cost icons; each level of each wonder costs these 5 cards. */
export const WONDER_COST: Record<WonderId, Partial<Hand>> = {
  bridge: { brick: 2, lumber: 2, ore: 1 },
  wall: { brick: 2, ore: 2, grain: 1 },
  theater: { wool: 2, grain: 2, lumber: 1 },
  castle: { ore: 2, grain: 2, wool: 1 },
  monument: { brick: 1, lumber: 1, wool: 1, grain: 1, ore: 1 },
};

/** Called once from newGame: fills s.sf.wonders (tiles, markers on large-island vertices) and s.sf.noStartVertices. */
export function initWonders(s: GameState): void {
  const b = s.board;
  const land = b.vertices.filter(v => vertexLand(b, v.id) && vertexRegion(b, v.id) === 0 && v.hexes.length >= 2).map(v => v.id);
  const order = shuffle(s, land);
  const taken = new Set<number>();
  const take = (): number | null => {
    for (const v of order) {
      if (taken.has(v)) continue;
      // keep markers (and their neighbours) apart from each other
      taken.add(v); for (const n of b.vertices[v].neighbors) taken.add(n);
      return v;
    }
    return null;
  };
  const bridge: number[] = [], wall: number[] = [];
  for (let i = 0; i < 2; i++) { const v = take(); if (v !== null) bridge.push(v); }
  for (let i = 0; i < 2; i++) { const v = take(); if (v !== null) wall.push(v); }
  // one X marker on a land intersection next to each Great Bridge marker
  const x: number[] = [];
  for (const v of bridge) {
    const n = b.vertices[v].neighbors.find(w => vertexLand(b, w) && !bridge.includes(w) && !wall.includes(w) && !x.includes(w));
    if (n !== undefined) x.push(n);
  }
  s.sf.wonders = { tiles: WONDER_IDS.map(id => ({ id, owner: null, level: 0 })), bridgeMarkers: bridge, wallMarkers: wall, xMarkers: x };
  s.sf.noStartVertices = [...bridge, ...wall, ...x];
}

const hasBuildingAt = (s: GameState, p: number, vs: number[]) => vs.some(v => s.buildings[v]?.owner === p);

/** null if player p meets the requirement to claim wonder w, else the reason. */
export function wonderRequirement(s: GameState, p: number, w: WonderId): string | null {
  const wd = s.sf.wonders; if (!wd) return 'No wonders in this game';
  switch (w) {
    case 'bridge': return hasBuildingAt(s, p, wd.bridgeMarkers) ? null : 'Great Bridge needs a building at a Great Bridge marker';
    case 'wall': return hasBuildingAt(s, p, wd.wallMarkers) ? null : 'Great Wall needs a building at a Great Wall marker';
    case 'theater': return count(s, p, 'city') >= 2 ? null : 'Grand Theater needs 2 cities';
    case 'castle': return count(s, p, 'city') >= 1 && totalVP(s, p) >= 6 ? null : 'Grand Castle needs 1 city and 6+ VP';
    case 'monument': {
      const port = s.board.harbors.flatMap(h => [s.board.edges[h.edge].a, s.board.edges[h.edge].b]);
      const portCity = s.buildings.some((bl, v) => bl && bl.owner === p && bl.kind === 'city' && port.includes(v));
      if (!portCity) return 'Grand Monument needs a city at a port';
      return longestRoadLength(s, p) >= 5 ? null : 'Grand Monument needs a trade route of 5+ roads/ships';
    }
  }
  return 'Unknown wonder';
}
/** Wonder tile owned by p (a player may own at most one). */
export const wonderOf = (s: GameState, p: number) => s.sf.wonders?.tiles.find(t => t.owner === p) ?? null;
export const wonderLevel = (s: GameState, p: number) => wonderOf(s, p)?.level ?? 0;

export function claimWonder(s: GameState, p: number, w: WonderId): string | null {
  const wd = s.sf.wonders; if (!wd) return 'No wonders in this game';
  const tile = wd.tiles.find(t => t.id === w); if (!tile) return 'Unknown wonder';
  if (wonderOf(s, p)) return 'You already claimed a wonder';
  if (tile.owner !== null) return 'That wonder is already claimed';
  const why = wonderRequirement(s, p, w); if (why) return why;
  tile.owner = p;
  s.log.push(`${s.players[p].name} claims the ${w} wonder.`);
  return null;
}

export function buildWonderLevel(s: GameState, p: number): string | null {
  const t = wonderOf(s, p); if (!t) return 'Claim a wonder first';
  if (t.level >= WONDER_LEVELS) return 'Wonder is already complete';
  const cost = WONDER_COST[t.id], hand = s.players[p].hand;
  if (!RESOURCES.every(r => hand[r] >= (cost[r] ?? 0))) return 'Cannot afford wonder level';
  for (const r of RESOURCES) { const n = cost[r] ?? 0; hand[r] -= n; s.bank[r] += n; }
  t.level++;
  s.log.push(`${s.players[p].name} builds level ${t.level} of the ${t.id} wonder.`);
  return null;
}

/** Win check for player p: finished wonder, or 10+ VP (vpTarget) and a strictly higher wonder level than every other player. */
export function wondersWin(s: GameState, p: number): boolean {
  const mine = wonderLevel(s, p);
  if (mine >= WONDER_LEVELS) return true;
  if (mine < 1 || totalVP(s, p) < s.vpTarget) return false;
  return s.players.every(o => o.id === p || wonderLevel(s, o.id) < mine);
}

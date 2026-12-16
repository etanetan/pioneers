import { Board, Terrain } from './types';

export const isLandTerrain = (t: Terrain) => t !== 'sea' && t !== 'fog';
export const isLandHex = (b: Board, h: number) => isLandTerrain(b.hexes[h].terrain);

/** Edge touches at least one land hex (roads may be built here). */
export function edgeLand(b: Board, e: number): boolean { return b.edges[e].hexes.some(h => isLandHex(b, h)); }
/** Edge borders open water: a sea hex or the frame (ships may be built here). Fog is not water. */
export function edgeSea(b: Board, e: number): boolean {
  const ed = b.edges[e];
  return ed.hexes.length === 1 || ed.hexes.some(h => b.hexes[h].terrain === 'sea');
}
/** Coastal edge: land on one side, water on the other. */
export const edgeCoastal = (b: Board, e: number) => edgeLand(b, e) && edgeSea(b, e);
export function vertexLand(b: Board, v: number): boolean { return b.vertices[v].hexes.some(h => isLandHex(b, h)); }
/** A vertex on the water: touches a sea hex or the frame. */
export function vertexCoastal(b: Board, v: number): boolean {
  const vx = b.vertices[v];
  return vx.hexes.length < 3 || vx.hexes.some(h => b.hexes[h].terrain === 'sea');
}
/** Island (region) of a vertex: region of its adjacent land hexes (deserts are ignored when other land touches the vertex). */
export function vertexRegion(b: Board, v: number): number {
  let any = Infinity, nonDesert = Infinity, land = false;
  for (const id of b.vertices[v].hexes) {
    const h = b.hexes[id]; if (!isLandTerrain(h.terrain)) continue;
    land = true; if (h.region < any) any = h.region;
    if (h.terrain !== 'desert' && h.region < nonDesert) nonDesert = h.region;
  }
  return land ? (nonDesert !== Infinity ? nonDesert : any) : -1;
}
/** Hexes that share at least two corners with `h`. */
export function hexNeighbors(b: Board, h: number): number[] {
  const hv = b.hexes[h].vertices;
  return b.hexes.filter(o => o.id !== h && o.vertices.filter(v => hv.includes(v)).length >= 2).map(o => o.id);
}

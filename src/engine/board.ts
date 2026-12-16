import { Board, Edge, Harbor, Hex, Resource, Terrain, Vertex } from './types';
import { shuffle, randInt } from './rng';

export const BASE_COORDS: [number, number][] = [];
for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) if (Math.abs(q + r) <= 2) BASE_COORDS.push([q, r]);

const TERRAINS: Terrain[] = [
  ...Array(4).fill('lumber'), ...Array(4).fill('wool'), ...Array(4).fill('grain'),
  ...Array(3).fill('brick'), ...Array(3).fill('ore'), 'desert',
];
const NUMBERS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
/** Official lettered-token order A..R (CN3081 p.11 Variable Setup alternative: place tokens in spiral order). */
export const SPIRAL_NUMBERS = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
const HARBOR_TYPES: Harbor['type'][] = ['any', 'any', 'any', 'any', 'brick', 'lumber', 'wool', 'grain', 'ore'];

/** Static geometry (hex pixel layout, size 1, pointy-top) for an arbitrary set of axial hexes. */
export function geometry(coords: [number, number][]): { hexes: Hex[]; vertices: Vertex[]; edges: Edge[] } {
  const vmap = new Map<string, number>();
  const vertices: Vertex[] = [];
  const emap = new Map<string, number>();
  const edges: Edge[] = [];
  const hexes: Hex[] = coords.map(([q, r], id) => ({ id, q, r, terrain: 'desert', number: null, vertices: [], region: 0 }));
  for (const h of hexes) {
    const cx = Math.sqrt(3) * (h.q + h.r / 2), cy = 1.5 * h.r;
    for (let k = 0; k < 6; k++) {
      const ang = (Math.PI / 180) * (60 * k - 90);
      const x = cx + Math.cos(ang), y = cy + Math.sin(ang);
      const key = `${Math.round(x * 100)},${Math.round(y * 100)}`;
      let vid = vmap.get(key);
      if (vid === undefined) { vid = vertices.length; vmap.set(key, vid); vertices.push({ id: vid, x, y, hexes: [], neighbors: [], edges: [] }); }
      if (!vertices[vid].hexes.includes(h.id)) vertices[vid].hexes.push(h.id);
      h.vertices.push(vid);
    }
    for (let k = 0; k < 6; k++) {
      const a = h.vertices[k], b = h.vertices[(k + 1) % 6];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      let id = emap.get(key);
      if (id === undefined) {
        id = edges.length; emap.set(key, id); edges.push({ id, a, b, hexes: [] });
        vertices[a].neighbors.push(b); vertices[b].neighbors.push(a);
        vertices[a].edges.push(id); vertices[b].edges.push(id);
      }
      edges[id].hexes.push(h.id);
    }
  }
  return { hexes, vertices, edges };
}

export function sixEightAdjacent(hexes: Hex[]): boolean {
  const hot = hexes.filter(h => h.number === 6 || h.number === 8);
  for (const a of hot) for (const b of hot) {
    if (a.id < b.id && a.vertices.filter(v => b.vertices.includes(v)).length >= 1) return true;
  }
  return false;
}

const DIRS: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
/** Hex ids of the base board in spiral order: outer ring, inner ring, centre. `rot` picks the starting corner, `mirror` the direction. */
export function spiralOrder(hexes: Hex[], rot: number, mirror: boolean): number[] {
  const at = new Map(hexes.map(h => [`${h.q},${h.r}`, h.id]));
  const out: number[] = [];
  for (const k of [2, 1]) {
    const start = DIRS[(4 + rot) % 6];
    let q = start[0] * k, r = start[1] * k;
    const ring: number[] = [];
    for (let side = 0; side < 6; side++) {
      const d = DIRS[(side + rot) % 6];
      for (let i = 0; i < k; i++) { ring.push(at.get(`${q},${r}`)!); q += d[0]; r += d[1]; }
    }
    out.push(...(mirror ? [ring[0], ...ring.slice(1).reverse()] : ring));
  }
  out.push(at.get('0,0')!);
  return out;
}

export interface BoardOptions { spiral?: boolean }

export function generateBoard(rngHolder: { rng: number }, opts: BoardOptions = {}): Board {
  const { hexes, vertices, edges } = geometry(BASE_COORDS);
  const terrains = shuffle(rngHolder, TERRAINS);
  hexes.forEach((h, i) => { h.terrain = terrains[i]; h.region = 0; });
  const land = hexes.filter(h => h.terrain !== 'desert');
  let spiral: number[] | undefined;
  if (opts.spiral) {
    spiral = spiralOrder(hexes, randInt(rngHolder, 6), randInt(rngHolder, 2) === 1);
    let i = 0;
    for (const id of spiral) { const h = hexes[id]; if (h.terrain === 'desert') continue; h.number = SPIRAL_NUMBERS[i++]; }
  } else {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const nums = shuffle(rngHolder, NUMBERS);
      land.forEach((h, i) => (h.number = nums[i]));
      if (!sixEightAdjacent(hexes)) break;
    }
  }
  // coast edges = edges that belong to exactly one hex, ordered by angle around center
  const coast = edges.filter(e => e.hexes.length === 1).map(e => {
    const mx = (vertices[e.a].x + vertices[e.b].x) / 2, my = (vertices[e.a].y + vertices[e.b].y) / 2;
    return { id: e.id, ang: Math.atan2(my, mx) };
  }).sort((p, q) => p.ang - q.ang);
  const types = shuffle(rngHolder, HARBOR_TYPES);
  const gaps = [3, 3, 4];
  const harbors: Harbor[] = [];
  let pos = 0;
  for (let i = 0; i < 9; i++) { harbors.push({ type: types[i], edge: coast[pos % coast.length].id }); pos += gaps[i % 3]; }
  return { hexes, vertices, edges, harbors, ...(spiral ? { spiral } : {}) };
}

export function harborVertices(board: Board, h: Harbor): [number, number] {
  const e = board.edges[h.edge]; return [e.a, e.b];
}
export type { Resource };

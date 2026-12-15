import { Board, Edge, Harbor, Hex, Resource, Terrain, Vertex } from './types';
import { shuffle } from './rng';

const COORDS: [number, number][] = [];
for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) if (Math.abs(q + r) <= 2) COORDS.push([q, r]);

const TERRAINS: Terrain[] = [
  ...Array(4).fill('lumber'), ...Array(4).fill('wool'), ...Array(4).fill('grain'),
  ...Array(3).fill('brick'), ...Array(3).fill('ore'), 'desert',
];
const NUMBERS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
const HARBOR_TYPES: Harbor['type'][] = ['any', 'any', 'any', 'any', 'brick', 'lumber', 'wool', 'grain', 'ore'];

/** Static geometry (hex pixel layout, size 1, pointy-top). */
function geometry(): { hexes: Hex[]; vertices: Vertex[]; edges: Edge[] } {
  const vmap = new Map<string, number>();
  const vertices: Vertex[] = [];
  const emap = new Map<string, number>();
  const edges: Edge[] = [];
  const hexes: Hex[] = COORDS.map(([q, r], id) => ({ id, q, r, terrain: 'desert', number: null, vertices: [] }));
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
      if (!emap.has(key)) {
        const id = edges.length; emap.set(key, id); edges.push({ id, a, b });
        vertices[a].neighbors.push(b); vertices[b].neighbors.push(a);
        vertices[a].edges.push(id); vertices[b].edges.push(id);
      }
    }
  }
  return { hexes, vertices, edges };
}

function sixEightAdjacent(hexes: Hex[]): boolean {
  const hot = hexes.filter(h => h.number === 6 || h.number === 8);
  for (const a of hot) for (const b of hot) {
    if (a.id < b.id && a.vertices.filter(v => b.vertices.includes(v)).length >= 1) return true;
  }
  return false;
}

export function generateBoard(rngHolder: { rng: number }): Board {
  const { hexes, vertices, edges } = geometry();
  const terrains = shuffle(rngHolder, TERRAINS);
  hexes.forEach((h, i) => (h.terrain = terrains[i]));
  const land = hexes.filter(h => h.terrain !== 'desert');
  for (let attempt = 0; attempt < 1000; attempt++) {
    const nums = shuffle(rngHolder, NUMBERS);
    land.forEach((h, i) => (h.number = nums[i]));
    if (!sixEightAdjacent(hexes)) break;
  }
  // coast edges = edges that belong to exactly one hex, ordered by angle around center
  const count = new Map<number, number>();
  for (const h of hexes) for (let k = 0; k < 6; k++) {
    const a = h.vertices[k], b = h.vertices[(k + 1) % 6];
    const e = edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a))!;
    count.set(e.id, (count.get(e.id) ?? 0) + 1);
  }
  const coast = edges.filter(e => count.get(e.id) === 1).map(e => {
    const mx = (vertices[e.a].x + vertices[e.b].x) / 2, my = (vertices[e.a].y + vertices[e.b].y) / 2;
    return { id: e.id, ang: Math.atan2(my, mx) };
  }).sort((p, q) => p.ang - q.ang);
  const types = shuffle(rngHolder, HARBOR_TYPES);
  const gaps = [3, 3, 4];
  const harbors: Harbor[] = [];
  let pos = 0;
  for (let i = 0; i < 9; i++) { harbors.push({ type: types[i], edge: coast[pos % coast.length].id }); pos += gaps[i % 3]; }
  return { hexes, vertices, edges, harbors };
}

export function harborVertices(board: Board, h: Harbor): [number, number] {
  const e = board.edges[h.edge]; return [e.a, e.b];
}
export type { Resource };

/**
 * Seafarers scenario definitions + board builder.
 *
 * MAP NOTE: the official CN3083 booklet shows each fixed map only as artwork (not in the extracted text), so the layouts below are
 * ORIGINAL maps designed to fit each scenario's rules (islands, regions, villages, fog spaces ...) and approximate its component
 * counts. Terrain/number/port placement within the map follows the booklet's "Variable Setup" instructions (random, with the
 * stated number restrictions). 3- and 4-player games use the same map. See docs/rules/seafarers.md.
 *
 * Map legend (rows are "odd-r" offset: odd rows are shifted half a hex right):
 *   ~ sea   . (no cell)   0-9 numbered land in region k   a-i numberless land in region 1..9
 *   D desert (region 0)   ? fog (undiscovered)            W-Z village hex (Cloth for Catan) in region 2..5
 */
import { Board, Edge, GameState, Harbor, Hex, Resource, ScenarioId, Terrain, Vertex } from './types';
import { BASE_COORDS, geometry, sixEightAdjacent } from './board';
import { shuffle, nextRandom } from './rng';

export interface ScenarioDef {
  id: ScenarioId; name: string; blurb: string; vp: number; map: string[];
  /** terrain weights for random (non-fixed) land hexes */
  weights: Partial<Record<Resource | 'gold', number>>;
  /** 2:1 / 3:1 harbour counts (0,0 = none on the board) */
  ports: [number, number];
  rules: string[];
}

export const SCENARIOS: Record<Exclude<ScenarioId, 'base'>, ScenarioDef> = {
  newShores: {
    id: 'newShores', name: 'Heading for New Shores', vp: 14,
    blurb: 'Settle the main island, then sail out to the small islands for +2 VP each.',
    map: [
      '1 1 ~ ~ ~ 2',
      '~ ~ 0 0 ~ ~',
      '~ 0 0 0 0 ~',
      '~ 0 0 D 0 0',
      '~ 0 0 0 0 ~',
      '~ ~ 0 0 ~ 4',
      '3 3 ~ ~ ~ 4',
    ],
    weights: { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 5, gold: 2 }, ports: [5, 4],
    rules: ['Start on the main island.', 'First settlement on each small island: +2 VP.', 'Win at 14 VP.'],
  },
  fourIslands: {
    id: 'fourIslands', name: 'The Four Islands', vp: 13,
    blurb: 'Four islands; start on one or two of them, explore the rest for +2 VP each.',
    map: [
      '0 0 0 ~ 1 1 1',
      '0 0 ~ ~ 1 1 1',
      '~ ~ ~ ~ ~ ~ ~',
      '2 2 ~ ~ 3 3 3',
      '2 2 2 ~ 3 3 3',
    ],
    weights: { brick: 4, lumber: 5, wool: 5, grain: 5, ore: 4 }, ports: [5, 4],
    rules: ['Start on one island or two (your home islands).', 'First settlement on each unexplored island: +2 VP.', 'No 2/3/11/12 on forests and pastures.', 'Win at 13 VP.'],
  },
  fogIslands: {
    id: 'fogIslands', name: 'The Fog Islands', vp: 12,
    blurb: 'Explore the fog: hexes are revealed face-up as you build next to them.',
    map: [
      '~ 0 0 ~ ? ? ~',
      '~ 0 0 0 ? ? 1',
      '0 0 0 ? ? 1 1',
      '~ 0 0 ? ? 1 1',
      '~ ~ 0 ? ? 1 ~',
      '~ ~ ~ ? ? ~ ~',
    ],
    weights: { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 5, gold: 2 }, ports: [5, 4],
    rules: ['Start on either island.', 'Build next to a fog space to reveal it; revealed land pays you 1 resource.', 'Win at 12 VP.'],
  },
  desert: {
    id: 'desert', name: 'Through the Desert', vp: 14,
    blurb: 'A desert splits the big island. Explore the land strip and the islands to the east for +2 VP each.',
    map: [
      'a a D 0 0 0 ~',
      'a D 0 0 0 ~ ~',
      'D D 0 0 0 ~ 2',
      '~ ~ 0 0 ~ ~ 2',
      '~ ~ ~ ~ ~ 3 ~',
    ],
    weights: { brick: 3, lumber: 5, wool: 4, grain: 4, ore: 4, gold: 2 }, ports: [5, 3],
    rules: ['Start on the main island.', 'First settlement in each unexplored region (small islands, land strip beyond the desert): +2 VP.', 'No red numbers on gold.', 'Win at 14 VP.'],
  },
  tribe: {
    id: 'tribe', name: 'The Forgotten Tribe', vp: 13,
    blurb: 'Sail to the forgotten tribe\'s islands: grab VP tokens, development cards and ports lying on the sea lanes.',
    map: [
      'a a ~ ~ ~ b b',
      '~ ~ 0 0 ~ ~ b',
      '~ ~ 0 0 0 0 ~',
      '~ 0 0 D 0 0 ~',
      '~ 0 D 0 0 0 ~',
      '~ ~ 0 0 D ~ d',
      'c c ~ ~ ~ ~ d',
    ],
    weights: { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 5, gold: 2 }, ports: [0, 0],
    rules: ['Start on the large island.', 'Settle only on hexes with number discs.', 'Ships onto VP tokens (1 VP), development cards and ports take them.', 'Win at 13 VP.'],
  },
  cloth: {
    id: 'cloth', name: 'Cloth for Catan', vp: 14,
    blurb: 'Trade with the villages on the small islands for cloth; every 2 cloth is 1 VP.',
    map: [
      '0 0 ~ W W ~ 1 1',
      '0 0 ~ ~ ~ 1 1 1',
      '0 0 ~ X X ~ 1 1',
      '~ 0 ~ ~ ~ 1 1 ~',
      '0 0 ~ Y Y ~ 1 1',
      '~ 0 ~ ~ ~ ~ 1 ~',
      '~ ~ ~ ~ Z Z ~ ~',
    ],
    weights: { brick: 3, lumber: 4, wool: 4, grain: 5, ore: 4, gold: 2 }, ports: [5, 4],
    rules: ['3 starting settlements; resources only for the third.', 'Villages produce cloth for players who connect a route to them.', '2 cloth = 1 VP; no Longest Route.', 'Win at 14 VP, or when 5 villages are out of cloth.'],
  },
  pirates: {
    id: 'pirates', name: 'The Pirate Islands', vp: 10,
    blurb: 'Pirates raid the coast. Build warships and capture your pirate fortress to win.',
    map: [
      '1 1 ~ ~ ~ ~ ~ ~',
      '~ ~ ~ ~ 0 0 0 0',
      '2 2 ~ ~ 0 0 0 0',
      '~ ~ ~ ~ 0 0 0 0',
      '3 3 ~ ~ 0 0 0 0',
      '~ ~ ~ ~ 0 0 0 0',
      '4 4 ~ ~ 0 0 0 0',
    ],
    weights: { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 5, gold: 2 }, ports: [5, 3],
    rules: ['Each player starts with 3 settlements.', 'Pirate fleet moves each turn and attacks coastal buildings.', 'Build warships with Knight cards; capture your pirate fortress.', 'Win with 10 VP and your fortress captured.'],
  },
  wonders: {
    id: 'wonders', name: 'The Wonders of Catan', vp: 10,
    blurb: 'Race to build a Wonder of Catan, or lead the wonder race with 10 VP.',
    map: [
      '1 1 ~ ~ ~ ~ 2',
      '~ ~ ~ 0 0 ~ ~',
      '~ ~ 0 0 0 0 ~',
      '~ 0 0 D 0 0 ~',
      '~ 0 D 0 0 0 ~',
      '~ ~ 0 0 D ~ 4',
      '3 3 ~ ~ ~ ~ 4',
    ],
    weights: { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 5, gold: 2 }, ports: [5, 4],
    rules: ['Start on the large island (not on bridge/wall markers).', 'First settlement on each small island: +1 VP.', 'Claim a wonder, build 4 levels of 5 resources each.', 'Win by completing a wonder, or 10 VP with the highest wonder level.'],
  },
};

// ---------- map parsing ----------
export interface Cell { q: number; r: number; ch: string }
export function parseMap(rows: string[]): Cell[] {
  const out: Cell[] = [];
  rows.forEach((row, r) => row.trim().split(/\s+/).forEach((ch, c) => { if (ch !== '.') out.push({ q: c - (r - (r & 1)) / 2, r, ch }); }));
  return out;
}

const DISC_CYCLE = [6, 8, 5, 9, 4, 10, 3, 11, 6, 8, 5, 9, 4, 10, 3, 11, 2, 12];
const discs = (n: number): number[] => Array.from({ length: n }, (_, i) => DISC_CYCLE[i % DISC_CYCLE.length]);
const VILLAGE_NUMBERS = [3, 4, 5, 9, 10, 11, 6, 8];
const FOG_NUMBERS = [3, 4, 5, 6, 8, 9, 10, 10, 11, 12];

/** Distribute `n` land slots over weights (largest-remainder), returning a terrain list. */
function pool(n: number, w: Partial<Record<Resource | 'gold', number>>): Terrain[] {
  const keys = Object.keys(w) as (Resource | 'gold')[]; const tot = keys.reduce((a, k) => a + w[k]!, 0);
  const raw = keys.map(k => ({ k, v: (w[k]! / tot) * n })); const out = new Map(raw.map(x => [x.k, Math.floor(x.v)]));
  let left = n - [...out.values()].reduce((a, b) => a + b, 0);
  for (const x of [...raw].sort((a, b) => (b.v - Math.floor(b.v)) - (a.v - Math.floor(a.v)))) { if (left-- <= 0) break; out.set(x.k, out.get(x.k)! + 1); }
  return keys.flatMap(k => Array(out.get(k)!).fill(k));
}

export interface Built { board: Board; robber: number | null; pirate: number | null; fogHexes: { terrain: Terrain }[]; fogNumbers: number[] }

const isLandT = (t: Terrain) => t !== 'sea' && t !== 'fog';
const hexNeighbors = (h: Hex, hexes: Hex[]) => hexes.filter(o => o.id !== h.id && o.vertices.filter(v => h.vertices.includes(v)).length >= 2);

export function buildScenarioBoard(def: ScenarioDef, rng: { rng: number }): Built {
  const cells = parseMap(def.map);
  const { hexes, vertices, edges } = geometry(cells.map(c => [c.q, c.r] as [number, number]));
  const fixedDesert: Hex[] = [], free: Hex[] = [], numberless = new Set<number>(), villages: Hex[] = [], fog: Hex[] = [];
  cells.forEach((c, i) => {
    const h = hexes[i];
    if (c.ch === '~') { h.terrain = 'sea'; h.region = -1; }
    else if (c.ch === '?') { h.terrain = 'fog'; h.region = -1; fog.push(h); }
    else if (c.ch === 'D') { h.terrain = 'desert'; h.region = 0; fixedDesert.push(h); }
    else if (/[0-9]/.test(c.ch)) { h.region = Number(c.ch); free.push(h); }
    else if (/[a-i]/.test(c.ch)) { h.region = c.ch.charCodeAt(0) - 96; free.push(h); numberless.add(h.id); }
    else if (/[W-Z]/.test(c.ch)) { h.region = c.ch.charCodeAt(0) - 85; h.village = true; villages.push(h); free.push(h); }
  });
  // fog spaces become real hexes only when discovered; regions are assigned at discovery (nearest land region)
  // terrain
  const terr = shuffle(rng, pool(free.length, def.weights));
  free.forEach((h, i) => (h.terrain = terr[i]));
  // numbers
  const numbered = free.filter(h => !numberless.has(h.id) && !h.village);
  const vn = shuffle(rng, VILLAGE_NUMBERS); villages.forEach((h, i) => (h.number = vn[i % vn.length]));
  const base = discs(numbered.length);
  const lowBad = def.id === 'fourIslands';
  // restrictions of "Variable Setup": no 6/8 next to each other, no red number on gold, (Four Islands) no 2/3/11/12 on forest/pasture
  const violations = () => {
    const bad = new Set<number>();
    for (const h of [...numbered, ...villages]) {
      if (h.terrain === 'gold' && (h.number === 6 || h.number === 8)) bad.add(h.id);
      if (lowBad && (h.terrain === 'lumber' || h.terrain === 'wool') && [2, 3, 11, 12].includes(h.number!)) bad.add(h.id);
    }
    const red = hexes.filter(h => h.number === 6 || h.number === 8);
    for (const a of red) for (const b of red) if (a.id < b.id && a.vertices.some(v => b.vertices.includes(v))) { bad.add(a.id); bad.add(b.id); }
    return bad;
  };
  for (let attempt = 0; attempt < 1500; attempt++) {
    const nums = shuffle(rng, base);
    numbered.forEach((h, i) => (h.number = nums[i]));
    if (!violations().size) break;
  }
  // rejection sampling can fail when restrictions combine (Four Islands, Cloth villages): repair by swapping discs inside the offending pool
  for (let iter = 0; iter < 20000; iter++) {
    const bad = [...violations()]; if (!bad.length) break;
    const pick = hexes[bad[Math.floor(nextRandom(rng) * bad.length)]];
    const pool = pick.village ? villages : numbered; const other = pool[Math.floor(nextRandom(rng) * pool.length)];
    if (other === pick) continue;
    const before = bad.length; [pick.number, other.number] = [other.number, pick.number];
    if (violations().size > before) [pick.number, other.number] = [other.number, pick.number];
  }
  // fog stacks (facedown pool from the booklet's Fog Islands component list)
  let fogHexes: { terrain: Terrain }[] = [], fogNumbers: number[] = [];
  if (fog.length) {
    const t: Terrain[] = ['sea', 'sea', 'gold', 'gold', 'brick', 'brick', 'lumber', 'wool', 'grain', 'grain', 'ore', 'ore'];
    while (t.length < fog.length) t.push(t[t.length % 12]);
    fogHexes = shuffle(rng, t.slice(0, fog.length)).map(terrain => ({ terrain }));
    fogNumbers = shuffle(rng, FOG_NUMBERS.slice(0, Math.max(1, fogHexes.filter(h => isLandT(h.terrain)).length)).concat(FOG_NUMBERS).slice(0, fogHexes.filter(h => isLandT(h.terrain)).length));
  }
  // harbours
  const harbors = placeHarbors(hexes, vertices, edges, def.ports, rng);
  // robber / pirate
  const desert = hexes.find(h => h.terrain === 'desert');
  const twelve = hexes.find(h => h.number === 12 && isLandT(h.terrain));
  let robber: number | null = (desert ?? twelve ?? hexes.find(h => isLandT(h.terrain)))!.id;
  const seaHexes = hexes.filter(h => h.terrain === 'sea');
  const cx = hexes.reduce((a, h) => a + h.q + h.r / 2, 0) / hexes.length, cy = hexes.reduce((a, h) => a + h.r, 0) / hexes.length;
  const pirate = seaHexes.length ? seaHexes.slice().sort((a, b) => (Math.hypot(a.q + a.r / 2 - cx, a.r - cy) - Math.hypot(b.q + b.r / 2 - cx, b.r - cy)))[0].id : null;
  if (def.id === 'pirates') robber = null;
  return { board: { hexes, vertices, edges, harbors }, robber, pirate: def.id === 'wonders' ? null : pirate, fogHexes, fogNumbers };
}

/** Place harbours on coastal edges (land | sea), spread over the coastline, never two harbours sharing a corner. */
export function placeHarbors(hexes: Hex[], vertices: Vertex[], edges: Edge[], [n2, n3]: [number, number], rng: { rng: number }): Harbor[] {
  const n = n2 + n3; if (!n) return [];
  const cand = edges.filter(e => {
    const hs = e.hexes.map(i => hexes[i]);
    const land = hs.some(h => isLandT(h.terrain)); const water = e.hexes.length === 1 || hs.some(h => h.terrain === 'sea');
    return land && water;
  });
  const cx = hexes.reduce((a, h) => a + h.q + h.r / 2, 0) / hexes.length, cy = hexes.reduce((a, h) => a + h.r, 0) / hexes.length;
  const ang = (e: Edge) => { const x = (vertices[e.a].x + vertices[e.b].x) / 2 - cx * Math.sqrt(3), y = (vertices[e.a].y + vertices[e.b].y) / 2 - cy * 1.5; return Math.atan2(y, x); };
  cand.sort((p, q) => ang(p) - ang(q));
  const types = shuffle(rng, [...(['brick', 'lumber', 'wool', 'grain', 'ore'] as Resource[]).slice(0, n2), ...Array(n3).fill('any')] as Harbor['type'][]);
  const used = new Set<number>(); const out: Harbor[] = [];
  const stride = Math.max(1, Math.floor(cand.length / n)); const start = Math.floor((rng.rng >>> 3) % stride);
  for (let i = 0; i < cand.length * 2 && out.length < n; i++) {
    const e = cand[(start + i * stride) % cand.length];
    if (used.has(e.a) || used.has(e.b) || out.some(h => h.edge === e.id)) continue;
    // stay at least one edge away from other harbours
    const near = [e.a, e.b].some(v => vertices[v].neighbors.some(w => used.has(w)));
    if (near && i < cand.length) continue;
    used.add(e.a); used.add(e.b); out.push({ type: types[out.length], edge: e.id });
  }
  return out;
}

export { BASE_COORDS };
export type { GameState };

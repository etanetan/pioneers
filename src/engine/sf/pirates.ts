/**
 * The Pirate Islands (CN3083 p.16-17). Decisions / ambiguities: docs/rules/sf-pirates.md.
 *
 * State lives in `s.sf.pirates` (see types.ts). Pieces:
 *  - fortress  : vertex on a western island, NOT a building until captured (no production, no VP, blocks building)
 *  - beachhead : vertex on the same island; the owner may settle there once their ship line touches it
 *  - the "line": all of a player's non-"wing" ships. A "wing" ship has both ends on the main island's coast and is
 *    always allowed ("other routes around the main island"). The line must be ONE unbranched path that starts on
 *    the main island's coast, runs a shortest path to the beachhead and then a shortest path to the fortress.
 */
import { GameState, Resource, RESOURCES } from '../types';
import { randInt, shuffle } from '../rng';
import { edgeSea, isLandTerrain, vertexCoastal, vertexRegion } from '../geo';

/** The fleet's circuit as (row, col) cells of the scenario map (see scenarios.ts): sea hexes between the main island and the pirate islands. */
const TRACK: [number, number][] = [
  [0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3], [6, 2], [5, 2], [4, 2], [3, 2], [2, 2], [1, 2], [0, 2],
];
const handTotal = (h: Record<Resource, number>) => RESOURCES.reduce((a, r) => a + h[r], 0);

// ---------- geometry helpers ----------
/** Both ends touch main-island land: a coastal ("wing") ship, never restricted. */
function isWing(s: GameState, e: number): boolean {
  const ed = s.board.edges[e];
  return vertexRegion(s.board, ed.a) === 0 && vertexRegion(s.board, ed.b) === 0;
}
function passable(s: GameState, p: number, e: number): boolean {
  return edgeSea(s.board, e) && s.roads[e] === null && (s.sf.ships[e] === null || s.sf.ships[e] === p);
}
/** BFS distances over sea edges not blocked by roads / foreign ships / foreign buildings. */
function bfs(s: GameState, p: number, src: number, skip?: Set<number>): number[] {
  const b = s.board; const d: number[] = Array(b.vertices.length).fill(Infinity); d[src] = 0; const q = [src];
  for (let i = 0; i < q.length; i++) {
    const u = q[i];
    for (const e of b.vertices[u].edges) {
      if (!passable(s, p, e)) continue;
      const ed = b.edges[e]; const w = ed.a === u ? ed.b : ed.a;
      if (d[w] !== Infinity || skip?.has(w)) continue;
      const bw = s.buildings[w]; if (bw && bw.owner !== p) continue;
      d[w] = d[u] + 1; q.push(w);
    }
  }
  return d;
}
interface Dists { bh: number; f: number; dBh: number[]; dF: number[] }
/** dF: distance to the fortress. dBh: distance to the beachhead avoiding every vertex of the beachhead->fortress leg, so the whole line is a simple path. */
function dists(s: GameState, p: number): Dists | null {
  const P = s.sf.pirates; if (!P) return null;
  const fort = P.fortresses.find(x => x.player === p), bh = P.beachheads.find(x => x.player === p);
  if (!fort || !bh) return null;
  const dF = bfs(s, p, fort.vertex), dB0 = bfs(s, p, bh.vertex);
  const leg = new Set<number>(); dF.forEach((x, v) => { if (v !== bh.vertex && x + dB0[v] === dF[bh.vertex]) leg.add(v); }); leg.add(fort.vertex);
  return { bh: bh.vertex, f: fort.vertex, dBh: bfs(s, p, bh.vertex, leg), dF };
}
/** Remaining length of the shortest legal line from `v`; phase 1 = beachhead not yet reached, 2 = on the way to the fortress. */
const pot = (D: Dists, v: number, phase: 1 | 2) => (phase === 1 ? D.dBh[v] + D.dF[D.bh] : D.dF[v]);

/** Ordered line (non-wing ships of p) from the main-island end to the tip. null = malformed (branch / gap / cycle). */
export function piratesLine(s: GameState, p: number): { edges: number[]; verts: number[] } | null {
  const b = s.board; const L: number[] = [];
  s.sf.ships.forEach((o, e) => { if (o === p && !isWing(s, e)) L.push(e); });
  if (!L.length) return { edges: [], verts: [] };
  const at = new Map<number, number[]>();
  for (const e of L) for (const v of [b.edges[e].a, b.edges[e].b]) at.set(v, [...(at.get(v) ?? []), e]);
  if ([...at.values()].some(x => x.length > 2)) return null;
  const ends = [...at.entries()].filter(([, x]) => x.length === 1).map(([v]) => v);
  if (ends.length !== 2) return null;
  const mainEnds = ends.filter(v => vertexRegion(b, v) === 0);
  if (mainEnds.length !== 1) return null;
  const verts = [mainEnds[0]]; const edges: number[] = []; const used = new Set<number>();
  for (;;) {
    const v = verts[verts.length - 1]; const nxt = (at.get(v) ?? []).find(e => !used.has(e));
    if (nxt === undefined) break;
    used.add(nxt); edges.push(nxt); const ed = b.edges[nxt]; verts.push(ed.a === v ? ed.b : ed.a);
  }
  return edges.length === L.length ? { edges, verts } : null;
}
export const piratesWarshipCount = (s: GameState, p: number) => (s.sf.pirates?.warships ?? []).filter(e => s.sf.ships[e] === p).length;

// ---------- init ----------
/** Called once from newGame: fill s.sf.pirates, prebuild 1 settlement + 1 ship per player, adjust the dev deck. */
export function initPirates(s: GameState): void {
  const b = s.board; const n = s.players.length;
  s.devDeck = n === 3 ? s.devDeck.filter(c => c !== 'victoryPoint') : s.devDeck.map(c => (c === 'victoryPoint' ? 'knight' : c));
  const cx = (h: { q: number; r: number }) => Math.sqrt(3) * (h.q + h.r / 2);
  const track = TRACK.map(([r, c]) => b.hexes.find(h => h.r === r && h.q === c - (r - (r & 1)) / 2 && h.terrain === 'sea')?.id).filter((x): x is number => x !== undefined);
  // one fortress + beachhead per pirate island: east-most hex, its top corner = fortress, SE corner = beachhead (2 edges apart along the coast)
  const islands: { bh: number; f: number }[] = [];
  for (let k = 1; k <= 4; k++) {
    const hs = b.hexes.filter(h => h.region === k && isLandTerrain(h.terrain)); if (!hs.length) continue;
    const east = hs.reduce((a, h) => (cx(h) > cx(a) ? h : a));
    islands.push({ bh: east.vertices[2], f: east.vertices[0] });
  }
  const order = shuffle(s, islands.map((_, i) => i));
  const P: NonNullable<GameState['sf']['pirates']> = { track, pos: 0, fortresses: [], beachheads: [], warships: [], lastDice: null, lastAttack: null };
  for (let p = 0; p < n && p < islands.length; p++) {
    const isl = islands[order[p]];
    P.fortresses.push({ vertex: isl.f, player: p, lairs: 3, captured: false });
    P.beachheads.push({ vertex: isl.bh, player: p });
  }
  s.sf.pirates = P;
  // pre-placed settlement + ship per player on the main island's west coast, spread north..south, in random player order
  const mainV = b.vertices.filter(v => vertexRegion(b, v.id) === 0 && vertexCoastal(b, v.id));
  const minX = Math.min(...mainV.map(v => v.x));
  const cand = mainV.filter(v => v.x <= minX + 1.0).sort((a, c) => a.y - c.y);
  const y0 = cand[0].y, y1 = cand[cand.length - 1].y;
  const who = shuffle(s, s.players.map(p => p.id));
  const chosen: number[] = [];
  who.forEach((p, i) => {
    const target = y0 + ((i + 0.5) / n) * (y1 - y0); const D = dists(s, p)!;
    const pick = cand.filter(v => !chosen.includes(v.id) && !v.neighbors.some(x => chosen.includes(x)))
      .sort((a, c) => Math.abs(a.y - target) - Math.abs(c.y - target))
      .map(v => ({ v, e: v.edges.find(e => { const ed = b.edges[e]; const w = ed.a === v.id ? ed.b : ed.a; return edgeSea(b, e) && !isWing(s, e) && pot(D, w, 1) === pot(D, v.id, 1) - 1; }) }))
      .find(x => x.e !== undefined);
    if (!pick) throw new Error('pirates: no start slot');
    chosen.push(pick.v.id);
    s.buildings[pick.v.id] = { owner: p, kind: 'settlement' };
    s.sf.ships[pick.e!] = p;
    if (!s.sf.regions[p].includes(0)) s.sf.regions[p].push(0);
  });
}

// ---------- fleet ----------
/** Right after the dice are rolled, BEFORE production / resolving a 7: move the fleet and resolve attacks. */
export function piratesAfterRoll(s: GameState, d1: number, d2: number): void {
  const P = s.sf.pirates; if (!P || !P.track.length) return;
  const move = Math.min(d1, d2); // doubles: both dice equal, so "either die" is the same number
  P.pos = (P.pos + move) % P.track.length; P.lastDice = [d1, d2];
  const hex = s.board.hexes[P.track[P.pos]];
  s.log.push(`The pirate fleet sails ${move} and stops at a hex of strength ${move}.`);
  const n = s.players.length;
  for (let i = 0; i < n; i++) {
    const p = (s.current + i) % n;
    const mine = hex.vertices.map(v => s.buildings[v]).filter(x => x && x.owner === p);
    if (!mine.length) continue;
    const w = piratesWarshipCount(s, p); const pl = s.players[p];
    if (w < move) {
      let lose = 1 + s.buildings.filter(x => x && x.owner === p && x.kind === 'city').length; let lost = 0;
      while (lose-- > 0 && handTotal(pl.hand) > 0) {
        const pool: Resource[] = []; for (const r of RESOURCES) for (let k = 0; k < pl.hand[r]; k++) pool.push(r);
        const r = pool[randInt(s, pool.length)]; pl.hand[r]--; s.bank[r]++; lost++;
      }
      s.log.push(`Pirates (${move}) raid ${pl.name} (${w} warships): ${lost} card(s) lost.`);
    } else if (w > move) {
      s.log.push(`${pl.name} (${w} warships) beats the pirates (${move}) and may take 1 card.`);
      if (RESOURCES.some(r => s.bank[r] > 0)) s.sf.gold[p] = (s.sf.gold[p] ?? 0) + 1;
    } else s.log.push(`${pl.name} holds off the pirates (${move}).`);
  }
}

// ---------- ships ----------
/** Everything piratesShipAllowed derives from the position for one player: the ship line and (lazily) the BFS distance tables. */
interface ShipCtx { line: ReturnType<typeof piratesLine>; D?: Dists }
/** Snapshot of every input the context depends on; the cache is valid only while all of it is unchanged (the state is mutated in place by the reducer and by tests). */
interface CtxEntry { vertices: unknown; edges: unknown; ships: (number | null)[]; roads: (number | null)[]; own: number[]; terr: string[]; reg: number[]; fort: number; bh: number; ctx: ShipCtx }
const ctxCache = new WeakMap<object, Map<number, CtxEntry>>();
function snapshotMatches(en: CtxEntry, s: GameState, fort: number, bh: number): boolean {
  const b = s.board; if (en.vertices !== b.vertices || en.edges !== b.edges || en.fort !== fort || en.bh !== bh) return false;
  const ships = s.sf.ships, roads = s.roads, bld = s.buildings, hexes = b.hexes;
  if (en.ships.length !== ships.length || en.roads.length !== roads.length || en.own.length !== bld.length || en.terr.length !== hexes.length) return false;
  for (let i = 0; i < ships.length; i++) if (en.ships[i] !== ships[i]) return false;
  for (let i = 0; i < roads.length; i++) if (en.roads[i] !== roads[i]) return false;
  for (let i = 0; i < bld.length; i++) if (en.own[i] !== (bld[i] ? bld[i]!.owner : -1)) return false;
  for (let i = 0; i < hexes.length; i++) if (en.terr[i] !== hexes[i].terrain || en.reg[i] !== hexes[i].region) return false;
  return true;
}
function shipCtx(s: GameState, p: number, fort: number, bh: number, cached: boolean): ShipCtx {
  if (!cached) return { line: piratesLine(s, p) };
  let m = ctxCache.get(s.sf); if (!m) ctxCache.set(s.sf, m = new Map());
  const en = m.get(p);
  if (en && snapshotMatches(en, s, fort, bh)) return en.ctx;
  const ctx: ShipCtx = { line: piratesLine(s, p) };
  m.set(p, { vertices: s.board.vertices, edges: s.board.edges, ships: s.sf.ships.slice(), roads: s.roads.slice(), own: s.buildings.map(x => (x ? x.owner : -1)), terr: s.board.hexes.map(h => h.terrain), reg: s.board.hexes.map(h => h.region), fort, bh, ctx });
  return ctx;
}
/** Extra legality for a new/moved ship: wings are free; otherwise a single unbranched shortest-path line main coast -> beachhead -> fortress. */
export function piratesShipAllowed(s: GameState, p: number, e: number): boolean { return shipAllowed(s, p, e, true); }
/** Same rule computed from scratch every call (reference / differential-test oracle for the cached path). */
export function piratesShipAllowedUncached(s: GameState, p: number, e: number): boolean { return shipAllowed(s, p, e, false); }
function shipAllowed(s: GameState, p: number, e: number, cached: boolean): boolean {
  const P = s.sf.pirates; if (!P || isWing(s, e)) return true;
  const fort = P.fortresses.find(f => f.player === p); if (!fort) return true;
  if (fort.captured) return false;
  const b = s.board; const ed = b.edges[e];
  const bhV = P.beachheads.find(x => x.player === p)?.vertex ?? -1;
  const ctx = shipCtx(s, p, fort.vertex, bhV, cached);
  const line = ctx.line; if (!line) return false;
  let u: number, w: number, phase: 1 | 2 = 1;
  if (!line.edges.length) {
    const startOk = (v: number) => vertexRegion(b, v) === 0 && (s.buildings[v]?.owner === p
      || b.vertices[v].edges.some(x => s.sf.ships[x] === p));
    if (startOk(ed.a) && vertexRegion(b, ed.b) !== 0) { u = ed.a; w = ed.b; }
    else if (startOk(ed.b) && vertexRegion(b, ed.a) !== 0) { u = ed.b; w = ed.a; }
    else return false;
  } else {
    u = line.verts[line.verts.length - 1];
    if (ed.a !== u && ed.b !== u) return false; // would branch or leave a gap
    w = ed.a === u ? ed.b : ed.a;
    if (line.verts.includes(w)) return false;
    if (line.verts.includes(bhV)) phase = 2;
  }
  const D = ctx.D ?? (ctx.D = dists(s, p)!);
  const phase2: 1 | 2 = phase === 2 || w === D.bh ? 2 : 1;
  const before = pot(D, u, phase), after = pot(D, w, phase2);
  return Number.isFinite(before) && after === before - 1;
}
/** Knight (or VP-as-Knight in a 4-player game): the normal ship closest to the route's start becomes a warship; the card leaves the game. */
export function piratesPlayKnight(s: GameState, p: number): string | null {
  const P = s.sf.pirates; if (!P) return 'No pirates in this game';
  const line = piratesLine(s, p);
  const e = line?.edges.find(x => !P.warships.includes(x));
  if (e === undefined) return 'You have no normal ship in your route to convert';
  P.warships.push(e);
  return null;
}

// ---------- fortress ----------
/** End of Action phase (called from endTurn before the turn passes): attack the fortress if the route reaches it. */
export function piratesEndOfAction(s: GameState, p: number): void {
  const P = s.sf.pirates; const fort = P?.fortresses.find(f => f.player === p);
  if (!P || !fort || fort.captured) return;
  const line = piratesLine(s, p);
  if (!line || !line.edges.length || line.verts[line.verts.length - 1] !== fort.vertex) return;
  const die = randInt(s, 6) + 1; const w = piratesWarshipCount(s, p); const pl = s.players[p];
  let result: 'win' | 'lose2' | 'lose1';
  const remove = (k: number) => {
    for (let i = 0; i < k && line.edges.length; i++) {
      const e = line.edges.pop()!; s.sf.ships[e] = null; P.warships = P.warships.filter(x => x !== e);
    }
  };
  if (w > die) {
    result = 'win'; fort.lairs--;
    s.log.push(`${pl.name} attacks the fortress (${w} warships vs ${die}) and removes a lair.`);
    if (fort.lairs <= 0) {
      fort.captured = true; s.buildings[fort.vertex] = { owner: p, kind: 'settlement' };
      s.log.push(`${pl.name} captures the pirate fortress!`);
      if (P.fortresses.every(f => f.captured)) { P.track = []; P.pos = 0; s.log.push('All fortresses are recaptured: the pirate fleet is removed.'); }
    }
  } else if (w < die) { result = 'lose2'; remove(2); s.log.push(`${pl.name} loses the fortress battle (${w} vs ${die}): 2 ships lost.`); }
  else { result = 'lose1'; remove(1); s.log.push(`${pl.name} ties the fortress battle (${w} vs ${die}): 1 ship lost.`); }
  P.lastAttack = { player: p, die, warships: w, result };
}
/** Extra win condition: fortress captured. */
export function piratesWinOk(s: GameState, p: number): boolean {
  return !!s.sf.pirates?.fortresses.find(f => f.player === p)?.captured;
}
/** Vertices player p may NOT settle: fortress + its neighbours (until captured), and any pirate-island vertex except p's own beachhead. */
export function piratesBlockedVertex(s: GameState, p: number, v: number): boolean {
  const P = s.sf.pirates; if (!P) return false;
  for (const f of P.fortresses) {
    if (f.captured) continue;
    if (f.vertex === v || s.board.vertices[f.vertex].neighbors.includes(v)) return true;
  }
  if (vertexRegion(s.board, v) >= 1) return !P.beachheads.some(x => x.player === p && x.vertex === v);
  return false;
}

// ---------- 7 ----------
/** On a 7 (after discards): the roller steals 1 random card from `victim` (any other player with cards; if nobody has cards, just advance). */
export function piratesRobber(s: GameState, victim: number | undefined): string | null {
  const vs = s.players.filter(x => x.id !== s.current && handTotal(x.hand) > 0).map(x => x.id);
  if (vs.length) {
    const v = victim === undefined && vs.length === 1 ? vs[0] : victim;
    if (v === undefined || !vs.includes(v)) return 'Choose a valid victim';
    const pool: Resource[] = []; for (const r of RESOURCES) for (let k = 0; k < s.players[v].hand[r]; k++) pool.push(r);
    const r = pool[randInt(s, pool.length)];
    s.players[v].hand[r]--; s.players[s.current].hand[r]++;
    s.log.push(`${s.players[s.current].name} steals a card from ${s.players[v].name}.`);
  } else if (victim !== undefined) return 'No such victim';
  s.phase = s.afterRobber;
  return null;
}

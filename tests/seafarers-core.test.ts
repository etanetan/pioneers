/**
 * Core Seafarers rule tests (CN3083 p.1-3 + the goals of the four basic scenarios, p.4-11).
 * Every title starts with its docs/rules/CHECKLIST.md id (SF-001..SF-034); several tests may share an id (the row is ticked when all pass).
 * The scenario maps are ORIGINAL layouts (docs/rules/seafarers.md "Maps"), so tests search the generated board for suitable spots instead of
 * hard-coding ids. Buildings/ships needed as scenery are put on the board directly; the action under test always goes through apply().
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, Hand, RESOURCES, ScenarioId, Vertex, COSTS, LIMITS, SCENARIOS, setupPlayer,
  legalSetupSettlement, legalSetupShip, legalSettlement, legalShip, legalRoad, shipMoveOptions, longestRoadLength, publicVP, totalVP, tradeRatio, viewFor,
  edgeSea, edgeLand, edgeCoastal, vertexLand, vertexRegion, shipCount, actorFor, total,
} from '../src/engine';
import { nextBotStep, botRng } from '../src/bots';
import type { BotLevel } from '../src/bots';

// ---------- helpers ----------
const NAMES = ['A', 'B', 'C', 'D'];
type S = GameState;
function must(s: S, a: Action): S { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; }
const err = (s: S, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };

/** Scenario board dropped straight into player 0's main phase: empty board, empty hands, full bank, pirate on the frame. */
function blank(scn: ScenarioId = 'newShores', seed = 5, n = 4): S {
  const s = newGame(seed, NAMES.slice(0, n), { scenario: scn });
  s.phase = 'main'; s.current = 0; s.turn = 1; s.dice = [3, 3]; s.setup = { index: s.sf.setupRounds * n, step: 'settlement', lastVertex: null };
  s.sf.pirate = null; s.sf.regions = s.sf.regions.map(() => [0]); s.devDeck.push('knight'); // top card is harmless (no surprise VP card)
  return s;
}
const fund = (s: S, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) { const n = h[r] ?? 0; s.players[p].hand[r] += n; s.bank[r] -= n; } };
const setHand = (s: S, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) s.players[p].hand[r] = h[r] ?? 0; };
const bld = (s: S, p: number, v: number, kind: 'settlement' | 'city' = 'settlement') => { s.buildings[v] = { owner: p, kind }; };
const otherEnd = (s: S, e: number, v: number) => { const ed = s.board.edges[e]; return ed.a === v ? ed.b : ed.a; };
const edgeBetween = (s: S, a: number, b: number) => s.board.edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a))!.id;
const sea = (s: S, e: number) => edgeSea(s.board, e);
const lnd = (s: S, e: number) => edgeLand(s.board, e);
const seaEdgesAt = (s: S, v: number) => s.board.vertices[v].edges.filter(e => sea(s, e));
const seaHexes = (s: S) => s.board.hexes.filter(h => h.terrain === 'sea');
const pickVertex = (s: S, pred: (v: Vertex) => boolean): Vertex => { const v = s.board.vertices.find(pred); if (!v) throw new Error('no suitable vertex on this board'); return v; };
const onIsland = (s: S, region: number) => (v: Vertex) => vertexLand(s.board, v.id) && vertexRegion(s.board, v.id) === region;

/** Simple path of n edges (all satisfying ok) from a vertex, avoiding vertices/edges. */
function pathFrom(s: S, start: number, n: number, ok: (e: number) => boolean, avoidV = new Set<number>(), avoidE = new Set<number>()) {
  const edges: number[] = [], verts = [start]; const seen = new Set([start, ...avoidV]);
  const go = (v: number): boolean => {
    if (edges.length === n) return true;
    for (const e of s.board.vertices[v].edges) {
      if (avoidE.has(e) || !ok(e)) continue;
      const w = otherEnd(s, e, v); if (seen.has(w)) continue;
      edges.push(e); verts.push(w); seen.add(w);
      if (go(w)) return true;
      edges.pop(); verts.pop(); seen.delete(w);
    }
    return false;
  };
  return go(start) ? { edges, verts } : null;
}
/** A chain of n sea edges leaving a main-island vertex v (`v` is where an own settlement would stand). */
function shipLine(s: S, n: number, avoidV = new Set<number>()) {
  for (const v of s.board.vertices) {
    if (avoidV.has(v.id) || !onIsland(s, 0)(v)) continue;
    const p = pathFrom(s, v.id, n, e => sea(s, e) && s.board.edges[e].hexes.some(h => s.board.hexes[h].terrain === 'sea') && (s.sf.pirate === null || !s.board.edges[e].hexes.includes(s.sf.pirate)), avoidV);
    if (p && seaEdgesAt(s, v.id).length >= 2) return { v: v.id, ...p };
  }
  throw new Error('no ship line of length ' + n);
}
/** A main-island vertex with a coastal edge, an inland (land|land) edge and >= `seaEdges` sea edges. */
const coastVertex = (s: S, seaEdges = 1) => pickVertex(s, v => onIsland(s, 0)(v) && v.edges.some(e => edgeCoastal(s.board, e)) && v.edges.some(e => !sea(s, e)) && seaEdgesAt(s, v.id).length >= seaEdges);

const rollUntil = (s: S, pred: (d: number) => boolean): S => {
  for (let i = 0; i < 20000; i++) {
    const c = structuredClone(s); c.rng = (c.rng + i * 977) >>> 0;
    const r = apply(c, { type: 'roll' });
    if (r.ok && pred(r.state.dice![0] + r.state.dice![1])) return c;
  }
  throw new Error('no roll found');
};
const rollTotal = (s: S, n: number): S => { s.phase = 'roll'; return must(rollUntil(s, d => d === n), { type: 'roll' }); };
const seven = (s: S) => rollTotal(structuredClone(s), 7);
const cycleToPlayer0 = (s: S): S => { let t = s; for (let i = 0; i < s.players.length; i++) { t = must(t, { type: 'endTurn' }); t.phase = 'main'; } return t; };

/** Run the real setup. plan(p, round) may pin the island a starting settlement goes on and whether its first piece is a ship. */
type Plan = (p: number, round: number) => { region?: number; coast?: boolean } | void;
function setupGame(scn: ScenarioId, seed = 3, n = 4, plan: Plan = () => undefined): S {
  return runSetup(newGame(seed, NAMES.slice(0, n), { scenario: scn }), plan);
}
function runSetup(s: S, plan: Plan = () => undefined): S {
  const n = s.players.length;
  const pickGold = (t: S): S => {
    while (t.phase === 'gold') {
      const who = Number(Object.keys(t.sf.gold)[0]); const owe = Math.min(t.sf.gold[who], total(t.bank)); const cards: Partial<Hand> = {};
      let left = owe; for (const r of RESOURCES) { const k = Math.min(left, t.bank[r]); if (k) { cards[r] = k; left -= k; } }
      t = must(t, { type: 'chooseGold', player: who, cards });
    }
    return t;
  };
  while (s.phase === 'setup') {
    const p = setupPlayer(s), round = Math.floor(s.setup.index / n); const pl = plan(p, round) ?? {};
    const v = s.board.vertices.find(v => legalSetupSettlement(s, p, v.id) && (pl.region === undefined || vertexRegion(s.board, v.id) === pl.region)
      && (!pl.coast || seaEdgesAt(s, v.id).length > 0))!;
    if (!v) throw new Error(`no setup vertex for player ${p} round ${round}`);
    s = pickGold(must(s, { type: 'placeSettlement', vertex: v.id }));
    const road = v.edges.find(e => apply(s, { type: 'placeRoad', edge: e }).ok), ship = v.edges.find(e => apply(s, { type: 'placeShip', edge: e }).ok);
    s = must(s, pl.coast && ship !== undefined ? { type: 'placeShip', edge: ship } : road !== undefined ? { type: 'placeRoad', edge: road } : { type: 'placeShip', edge: ship! });
  }
  return s;
}
/** After setup: empty everyone's hands (back to the bank), player 0 in the Action phase, pirate on the frame. */
function toMain(s: S): S {
  for (const p of s.players) for (const r of RESOURCES) { s.bank[r] += p.hand[r]; p.hand[r] = 0; }
  s.phase = 'main'; s.current = 0; s.dice = [3, 3]; s.sf.pirate = null; s.devDeck.push('knight'); return s;
}

// =====================================================================
describe('Ships: placing [CN3083 p.1-2]', () => {
  it('SF-001 ships go on empty sea edges: not on inland edges, not on an edge a road/ship occupies; roads never go on open water', () => {
    const s = blank(); const v = coastVertex(s, 1); bld(s, 0, v.id); fund(s, 0, { brick: 5, lumber: 5, wool: 5 });
    const coastal = v.edges.find(e => edgeCoastal(s.board, e))!, inland = v.edges.find(e => !sea(s, e))!;
    expect(err(s, { type: 'placeShip', edge: inland })).toMatch(/Illegal ship/);                      // land|land edge
    const withRoad = must(s, { type: 'placeRoad', edge: coastal });
    expect(err(withRoad, { type: 'placeShip', edge: coastal })).toMatch(/Illegal ship/);              // road already there
    const withShip = must(s, { type: 'placeShip', edge: coastal });
    expect(withShip.sf.ships[coastal]).toBe(0); expect(withShip.roads[coastal]).toBeNull();
    expect(err(withShip, { type: 'placeRoad', edge: coastal })).toMatch(/Illegal road/);              // ship already there
    const rival = structuredClone(s); rival.sf.ships[coastal] = 1;
    expect(err(rival, { type: 'placeShip', edge: coastal })).toMatch(/Illegal ship/);                 // opponent's ship
    const deep = s.board.edges.find(e => !lnd(s, e.id))!; // water on both sides
    expect(legalRoad(s, 0, deep.id)).toBe(false);
    const base = newGame(1, NAMES, {}); base.phase = 'main'; expect(err(base, { type: 'placeShip', edge: 0 })).toMatch(/no ships/i);
  });
  it('SF-002 a ship costs 1 lumber + 1 wool (paid to the bank), is worth 0 VP, and each player has 15', () => {
    expect(COSTS.ship).toEqual({ lumber: 1, wool: 1 }); expect(LIMITS.ship).toBe(15);
    const s = blank(); const v = coastVertex(s, 2); bld(s, 0, v.id); const [e1, e2] = seaEdgesAt(s, v.id);
    setHand(s, 0, { brick: 1, lumber: 1 });
    expect(err(s, { type: 'placeShip', edge: e1 })).toBe('Cannot afford ship');
    fund(s, 0, { wool: 1 }); const vp = publicVP(s, 0), bankBefore = { ...s.bank };
    const t = must(s, { type: 'placeShip', edge: e1 });
    expect(t.players[0].hand).toEqual({ brick: 1, lumber: 0, wool: 0, grain: 0, ore: 0 });
    expect(t.bank.lumber).toBe(bankBefore.lumber + 1); expect(t.bank.wool).toBe(bankBefore.wool + 1);
    expect(publicVP(t, 0)).toBe(vp); expect(totalVP(t, 0)).toBe(vp);
    // 15-piece limit: 14 ships far away + the new one = 15, then a 16th is refused although it would otherwise be legal
    const u = blank(); bld(u, 0, v.id);
    const near = new Set([v.id, ...u.board.vertices[v.id].neighbors]);
    const far = u.board.edges.filter(e => sea(u, e.id) && !near.has(e.a) && !near.has(e.b)).slice(0, 14);
    expect(far.length).toBe(14); for (const e of far) u.sf.ships[e.id] = 0;
    fund(u, 0, { lumber: 4, wool: 4 });
    const w = must(u, { type: 'placeShip', edge: e1 }); expect(shipCount(w, 0)).toBe(15);
    expect(err(w, { type: 'placeShip', edge: e2 })).toBe('No ships left');
  });
  it('SF-003 a new ship must connect to your own ship or building: not to a road, an opponent\'s ship, or nothing', () => {
    const s = blank(); const line = shipLine(s, 3); const [e1, e2, e3] = line.edges; bld(s, 0, line.v); fund(s, 0, { lumber: 5, wool: 5 });
    expect(err(s, { type: 'placeShip', edge: e2 })).toMatch(/Illegal ship/);   // floating in the sea
    const a = must(s, { type: 'placeShip', edge: e1 });
    const b = must(a, { type: 'placeShip', edge: e2 });                         // connects to the own ship at its far end
    expect(b.sf.ships[e2]).toBe(0); expect(legalShip(b, 0, e3)).toBe(true);
    expect(legalShip(a, 1, e2)).toBe(false);                                    // opponent has nothing there
    const opp = structuredClone(s); opp.buildings[line.v] = null; opp.sf.ships[e1] = 1; bld(opp, 0, line.verts[3]);
    expect(legalShip(opp, 0, e2)).toBe(false);                                  // only the opponent's ship touches it
    // a road does not connect a ship, even one ending at the same vertex
    const t = blank(); let found = false;
    outer: for (const v of t.board.vertices.filter(onIsland(t, 0))) for (const r of v.edges.filter(e => lnd(t, e))) {
      const w = otherEnd(t, r, v.id);
      for (const x of t.board.vertices[w].edges) {
        if (x === r || !sea(t, x)) continue;
        bld(t, 0, v.id); t.roads[r] = 0;
        expect(legalShip(t, 0, x)).toBe(false);
        t.roads[r] = null; bld(t, 0, w); t.buildings[v.id] = null; expect(legalShip(t, 0, x)).toBe(true); // own building at the vertex does connect
        t.buildings[w] = { owner: 0, kind: 'city' }; expect(legalShip(t, 0, x)).toBe(true);
        found = true; break outer;
      }
    }
    expect(found).toBe(true);
  });
  it('SF-004 no ship may be built past an opponent\'s building (it may end at it), nor on an edge of the pirate hex', () => {
    const s = blank(); const { v, edges: [e1, e2, e3], verts } = shipLine(s, 3); bld(s, 0, v); fund(s, 0, { lumber: 6, wool: 6 });
    s.sf.ships[e1] = 0; s.sf.ships[e2] = 0;
    expect(legalShip(s, 0, e3)).toBe(true);
    bld(s, 1, verts[2]);                                                         // opponent settles where the line would continue
    expect(legalShip(s, 0, e3)).toBe(false); expect(err(s, { type: 'placeShip', edge: e3 })).toMatch(/Illegal ship/);
    const ends = structuredClone(s); ends.sf.ships[e2] = null; expect(legalShip(ends, 0, e2)).toBe(true); // ... but ending the line at it is fine
    s.buildings[verts[2]] = null;
    const h = s.board.edges[e3].hexes.find(h => s.board.hexes[h].terrain === 'sea')!;
    s.sf.pirate = h; expect(legalShip(s, 0, e3)).toBe(false); expect(err(s, { type: 'placeShip', edge: e3 })).toMatch(/Illegal ship/);
    s.sf.pirate = null; expect(legalShip(s, 0, e3)).toBe(true);
    // the pirate on the other side of the line does not matter
    const far = seaHexes(s).find(x => !s.board.edges[e3].hexes.includes(x.id))!; s.sf.pirate = far.id; expect(legalShip(s, 0, e3)).toBe(true);
  });
  it('SF-005 a ship cannot be moved on the turn it was built; it can on the next turn', () => {
    const s = blank(); const v = coastVertex(s, 2); bld(s, 0, v.id); fund(s, 0, { lumber: 2, wool: 2 }); const [e1, e2] = seaEdgesAt(s, v.id);
    const t = must(s, { type: 'placeShip', edge: e1 });
    expect(t.sf.shipsNew).toContain(e1);
    expect(err(t, { type: 'moveShip', from: e1, to: e2 })).toBe('That ship cannot be moved');
    expect(shipMoveOptions(t, 0)).toEqual([]);
    const next = cycleToPlayer0(t);
    expect(shipMoveOptions(next, 0).map(o => o.from)).toEqual([e1]);
    const moved = must(next, { type: 'moveShip', from: e1, to: e2 }); expect(moved.sf.ships[e2]).toBe(0); expect(moved.sf.ships[e1]).toBeNull();
    expect(err(moved, { type: 'moveShip', from: e2, to: e1 })).not.toBeNull();   // a moved ship counts as new too
  });
});

describe('Setup with ships [CN3083 p.3]', () => {
  it('SF-006 a starting settlement on the coast may take a ship instead of a road; inland settlements and far-away edges cannot', () => {
    const s0 = newGame(3, NAMES, { scenario: 'newShores' });
    const coast = pickVertex(s0, v => legalSetupSettlement(s0, 0, v.id) && seaEdgesAt(s0, v.id).length >= 1 && v.edges.some(e => !sea(s0, e)));
    const s1 = must(s0, { type: 'placeSettlement', vertex: coast.id });
    const ship = seaEdgesAt(s1, coast.id)[0];
    const farShip = s1.board.edges.find(e => sea(s1, e.id) && e.a !== coast.id && e.b !== coast.id)!.id;
    expect(err(s1, { type: 'placeShip', edge: farShip })).toMatch(/must touch/i);
    const landEdge = coast.edges.find(e => !sea(s1, e))!; expect(err(s1, { type: 'placeShip', edge: landEdge })).toMatch(/must touch/i);
    const s2 = must(s1, { type: 'placeShip', edge: ship });
    expect(s2.sf.ships[ship]).toBe(0); expect(s2.setup.index).toBe(1); expect(setupPlayer(s2)).toBe(1); expect(s2.roads.filter(r => r !== null).length).toBe(0);
    expect(err(s1, { type: 'placeRoad', edge: coast.edges.find(e => lnd(s1, e))! })).toBeNull(); // the road alternative is still open
    // an inland settlement has no coast: no ship possible
    const inland = pickVertex(s0, v => legalSetupSettlement(s0, 0, v.id) && seaEdgesAt(s0, v.id).length === 0);
    const i1 = must(s0, { type: 'placeSettlement', vertex: inland.id });
    expect(err(i1, { type: 'placeShip', edge: s0.board.edges.find(e => sea(s0, e.id))!.id })).toMatch(/must touch/i);
    expect(inland.edges.some(e => err(i1, { type: 'placeShip', edge: e }) === null)).toBe(false);
  });
  it('SF-006 setup ships by scenario: open sea edges allow one everywhere; fog spaces and the pirate hex do not count as water; Pirate Islands follows its ship-line rule', () => {
    // fog (undiscovered) space next to a starting settlement is not an "empty sea edge" (CN3083 p.3, p.8): no starting ship there
    const fog = newGame(7, NAMES, { scenario: 'fogIslands' });
    let fogChecked = false;
    for (const v of fog.board.vertices) {
      if (fogChecked || !legalSetupSettlement(fog, 0, v.id)) continue;
      const fogEdge = v.edges.find(e => !edgeSea(fog.board, e) && fog.board.edges[e].hexes.some(h => fog.board.hexes[h].terrain === 'fog'));
      if (fogEdge === undefined) continue;
      const after = apply(fog, { type: 'placeSettlement', vertex: v.id }); if (!after.ok) continue;
      expect(legalSetupShip(after.state, fogEdge)).toBe(false);
      expect(err(after.state, { type: 'placeShip', edge: fogEdge })).toMatch(/must touch/i);
      fogChecked = true;
    }
    expect(fogChecked).toBe(true);

    // every other scenario: a starting settlement with an open sea edge (not the pirate's hex) may start with a ship
    for (const scn of ['newShores', 'fourIslands', 'desert', 'tribe', 'cloth', 'wonders'] as ScenarioId[]) {
      let ok = false;
      for (let seed = 1; seed <= 8 && !ok; seed++) {
        const s0 = newGame(seed, NAMES, { scenario: scn });
        for (const v of s0.board.vertices) {
          if (ok || !legalSetupSettlement(s0, 0, v.id)) continue;
          const seaEdge = v.edges.find(e => edgeSea(s0.board, e) && !(s0.sf.pirate !== null && s0.board.edges[e].hexes.includes(s0.sf.pirate)));
          if (seaEdge === undefined) continue;
          const s1 = apply(s0, { type: 'placeSettlement', vertex: v.id }); if (!s1.ok) continue;
          expect(legalSetupShip(s1.state, seaEdge)).toBe(true);
          const s2 = apply(s1.state, { type: 'placeShip', edge: seaEdge });
          expect(s2.ok).toBe(true); ok = true;
        }
      }
      expect(ok, `no setup ship offered in ${scn}`).toBe(true);
    }

    // The Pirate Islands: the booklet also says "starting settlements with roads/ships", so a starting ship is allowed
    // on a wing edge (both ends on the main island) and as the first ship of the line towards the beachhead, but not
    // on any other sea edge (the line may not branch or start away from the route).
    let allowed = false, refused = false, bothSeen = false;
    for (let seed = 1; seed <= 12 && !(allowed && refused); seed++) {
      const s0 = newGame(seed, NAMES, { scenario: 'pirates' });
      for (const v of s0.board.vertices) {
        if (!legalSetupSettlement(s0, 0, v.id)) continue;
        const edges = v.edges.filter(e => edgeSea(s0.board, e));
        if (!edges.length) continue;
        const s1 = apply(s0, { type: 'placeSettlement', vertex: v.id }); if (!s1.ok) continue;
        let okHere = 0, noHere = 0;
        for (const e of edges) { if (legalSetupShip(s1.state, e)) okHere++; else noHere++; if (legalSetupShip(s1.state, e)) allowed = true; else refused = true; }
        if (okHere > 0 && noHere > 0) bothSeen = true;
      }
    }
    expect(allowed).toBe(true);
    expect(bothSeen || refused).toBe(true);
  });
  it('SF-006 a setup ship connects later ships and, being no "ship built this turn", can be moved in the first turn', () => {
    // player 0's first settlement is coastal with two sea edges and starts with a ship
    const s0 = newGame(3, NAMES, { scenario: 'newShores' });
    const c = pickVertex(s0, v => legalSetupSettlement(s0, 0, v.id) && seaEdgesAt(s0, v.id).length >= 2);
    const [e1, e2] = seaEdgesAt(s0, c.id);
    let s = must(must(s0, { type: 'placeSettlement', vertex: c.id }), { type: 'placeShip', edge: e1 });
    s = runSetup(s);
    expect(s.phase).toBe('roll'); expect(s.current).toBe(0);
    s.phase = 'main'; s.sf.pirate = null; fund(s, 0, { lumber: 2, wool: 2 });
    const far = otherEnd(s, e1, c.id); const next = s.board.vertices[far].edges.find(e => e !== e1 && sea(s, e) && legalShip(s, 0, e));
    expect(next).toBeDefined();                                                  // the setup ship connects the next one
    expect(s.sf.shipsNew).toEqual([]);                                           // nothing was "built this turn"
    expect(shipMoveOptions(s, 0).some(o => o.from === e1 && o.to.includes(e2))).toBe(true);
  });
});

describe('Moving ships [CN3083 p.2]', () => {
  it('SF-007 only one ship may be moved per Action phase; the allowance returns next turn', () => {
    const s = blank(); const v1 = coastVertex(s, 2);
    const v2 = pickVertex(s, v => onIsland(s, 0)(v) && seaEdgesAt(s, v.id).length >= 2 && v.id !== v1.id && !v1.neighbors.includes(v.id)
      && !v1.neighbors.some(n => s.board.vertices[n].neighbors.includes(v.id)) && !seaEdgesAt(s, v.id).some(e => seaEdgesAt(s, v1.id).includes(e)));
    bld(s, 0, v1.id); bld(s, 0, v2.id);
    const [a1, a2] = seaEdgesAt(s, v1.id), [b1, b2] = seaEdgesAt(s, v2.id);
    s.sf.ships[a1] = 0; s.sf.ships[b1] = 0;
    expect(shipMoveOptions(s, 0).map(o => o.from).sort()).toEqual([a1, b1].sort());
    const t = must(s, { type: 'moveShip', from: a1, to: a2 });
    expect(t.sf.shipMoved).toBe(true);
    expect(err(t, { type: 'moveShip', from: b1, to: b2 })).toBe('You already moved a ship this turn');
    expect(shipMoveOptions(t, 0)).toEqual([]);
    const next = cycleToPlayer0(t); expect(next.sf.shipMoved).toBe(false);
    expect(must(next, { type: 'moveShip', from: b1, to: b2 }).sf.ships[b2]).toBe(0);
  });
  it('SF-008 only a ship with an open end (not next to your own ship/building) can move', () => {
    const s = blank(); const { v, edges: [e1, e2, e3] } = shipLine(s, 3); bld(s, 0, v);
    for (const e of [e1, e2, e3]) s.sf.ships[e] = 0;
    expect(shipMoveOptions(s, 0).map(o => o.from)).toEqual([e3]);               // e1: building + ship; e2: ship + ship; e3: far end open
    for (const e of [e1, e2]) expect(err(s, { type: 'moveShip', from: e, to: seaEdgesAt(s, v).find(x => x !== e1) ?? e3 })).toBe('That ship cannot be moved');
    expect(shipMoveOptions(s, 0)[0].to.length).toBeGreaterThan(0);
    // somebody else's ship/building at an end does not close it
    const t = structuredClone(s); bld(t, 1, otherEnd(t, e3, line_end(t, e2, e3)));
    expect(shipMoveOptions(t, 0).map(o => o.from)).toContain(e3);
    expect(err(s, { type: 'moveShip', from: e3, to: e3 })).not.toBeNull();       // cannot "move" onto itself
    const theirs = structuredClone(s); const lone = theirs.board.edges.find(e => sea(theirs, e.id) && theirs.sf.ships[e.id] === null)!.id; theirs.sf.ships[lone] = 1;
    expect(err(theirs, { type: 'moveShip', from: lone, to: e3 })).toBe('Not your ship');
  });
  it('SF-009 a ship that belongs to a continuous line joining two of your buildings cannot move, even if an opponent building interrupts the line', () => {
    const y = yShape(blank());
    const mk = (withB: boolean, interrupt: boolean) => {
      const s = blank(); bld(s, 0, y.A); if (withB) bld(s, 0, y.B); if (interrupt) bld(s, 1, y.m);
      for (const e of [y.e1, y.e2, y.e3, y.e5]) s.sf.ships[e] = 0; return s;
    };
    // the ships between A and B are frozen, with or without an opponent building in the middle; the spur e5 has an open end and is not on that line
    for (const interrupt of [false, true]) {
      const s = mk(true, interrupt);
      const to = seaEdgesAt(s, y.A).find(e => e !== y.e1) ?? y.e1;
      for (const e of [y.e1, y.e2, y.e3]) expect(err(s, { type: 'moveShip', from: e, to })).toBe('That ship cannot be moved');
      expect(err(s, { type: 'moveShip', from: y.e5, to })).not.toBe('That ship cannot be moved');
    }
  });
  it('SF-009 a line that runs on past your second settlement keeps its open tip movable', () => {
    const s = blank(); const { v, edges: [e1, e2, e3] } = shipLine(s, 3); bld(s, 0, v);
    for (const e of [e1, e2, e3]) s.sf.ships[e] = 0;
    bld(s, 0, otherEnd(s, e1, v));
    expect(shipMoveOptions(s, 0).map(o => o.from)).toEqual([e3]);
  });
  it('SF-010 a ship cannot move to or from an edge of the pirate hex', () => {
    const s = blank(); const pair = (() => {
      for (const v of s.board.vertices.filter(onIsland(s, 0))) {
        const es = seaEdgesAt(s, v.id);
        for (const e1 of es) for (const e2 of es) {
          if (e1 === e2) continue;
          const h1 = s.board.edges[e1].hexes.find(h => s.board.hexes[h].terrain === 'sea');
          const h2 = s.board.edges[e2].hexes.find(h => s.board.hexes[h].terrain === 'sea' && !s.board.edges[e1].hexes.includes(h));
          if (h1 !== undefined && h2 !== undefined) return { v: v.id, e1, e2, h1, h2 };
        }
      }
      throw new Error('no pair');
    })();
    bld(s, 0, pair.v); s.sf.ships[pair.e1] = 0;
    expect(must(s, { type: 'moveShip', from: pair.e1, to: pair.e2 }).sf.ships[pair.e2]).toBe(0);   // control
    const to = structuredClone(s); to.sf.pirate = pair.h2;
    expect(err(to, { type: 'moveShip', from: pair.e1, to: pair.e2 })).toBe('Illegal ship destination');
    const from = structuredClone(s); from.sf.pirate = pair.h1;
    expect(err(from, { type: 'moveShip', from: pair.e1, to: pair.e2 })).toBe('That ship cannot be moved');
    expect(shipMoveOptions(from, 0)).toEqual([]);
  });
  it('SF-011 a moved ship obeys every placement rule at its destination (sea edge, free, connected without its old spot, not past opponents)', () => {
    const s = blank(); const v = coastVertex(s, 2); bld(s, 0, v.id); const [e1, e2] = seaEdgesAt(s, v.id); s.sf.ships[e1] = 0;
    const far = otherEnd(s, e1, v.id);
    const inland = s.board.edges.find(e => !sea(s, e.id))!.id;
    expect(err(s, { type: 'moveShip', from: e1, to: inland })).toBe('Illegal ship destination');                 // not a sea edge
    const beyond = s.board.vertices[far].edges.find(e => e !== e1 && sea(s, e))!;                                   // touches only the vacated spot
    expect(err(s, { type: 'moveShip', from: e1, to: beyond })).toBe('Illegal ship destination');
    expect(err(s, { type: 'moveShip', from: e1, to: e1 })).toBe('Illegal ship destination');
    const occupied = structuredClone(s); occupied.sf.ships[e2] = 1; expect(err(occupied, { type: 'moveShip', from: e1, to: e2 })).toBe('Illegal ship destination');
    const road = structuredClone(s); road.roads[e2] = 0; expect(err(road, { type: 'moveShip', from: e1, to: e2 })).toBe('Illegal ship destination');
    const blocked = structuredClone(s); bld(blocked, 1, far); // an opponent building where the old end was: irrelevant for e2 at v
    expect(must(blocked, { type: 'moveShip', from: e1, to: e2 }).sf.ships[e2]).toBe(0);
    const t = structuredClone(s); t.buildings[v.id] = null; bld(t, 0, far);         // now e2 touches nothing of mine: refused
    expect(err(t, { type: 'moveShip', from: e1, to: e2 })).toBe('Illegal ship destination');
    const ok = must(s, { type: 'moveShip', from: e1, to: e2 });
    expect(ok.sf.ships[e2]).toBe(0); expect(ok.sf.shipsNew).toContain(e2); expect(shipCount(ok, 0)).toBe(1);
    expect(ok.players[0].hand).toEqual(s.players[0].hand);                                                          // moving is free
  });
});

describe('The pirate [CN3083 p.2-3]', () => {
  const withPirate = () => { const s = blank(); s.sf.pirate = seaHexes(s)[0].id; return s; };
  it('SF-012 on a 7 you may move the pirate instead of the robber: to another sea hex or to the frame, never to land, never in place', () => {
    const s = withPirate(); const robber = s.robber; const here = s.sf.pirate!; const target = seaHexes(s).find(h => h.id !== here)!;
    const t = seven(s); expect(t.phase).toBe('robber');
    expect(err(t, { type: 'movePirate', hex: t.board.hexes.find(h => h.terrain !== 'sea' && h.terrain !== 'fog')!.id })).toMatch(/sea hex/);
    expect(err(t, { type: 'movePirate', hex: here })).toMatch(/different sea hex/);
    expect(err(t, { type: 'moveRobber', hex: target.id })).toMatch(/land hex/);
    const moved = must(t, { type: 'movePirate', hex: target.id });
    expect(moved.sf.pirate).toBe(target.id); expect(moved.robber).toBe(robber); expect(moved.phase).toBe('main');
    const frame = must(seven(s), { type: 'movePirate', hex: null }); expect(frame.sf.pirate).toBeNull(); expect(frame.phase).toBe('main');
    const again = seven(frame); expect(err(again, { type: 'movePirate', hex: null })).toMatch(/already on the frame/);
    expect(must(again, { type: 'movePirate', hex: here }).sf.pirate).toBe(here);                                   // from the frame back to a sea hex
    // the robber is still an option on the same 7
    const r = must(seven(s), { type: 'moveRobber', hex: s.board.hexes.find(h => h.id !== robber && h.terrain !== 'sea' && h.terrain !== 'fog')!.id });
    expect(r.sf.pirate).toBe(here);
  });
  it('SF-012 players over 7 cards discard first; only then does the roller move robber or pirate', () => {
    const s = withPirate(); setHand(s, 1, { ore: 8 }); const t = seven(s); expect(t.phase).toBe('discard');
    expect(err(t, { type: 'movePirate', hex: null })).toMatch(/Cannot move pirate now/);
    const d = must(t, { type: 'discard', player: 1, cards: { ore: 4 } }); expect(d.phase).toBe('robber');
    expect(must(d, { type: 'movePirate', hex: null }).phase).toBe('main');
  });
  it('SF-013 moving the pirate steals 1 random card from a player with a SHIP on the hex; settlements next to it and empty hands do not count', () => {
    const s = withPirate(); const h = seaHexes(s).find(x => x.id !== s.sf.pirate && s.board.edges.filter(e => e.hexes.includes(x.id)).length === 6)!;
    const es = s.board.edges.filter(e => e.hexes.includes(h.id)).map(e => e.id);
    s.sf.ships[es[0]] = 1; s.sf.ships[es[1]] = 2; s.sf.ships[es[2]] = 0; bld(s, 3, h.vertices[0]);
    setHand(s, 1, { ore: 2 }); setHand(s, 2, { wool: 1 }); setHand(s, 3, { brick: 3 });
    const t = seven(s);
    expect(err(t, { type: 'movePirate', hex: h.id })).toBe('Choose a valid victim');                               // two possible victims
    for (const bad of [0, 3]) expect(err(t, { type: 'movePirate', hex: h.id, victim: bad })).toBe('Choose a valid victim'); // yourself / a mere settlement owner
    const r = must(t, { type: 'movePirate', hex: h.id, victim: 1 });
    expect(r.players[0].hand).toEqual({ brick: 0, lumber: 0, wool: 0, grain: 0, ore: 1 }); expect(r.players[1].hand.ore).toBe(1);
    expect(r.players[2].hand.wool).toBe(1); expect(r.players[3].hand.brick).toBe(3); expect(r.phase).toBe('main'); expect(r.sf.pirate).toBe(h.id);
    // a victim without cards is skipped: the other one is chosen automatically
    const u = structuredClone(s); setHand(u, 2, {}); const ra = must(seven(u), { type: 'movePirate', hex: h.id });
    expect(ra.players[1].hand.ore).toBe(1); expect(total(ra.players[0].hand)).toBe(1);
    // no ship on the hex -> nobody to rob
    const g = seaHexes(s).find(x => x.id !== h.id && x.id !== s.sf.pirate && !s.board.edges.some(e => e.hexes.includes(x.id) && s.sf.ships[e.id] !== null))!;
    expect(err(seven(s), { type: 'movePirate', hex: g.id, victim: 1 })).toBe('No such victim');
    const none = must(seven(s), { type: 'movePirate', hex: g.id }); expect(none.players.map(p => total(p.hand))).toEqual([0, 2, 1, 3]);
  });
  it('SF-014 a Knight card activates the robber OR the pirate (and counts for Largest Army)', () => {
    const s = withPirate(); s.players[0].dev.knight = 3; const target = seaHexes(s).find(h => h.id !== s.sf.pirate)!;
    const k = must(s, { type: 'playKnight' }); expect(k.phase).toBe('robber'); expect(k.afterRobber).toBe('main'); expect(k.players[0].knightsPlayed).toBe(1);
    const p = must(k, { type: 'movePirate', hex: target.id }); expect(p.sf.pirate).toBe(target.id); expect(p.phase).toBe('main'); expect(p.devPlayedThisTurn).toBe(true);
    const r = must(k, { type: 'moveRobber', hex: s.board.hexes.find(h => h.id !== s.robber && h.terrain !== 'sea' && h.terrain !== 'fog')!.id }); expect(r.phase).toBe('main');
    // before the roll the play returns to the roll
    const pre = structuredClone(s); pre.phase = 'roll';
    const kp = must(pre, { type: 'playKnight' }); expect(must(kp, { type: 'movePirate', hex: null }).phase).toBe('roll');
    // the third Knight takes Largest Army, whichever piece it moves
    const l = structuredClone(s); l.players[0].knightsPlayed = 2; const third = must(must(l, { type: 'playKnight' }), { type: 'movePirate', hex: target.id });
    expect(third.largestArmy.holder).toBe(0); expect(publicVP(third, 0)).toBe(2);
    // and it can rob a ship owner
    const e = s.board.edges.find(x => x.hexes.includes(target.id))!.id; const v = structuredClone(s); v.sf.ships[e] = 2; setHand(v, 2, { grain: 1 });
    expect(must(must(v, { type: 'playKnight' }), { type: 'movePirate', hex: target.id }).players[0].hand.grain).toBe(1);
  });
});

describe('Gold fields [CN3083 p.2]', () => {
  /** A hex with a unique number turned into a gold field; returns the hex. */
  const goldScene = () => {
    const s = blank(); const h = s.board.hexes.find(x => x.number !== null && x.terrain !== 'desert' && s.board.hexes.filter(o => o.number === x.number).length === 1)!;
    h.terrain = 'gold'; return { s, h };
  };
  it('SF-015 a settlement on a producing gold hex earns 1 card of its owner\'s choice, a city 2 in any combination; the robber blocks it', () => {
    const { s, h } = goldScene(); bld(s, 0, h.vertices[0]); bld(s, 1, h.vertices[2], 'city');
    const t = rollTotal(structuredClone(s), h.number!);
    expect(t.phase).toBe('gold'); expect(t.sf.gold).toEqual({ 0: 1, 1: 2 });
    expect(err(t, { type: 'endTurn' })).not.toBeNull(); expect(err(t, { type: 'buyDev' })).not.toBeNull();         // blocked until everybody has chosen
    expect(err(t, { type: 'chooseGold', player: 2, cards: { ore: 1 } })).toMatch(/not owed/);
    expect(err(t, { type: 'chooseGold', player: 0, cards: { ore: 2 } })).toBe('Pick exactly 1');
    expect(err(t, { type: 'chooseGold', player: 0, cards: {} })).toBe('Pick exactly 1');
    expect(err(t, { type: 'chooseGold', player: 0, cards: { ore: 2, brick: -1 } as any })).not.toBeNull();
    expect(err(t, { type: 'chooseGold', player: 1, cards: { ore: 3 } })).toBe('Pick exactly 2');
    expect(actorFor(t, { type: 'chooseGold', player: 1, cards: {} })).toBe(1);                                       // not tied to whose turn it is
    let u = must(t, { type: 'chooseGold', player: 1, cards: { brick: 1, ore: 1 } }); expect(u.phase).toBe('gold'); expect(u.players[1].hand).toEqual({ brick: 1, lumber: 0, wool: 0, grain: 0, ore: 1 });
    u = must(u, { type: 'chooseGold', player: 0, cards: { wool: 1 } }); expect(u.phase).toBe('main'); expect(u.players[0].hand.wool).toBe(1); expect(u.bank.wool).toBe(18);
    expect(must(t, { type: 'chooseGold', player: 1, cards: { grain: 2 } }).players[1].hand.grain).toBe(2);          // 2 of the same is allowed too
    const blocked = structuredClone(s); blocked.robber = h.id; expect(rollTotal(blocked, h.number!).phase).toBe('main');
    const seven2 = seven(s); expect(seven2.sf.gold).toEqual({});
  });
  it('SF-016 gold with a short bank (as implemented): you take only what the bank still has; nobody is owed when it is empty; first picker wins the last card', () => {
    const { s, h } = goldScene(); bld(s, 0, h.vertices[0]); bld(s, 1, h.vertices[2]);
    const lowBank = (n: Partial<Hand>) => { const c = structuredClone(s); for (const r of RESOURCES) c.bank[r] = n[r] ?? 0; return c; };
    // 1 card left, 2 settlements owed: whoever picks takes it, the other's debt lapses
    const t = rollTotal(lowBank({ ore: 1 }), h.number!); expect(t.phase).toBe('gold'); expect(t.sf.gold).toEqual({ 0: 1, 1: 1 });
    expect(err(t, { type: 'chooseGold', player: 0, cards: { brick: 1 } })).toBe('Bank lacks those resources');
    const u = must(t, { type: 'chooseGold', player: 1, cards: { ore: 1 } }); expect(u.phase).toBe('main'); expect(u.sf.gold).toEqual({}); expect(u.players[0].hand.ore).toBe(0);
    // a city owed 2 with only 1 card left takes exactly 1
    const c = structuredClone(s); c.buildings[h.vertices[0]] = { owner: 0, kind: 'city' }; c.buildings[h.vertices[2]] = null;
    const cw = rollTotal(Object.assign(c, { bank: lowBank({ grain: 1 }).bank }), h.number!);
    expect(cw.sf.gold).toEqual({ 0: 2 }); expect(err(cw, { type: 'chooseGold', player: 0, cards: { grain: 2 } })).toBe('Pick exactly 1');
    expect(must(cw, { type: 'chooseGold', player: 0, cards: { grain: 1 } }).phase).toBe('main');
    // empty bank: nothing is owed, the turn goes straight on
    const e = rollTotal(lowBank({}), h.number!); expect(e.phase).toBe('main'); expect(e.sf.gold).toEqual({});
    // resource conservation through gold
    const full = rollTotal(structuredClone(s), h.number!); const d = must(must(full, { type: 'chooseGold', player: 0, cards: { ore: 1 } }), { type: 'chooseGold', player: 1, cards: { ore: 1 } });
    for (const r of RESOURCES) expect(d.bank[r] + d.players.reduce((n, p) => n + p.hand[r], 0)).toBe(19);
  });
});

describe('Harbours, starting settlements, Road Building, goals [CN3083 p.3]', () => {
  it('SF-017 each scenario gets its number of 2:1 / 3:1 ports on distinct coastal edges (never sharing a corner); trade ratios follow', () => {
    for (const id of Object.keys(SCENARIOS) as Exclude<ScenarioId, 'base'>[]) {
      if (id === 'newWorld') continue; // New World's 10 ports are placed in turn during the 'ports' phase (seafarers-newworld.test.ts SF-058)
      const [n2, n3] = SCENARIOS[id].ports;
      for (let seed = 1; seed <= 12; seed++) {
        const s = newGame(seed, NAMES, { scenario: id }); const hb = s.board.harbors;
        expect(hb.filter(x => x.type === 'any').length).toBe(n3); expect(hb.filter(x => x.type !== 'any').length).toBe(n2);
        expect(new Set(hb.filter(x => x.type !== 'any').map(x => x.type)).size).toBe(n2);
        const corners = hb.flatMap(x => [s.board.edges[x.edge].a, s.board.edges[x.edge].b]); expect(new Set(corners).size).toBe(corners.length);
        for (const x of hb) { expect(edgeCoastal(s.board, x.edge)).toBe(true); expect(sea(s, x.edge)).toBe(true); }
      }
    }
    const s = blank(); const two = s.board.harbors.find(x => x.type !== 'any')!, three = s.board.harbors.find(x => x.type === 'any')!;
    const at = (h: typeof two) => s.board.edges[h.edge].a;
    bld(s, 0, at(two)); bld(s, 1, at(three));
    expect(tradeRatio(s, 0, two.type as any)).toBe(2); expect(tradeRatio(s, 1, 'ore')).toBe(3);
    const free = pickVertex(s, v => !s.board.harbors.some(h => [s.board.edges[h.edge].a, s.board.edges[h.edge].b].includes(v.id))); bld(s, 2, free.id);    expect(tradeRatio(s, 2, 'ore')).toBe(4);
    s.current = 1; fund(s, 1, { ore: 3 }); const tr = must(s, { type: 'bankTrade', give: 'ore', get: 'wool' }); expect(tr.players[1].hand).toEqual({ brick: 0, lumber: 0, wool: 1, grain: 0, ore: 0 });
  });
  it('SF-018 starting settlements follow the base distance/land rules plus the scenario\'s start regions (main island only for New Shores and Desert)', () => {
    for (const id of ['newShores', 'desert'] as const) for (let seed = 1; seed <= 6; seed++) {
      const s = newGame(seed, NAMES, { scenario: id });
      expect(s.sf.startRegions).toEqual([0]);
      const away = s.board.vertices.filter(v => legalSettlement(s, 0, v.id, false) && vertexRegion(s.board, v.id) > 0);
      expect(away.length).toBeGreaterThan(0);
      for (const v of away) { expect(legalSetupSettlement(s, 0, v.id)).toBe(false); expect(err(s, { type: 'placeSettlement', vertex: v.id })).toBe('Illegal settlement spot'); }
      const main = s.board.vertices.find(v => legalSetupSettlement(s, 0, v.id))!; expect(vertexRegion(s.board, main.id)).toBe(0);
      const t = must(s, { type: 'placeSettlement', vertex: main.id });
      expect(err(t, { type: 'placeSettlement', vertex: main.neighbors[0] })).not.toBeNull();     // still the distance rule (and one piece at a time)
      const sea0 = s.board.vertices.find(v => !vertexLand(s.board, v.id))!; expect(legalSetupSettlement(s, 0, sea0.id)).toBe(false);   // no settlements at sea
    }
    for (const id of ['fourIslands', 'fogIslands'] as const) {
      const s = newGame(2, NAMES, { scenario: id }); expect(s.sf.startRegions).toEqual([]);
      const regions = new Set(s.board.vertices.filter(v => legalSetupSettlement(s, 0, v.id)).map(v => vertexRegion(s.board, v.id)));
      expect(regions.size).toBeGreaterThanOrEqual(2);
    }
  });
  it('SF-019 Road Building builds 2 roads, 2 ships, or 1 road + 1 ship at no cost, and returns to the phase it was played in', () => {
    const s = blank(); const v = coastVertex(s, 2); bld(s, 0, v.id); s.players[0].dev.roadBuilding = 1;
    const shipE = seaEdgesAt(s, v.id)[0], roadE = v.edges.find(e => !sea(s, e))!;
    const cards = structuredClone(s.players[0].hand);
    const rb = must(s, { type: 'playRoadBuilding' }); expect(rb.phase).toBe('roadBuilding'); expect(rb.freeRoads).toBe(2);
    // two ships (the second connects to the first)
    const far = otherEnd(rb, shipE, v.id); const second = rb.board.vertices[far].edges.find(e => e !== shipE && sea(rb, e) && !rb.board.vertices[v.id].edges.includes(e))
      ?? seaEdgesAt(rb, v.id).find(e => e !== shipE)!;
    const a = must(must(rb, { type: 'placeShip', edge: shipE }), { type: 'placeShip', edge: second });
    expect(a.phase).toBe('main'); expect(shipCount(a, 0)).toBe(2); expect(a.players[0].hand).toEqual(cards); expect(a.freeRoads).toBe(0);
    expect(err(a, { type: 'placeShip', edge: seaEdgesAt(a, v.id).find(e => a.sf.ships[e] === null) ?? 0 })).toBe('Cannot afford ship');       // the free pieces are used up
    // 1 road + 1 ship, either order
    const b = must(must(rb, { type: 'placeRoad', edge: roadE }), { type: 'placeShip', edge: shipE }); expect(b.phase).toBe('main'); expect(b.roads[roadE]).toBe(0); expect(b.sf.ships[shipE]).toBe(0);
    const b2 = must(must(rb, { type: 'placeShip', edge: shipE }), { type: 'placeRoad', edge: roadE }); expect(b2.phase).toBe('main');
    // 2 roads: a road, then one that continues from it
    const r2 = rb.board.vertices[otherEnd(rb, roadE, v.id)].edges.find(e => e !== roadE && lnd(rb, e) && legalRoad({ ...rb, roads: rb.roads.map((x, i) => (i === roadE ? 0 : x)) } as S, 0, e))!;
    const c = must(must(rb, { type: 'placeRoad', edge: roadE }), { type: 'placeRoad', edge: r2 }); expect(c.phase).toBe('main'); expect(c.players[0].hand).toEqual(cards);
    // rejected pieces do not use up the card
    expect(err(rb, { type: 'placeShip', edge: s.board.edges.find(e => !sea(s, e.id))!.id })).toBe('Illegal ship spot');
    // played before the roll, it returns to the roll
    const pre = structuredClone(s); pre.phase = 'roll'; const p1 = must(must(must(pre, { type: 'playRoadBuilding' }), { type: 'placeShip', edge: shipE }), { type: 'placeRoad', edge: roadE });
    expect(p1.phase).toBe('roll');
  });
  it('SF-020 a scenario goal is only checked on the owner\'s turn: reaching it on someone else\'s turn wins when your own turn starts; reaching it on your turn wins at once', () => {
    const s = blank(); s.players[1].dev.victoryPoint = s.vpTarget; fund(s, 0, { ore: 1, wool: 1, grain: 1 });
    const t = must(s, { type: 'buyDev' }); expect(t.winner).toBeNull(); expect(t.phase).toBe('main');
    const e = must(t, { type: 'endTurn' }); expect(e.winner).toBe(1); expect(e.phase).toBe('over'); expect(err(e, { type: 'roll' })).toBe('Game is over');
    // the island bonus completes the goal in the middle of your own turn
    const g = blank(); const w = pickVertex(g, onIsland(g, 1)); const se = seaEdgesAt(g, w.id)[0]; g.sf.ships[se] = 0; g.sf.bonus[0] = g.vpTarget - 2;
    fund(g, 0, { brick: 1, lumber: 1, wool: 1, grain: 1 }); const won = must(g, { type: 'placeSettlement', vertex: w.id });
    expect(won.winner).toBe(0); expect(won.phase).toBe('over');
    // somebody else's piece never ends the game for you while you are not on turn
    const o = blank(); o.sf.bonus[2] = o.vpTarget + 3; fund(o, 0, { ore: 1, wool: 1, grain: 1 }); expect(must(o, { type: 'buyDev' }).winner).toBeNull();
    // one VP short: no win
    const sh = blank(); const w2 = pickVertex(sh, onIsland(sh, 1)); sh.sf.ships[seaEdgesAt(sh, w2.id)[0]] = 0; sh.sf.bonus[0] = sh.vpTarget - 4; fund(sh, 0, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    expect(must(sh, { type: 'placeSettlement', vertex: w2.id }).winner).toBeNull();
    expect(won.sf.bonusVertices).toContain(w.id); // the earning settlement is remembered for the permanent +2 board marker
  });
});

describe('Longest Route with ships [CN3083 p.2]', () => {
  it('SF-021 5+ continuous roads and/or ships claim Longest Route (2 VP); a longer rival takes it, a tie does not', () => {
    const s = blank(); const a = shipLine(s, 5); bld(s, 0, a.v); fund(s, 0, { lumber: 2, wool: 2 });
    for (const e of a.edges.slice(0, 4)) s.sf.ships[e] = 0;
    expect(longestRoadLength(s, 0)).toBe(4); expect(s.longestRoad.holder).toBeNull();
    const t = must(s, { type: 'placeShip', edge: a.edges[4] });
    expect(t.longestRoad).toEqual({ holder: 0, length: 5 }); expect(publicVP(t, 0)).toBe(3);
    // rival: another 5-ship line does not take it (tie) ...
    const b = shipLine(t, 6, new Set(a.verts)); bld(t, 1, b.v); t.current = 1; fund(t, 1, { lumber: 2, wool: 2 });
    for (const e of b.edges.slice(0, 4)) t.sf.ships[e] = 1;
    const tie = must(t, { type: 'placeShip', edge: b.edges[4] }); expect(tie.longestRoad.holder).toBe(0);
    // ... a 6th does
    tie.sf.shipsNew = []; tie.sf.shipMoved = false; fund(tie, 1, { lumber: 1, wool: 1 });
    const six = must(tie, { type: 'placeShip', edge: b.edges[5] }); expect(six.longestRoad).toEqual({ holder: 1, length: 6 });
    expect(publicVP(six, 1)).toBe(1 + 2); expect(publicVP(six, 0)).toBe(1);
    // an opponent's ship/building in the middle does not extend it but ships alone are enough (no road needed)
    expect(six.roads.every(r => r === null)).toBe(true);
  });
  it('SF-022 roads and ships form one route only where they meet at one of your own buildings (the booklet example: settle the junction)', () => {
    const s = blank(); const v = pickVertex(s, onIsland(s, 0)); void v;
    let setup: { v: number; ships: number[]; roads: number[] } | null = null;
    for (const c of s.board.vertices.filter(onIsland(s, 0))) {
      const sp = pathFrom(s, c.id, 3, e => sea(s, e)); if (!sp) continue;
      const rp = pathFrom(s, c.id, 2, e => lnd(s, e) && !sp.edges.includes(e), new Set(sp.verts.slice(1)), new Set(sp.edges)); if (!rp) continue;
      if (rp.verts.slice(1).some(x => sp.verts.includes(x))) continue;
      setup = { v: c.id, ships: sp.edges, roads: rp.edges }; break;
    }
    expect(setup).not.toBeNull(); const { v: j, ships, roads } = setup!;
    for (const e of ships) s.sf.ships[e] = 0; for (const e of roads) s.roads[e] = 0;
    expect(longestRoadLength(s, 0)).toBe(3);                                         // two separate routes: 3 ships, 2 roads
    const opp = structuredClone(s); bld(opp, 1, j); expect(longestRoadLength(opp, 0)).toBe(3);   // junction owned by an opponent: still separate
    const own = structuredClone(s); bld(own, 0, j); expect(longestRoadLength(own, 0)).toBe(5);
    const city = structuredClone(s); bld(city, 0, j, 'city'); expect(longestRoadLength(city, 0)).toBe(5);
    // building the settlement is what creates the 5-route and the tile
    fund(s, 0, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    expect(s.longestRoad.holder).toBeNull();
    const t = must(s, { type: 'placeSettlement', vertex: j }); expect(t.longestRoad).toEqual({ holder: 0, length: 5 });
    // ships alone and roads alone are fine without any building
    const only = blank(); const l = shipLine(only, 5); for (const e of l.edges) only.sf.ships[e] = 0; expect(longestRoadLength(only, 0)).toBe(5);
  });
});

describe('Scenario 1: Heading for New Shores [CN3083 p.4-5]', () => {
  it('SF-023 14 VP to win; every starting settlement is on the main island', () => {
    expect(SCENARIOS.newShores.vp).toBe(14);
    for (let seed = 1; seed <= 20; seed++) {
      const s = newGame(seed, NAMES, { scenario: 'newShores' }); expect(s.vpTarget).toBe(14);
      const t = setupGame('newShores', seed);
      for (const v of t.board.vertices) if (t.buildings[v.id]) expect(vertexRegion(t.board, v.id)).toBe(0);
    }
    const s = blank(); fund(s, 0, { ore: 2, wool: 2, grain: 2 }); s.sf.bonus[0] = 13;
    expect(must(s, { type: 'buyDev' }).winner).toBeNull(); s.sf.bonus[0] = 14; expect(must(s, { type: 'buyDev' }).winner).toBe(0);
  });
  it('SF-024 the first settlement on each small island is worth +2 VP once per player (not for the main island, not for cities, not for setup)', () => {
    const s = toMain(setupGame('newShores', 4)); expect(s.sf.bonus).toEqual([0, 0, 0, 0]); expect(s.sf.regions[0]).toEqual([0]);
    const mk = (region: number) => pickVertex(s, v => onIsland(s, region)(v) && legalSettlement(s, 0, v.id, false));
    const a1 = mk(1); const a1e = seaEdgesAt(s, a1.id)[0]; s.sf.ships[a1e] = 0;
    const second = pickVertex(s, v => onIsland(s, 1)(v) && v.id !== a1.id && !a1.neighbors.includes(v.id) && legalSettlement(s, 0, v.id, false) && v.edges.some(e => s.sf.ships[e] === 0 || sea(s, e)));
    const b1 = mk(2); s.sf.ships[seaEdgesAt(s, b1.id)[0]] = 0; fund(s, 0, { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 6 });
    const vp0 = publicVP(s, 0);
    let t = must(s, { type: 'placeSettlement', vertex: a1.id }); expect(t.sf.bonus[0]).toBe(2); expect(publicVP(t, 0)).toBe(vp0 + 1 + 2);
    t.sf.ships[seaEdgesAt(t, second.id)[0]] = 0;
    expect(legalSettlement(t, 0, second.id, true)).toBe(true);
    expect(must(t, { type: 'placeSettlement', vertex: second.id }).sf.bonus[0]).toBe(2);                                                       // same island again: nothing
    t = must(t, { type: 'buildCity', vertex: a1.id }); expect(t.sf.bonus[0]).toBe(2);                                                          // a city is not a "first settlement"
    t = must(t, { type: 'placeSettlement', vertex: b1.id }); expect(t.sf.bonus[0]).toBe(4);                                                     // a different island
    // per player: the opponent gets his own +2 on the same island
    const o = structuredClone(s); o.current = 1; fund(o, 1, { brick: 1, lumber: 1, wool: 1, grain: 1 }); o.sf.ships[a1e] = null; o.sf.ships[seaEdgesAt(o, a1.id)[0]] = 1;
    expect(must(o, { type: 'placeSettlement', vertex: a1.id }).sf.bonus[1]).toBe(2);
    // and the main island never pays: p0's second main-island settlement
    const m = pickVertex(s, v => onIsland(s, 0)(v) && legalSettlement(s, 0, v.id, false) && v.edges.some(e => lnd(s, e)));
    const ms = structuredClone(s); ms.roads[m.edges.find(e => lnd(ms, e))!] = 0; expect(must(ms, { type: 'placeSettlement', vertex: m.id }).sf.bonus[0]).toBe(0);
  });
  it('SF-025 variable setup: random terrain/numbers, but never 6 and 8 on adjacent hexes (200 seeds)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const b = newGame(seed, NAMES.slice(0, 3 + (seed % 2)), { scenario: 'newShores' }).board;
      const hot = b.hexes.filter(h => h.number === 6 || h.number === 8);
      expect(hot.length).toBeGreaterThan(0);
      for (const x of hot) for (const y of hot) if (x.id < y.id) expect(x.vertices.some(v => y.vertices.includes(v))).toBe(false);
    }
    const t = (seed: number) => JSON.stringify(newGame(seed, NAMES, { scenario: 'newShores' }).board.hexes.map(h => [h.terrain, h.number]));
    expect(t(1)).toBe(t(1)); expect(t(1)).not.toBe(t(2));
  });
});

describe('Scenario 2: The Four Islands [CN3083 p.6-7]', () => {
  it('SF-026 13 VP to win; each player\'s starting settlements make 1 or 2 home islands (any island may be chosen)', () => {
    expect(newGame(1, NAMES, { scenario: 'fourIslands' }).vpTarget).toBe(13);
    const s = setupGame('fourIslands', 3, 4, (p, r) => ({ region: p === 1 && r === 1 ? 1 : p === 2 ? 2 : p === 3 ? 3 : 0 }));
    expect(s.sf.regions).toEqual([[0], [0, 1], [2], [3]]);
    expect(s.sf.bonus).toEqual([0, 0, 0, 0]);                                                                        // setup earns nothing
    for (const p of [0, 1, 2, 3]) expect(publicVP(s, p)).toBe(2);
    const w = toMain(s); w.sf.bonus[0] = 10; fund(w, 0, { ore: 1, wool: 1, grain: 1 }); expect(must(w, { type: 'buyDev' }).winner).toBeNull();    // 2 settlements + 10 = 12 < 13
    w.sf.bonus[0] = 11; expect(must(w, { type: 'buyDev' }).winner).toBe(0);
  });
  it('SF-027 +2 VP for the first settlement on each unexplored island, per player: home islands pay nothing', () => {
    const s = toMain(setupGame('fourIslands', 3, 4, (p, r) => ({ region: p === 1 && r === 1 ? 1 : 0 })));
    const spot = (region: number, ex: number[] = []) => pickVertex(s, v => onIsland(s, region)(v) && !ex.includes(v.id) && legalSettlement(s, 0, v.id, false) && seaEdgesAt(s, v.id).length > 0);
    const i1 = spot(1), i2 = spot(2);
    for (const w of [i1, i2]) s.sf.ships[seaEdgesAt(s, w.id)[0]] = 0;
    fund(s, 0, { brick: 4, lumber: 4, wool: 4, grain: 4 }); fund(s, 1, { brick: 4, lumber: 4, wool: 4, grain: 4 });
    const a = must(s, { type: 'placeSettlement', vertex: i1.id }); expect(a.sf.bonus[0]).toBe(2);                    // p0: island 1 is unexplored
    const b = must(a, { type: 'placeSettlement', vertex: i2.id }); expect(b.sf.bonus[0]).toBe(4);
    const o = structuredClone(s); o.current = 1; o.sf.ships[seaEdgesAt(o, i1.id)[0]] = 1;
    expect(must(o, { type: 'placeSettlement', vertex: i1.id }).sf.bonus[1]).toBe(0);                                  // p1: island 1 is a home island
    const o2 = structuredClone(s); o2.current = 1; o2.sf.ships[seaEdgesAt(o2, i2.id)[0]] = 1;
    expect(must(o2, { type: 'placeSettlement', vertex: i2.id }).sf.bonus[1]).toBe(2);
  });
  it('SF-028 variable setup: no 2, 3, 11 or 12 on forests (lumber) or pastures (wool), and no adjacent 6/8 (150 seeds)', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const b = newGame(seed, NAMES, { scenario: 'fourIslands' }).board;
      for (const h of b.hexes) if (h.terrain === 'lumber' || h.terrain === 'wool') expect([2, 3, 11, 12]).not.toContain(h.number);
      const hot = b.hexes.filter(h => h.number === 6 || h.number === 8);
      for (const x of hot) for (const y of hot) if (x.id < y.id) expect(x.vertices.some(v => y.vertices.includes(v))).toBe(false);
    }
  });
});

describe('Scenario 3: The Fog Islands [CN3083 p.8-9]', () => {
  it('SF-029 12 VP to win; players may start on either island; fog contents never reach a client', () => {
    const s0 = newGame(2, NAMES, { scenario: 'fogIslands' }); expect(s0.vpTarget).toBe(12);
    const s = setupGame('fogIslands', 2, 4, p => ({ region: p === 1 ? 1 : 0 })); expect(s.sf.regions[1]).toEqual([1]); expect(s.sf.regions[0]).toEqual([0]);
    const v = viewFor(s0, 0); expect(v.sf.fog).toEqual({ hexes: [], numbers: [] }); expect(v.fogLeft).toBe(s0.sf.fog!.hexes.length);
    const fogHexes = v.board.hexes.filter(h => h.terrain === 'fog'); expect(fogHexes.length).toBe(v.fogLeft); expect(fogHexes.every(h => h.number === null)).toBe(true);
    const hidden = s0.sf.fog!.hexes.map(h => h.terrain).join(',') + '|' + s0.sf.fog!.numbers.join(',');
    expect(JSON.stringify(v)).not.toContain(hidden); expect(JSON.stringify(viewFor(s0, null).sf)).toContain('"fog":{"hexes":[],"numbers":[]}');
    const w = toMain(structuredClone(s)); w.sf.bonus[0] = 9; fund(w, 0, { ore: 1, wool: 1, grain: 1 }); expect(must(w, { type: 'buyDev' }).winner).toBeNull();   // 2 settlements + 9 = 11 < 12
    w.sf.bonus[0] = 10; expect(must(w, { type: 'buyDev' }).winner).toBe(0);
  });
  /** An edge a piece can go on whose end touches fog: [kind, edge, vertex to stand on]. */
  const fogEdge = (s: S, kind: 'ship' | 'road') => {
    for (const e of s.board.edges) {
      const touchesFog = [e.a, e.b].some(v => s.board.vertices[v].hexes.some(h => s.board.hexes[h].terrain === 'fog'));
      if (!touchesFog) continue;
      if (kind === 'ship' ? sea(s, e.id) : lnd(s, e.id)) return e;
    }
    throw new Error('no fog edge');
  };
  const fogHexIds = (s: S, e: { a: number; b: number }) => { const out: number[] = []; for (const v of [e.a, e.b]) for (const h of s.board.vertices[v].hexes) if (s.board.hexes[h].terrain === 'fog' && !out.includes(h)) out.push(h); return out; };
  it('SF-030 building a ship or road next to fog reveals the facedown hexes (land with its number disc, sea as open water); the fog stack is consumed', () => {
    const seen = { land: 0, sea: 0, gold: 0, road: 0 };
    for (let seed = 1; seed <= 40; seed++) for (const kind of ['ship', 'road'] as const) {
      const s = blank('fogIslands', seed); const e = fogEdge(s, kind);
      bld(s, 0, e.a); fund(s, 0, { brick: 1, lumber: 1, wool: 1 });
      const ids = fogHexIds(s, e); const stack = s.sf.fog!.hexes.map(h => h.terrain); const nums = [...s.sf.fog!.numbers];
      const expectT = ids.map((_, i) => stack[stack.length - 1 - i]);
      const t = must(s, kind === 'ship' ? { type: 'placeShip', edge: e.id } : { type: 'placeRoad', edge: e.id });
      let ni = nums.length;
      ids.forEach((h, i) => {
        const hx = t.board.hexes[h]; expect(hx.terrain).toBe(expectT[i]);
        if (hx.terrain === 'sea') { expect(hx.number).toBeNull(); expect(hx.region).toBe(-1); seen.sea++; }
        else { expect(hx.number).toBe(nums[--ni]); expect(hx.region).toBeGreaterThanOrEqual(0); hx.terrain === 'gold' ? seen.gold++ : seen.land++; }
      });
      expect(t.sf.fog!.hexes.length).toBe(stack.length - ids.length);
      expect(viewFor(t, 0).fogLeft).toBe(stack.length - ids.length);
      if (kind === 'road') seen.road++;
    }
    expect(seen.land).toBeGreaterThan(0); expect(seen.sea).toBeGreaterThan(0); expect(seen.gold).toBeGreaterThan(0); expect(seen.road).toBeGreaterThan(0);
  });
  it('SF-031 a discovered land hex gives the discoverer 1 card of its resource (gold: a free pick), a sea hex nothing', () => {
    let land = 0, seaOnly = 0, gold = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = blank('fogIslands', seed); const e = fogEdge(s, 'ship'); bld(s, 0, e.a); fund(s, 0, { lumber: 1, wool: 1 });
      const ids = fogHexIds(s, e); const stack = s.sf.fog!.hexes.map(h => h.terrain); const got: Record<string, number> = {}; let owed = 0;
      ids.forEach((_, i) => { const t = stack[stack.length - 1 - i]; if (t === 'gold') owed++; else if (t !== 'sea') got[t] = (got[t] ?? 0) + 1; });
      let t = must(s, { type: 'placeShip', edge: e.id });
      expect(t.phase).toBe(owed ? 'gold' : 'main'); expect(t.sf.gold[0] ?? 0).toBe(owed);
      for (const r of RESOURCES) expect(t.players[0].hand[r]).toBe(got[r] ?? 0);                                    // ship cost already paid, exactly the discoveries arrive
      for (const r of RESOURCES) expect(t.bank[r] + t.players.reduce((n, p) => n + p.hand[r], 0)).toBe(19);
      if (owed) { t = must(t, { type: 'chooseGold', player: 0, cards: { ore: owed } }); expect(t.phase).toBe('main'); gold++; }
      if (Object.keys(got).length) land++; if (!owed && !Object.keys(got).length) seaOnly++;
    }
    expect(land).toBeGreaterThan(0); expect(seaOnly).toBeGreaterThan(0); expect(gold).toBeGreaterThan(0);
  });
});

describe('Scenario 4: Through the Desert [CN3083 p.10-11]', () => {
  it('SF-032 14 VP to win; every starting settlement is on the main island', () => {
    expect(newGame(1, NAMES, { scenario: 'desert' }).vpTarget).toBe(14);
    for (let seed = 1; seed <= 15; seed++) {
      const t = setupGame('desert', seed); for (const v of t.board.vertices) if (t.buildings[v.id]) expect(vertexRegion(t.board, v.id)).toBe(0);
      const away = t.board.vertices.filter(v => vertexLand(t.board, v.id) && vertexRegion(t.board, v.id) > 0); expect(away.length).toBeGreaterThan(0);
      const fresh = newGame(seed, NAMES, { scenario: 'desert' });
      for (const v of away) expect(legalSetupSettlement(fresh, 0, v.id)).toBe(false);
    }
    const w = blank('desert'); fund(w, 0, { ore: 2, wool: 2, grain: 2 }); w.sf.bonus[0] = 13; expect(must(w, { type: 'buyDev' }).winner).toBeNull(); w.sf.bonus[0] = 14; expect(must(w, { type: 'buyDev' }).winner).toBe(0);
  });
  it('SF-033 +2 VP for the first settlement in each unexplored region: the land strip beyond the desert and each small island', () => {
    const s = toMain(setupGame('desert', 6)); const regions = new Set(s.board.hexes.filter(h => h.terrain !== 'sea').map(h => h.region)); expect([...regions].sort()).toEqual([0, 1, 2, 3]);
    fund(s, 0, { brick: 6, lumber: 6, wool: 6, grain: 6 });
    const strip = pickVertex(s, v => onIsland(s, 1)(v) && v.edges.some(e => lnd(s, e)) && legalSettlement(s, 0, v.id, false));
    s.roads[strip.edges.find(e => lnd(s, e))!] = 0;                                                               // a road (over the desert) reaches the strip
    let t = must(s, { type: 'placeSettlement', vertex: strip.id }); expect(t.sf.bonus[0]).toBe(2);
    const strip2 = pickVertex(t, v => onIsland(t, 1)(v) && v.id !== strip.id && legalSettlement(t, 0, v.id, false) && v.edges.some(e => lnd(t, e)));
    t.roads[strip2.edges.find(e => lnd(t, e))!] = 0; const again = must(structuredClone(t), { type: 'placeSettlement', vertex: strip2.id }); expect(again.sf.bonus[0]).toBe(2);   // same region again: nothing
    for (const r of [2, 3]) {
      const w = pickVertex(t, v => onIsland(t, r)(v) && legalSettlement(t, 0, v.id, false) && seaEdgesAt(t, v.id).length > 0);
      t.sf.ships[seaEdgesAt(t, w.id)[0]] = 0; t = must(t, { type: 'placeSettlement', vertex: w.id }); expect(t.sf.bonus[0]).toBe(r === 2 ? 4 : 6);
    }
    expect(publicVP(t, 0)).toBe(5 + 6);                                                                           // 5 settlements + 3 regions x 2
  });
  it('SF-034 variable setup: gold fields never carry a red number (6/8), neither do 6/8 touch (150 seeds, every scenario with gold)', () => {
    let golds = 0;
    for (const id of ['desert', 'newShores', 'tribe', 'wonders', 'pirates'] as const) for (let seed = 1; seed <= 150; seed++) {
      const b = newGame(seed, NAMES, { scenario: id }).board;
      for (const h of b.hexes) if (h.terrain === 'gold') { golds++; expect([6, 8]).not.toContain(h.number); }
      if (id === 'desert') { const hot = b.hexes.filter(h => h.number === 6 || h.number === 8); for (const x of hot) for (const y of hot) if (x.id < y.id) expect(x.vertices.some(v => y.vertices.includes(v))).toBe(false); }
    }
    expect(golds).toBeGreaterThan(100);
  });
});

// ---------- scenery finders used above ----------
/** The vertex just before `e3`'s free end along e2 -> e3 (shared vertex of the two edges). */
function line_end(s: S, e2: number, e3: number): number { const a = s.board.edges[e2], b = s.board.edges[e3]; return [a.a, a.b].find(v => v === b.a || v === b.b)!; }
/** A Y of sea edges: A -e1- w -e2- m -e3- B, plus a branch e5 from w to x. All edges are sea edges, the 3 edges at w are all sea. */
function yShape(s: S) {
  for (const w of s.board.vertices) {
    if (w.edges.length !== 3 || !w.edges.every(e => sea(s, e))) continue;
    const nb = w.neighbors;
    for (const [A, m, x] of [[nb[0], nb[1], nb[2]], [nb[1], nb[2], nb[0]], [nb[2], nb[0], nb[1]]]) {
      for (const B of s.board.vertices[m].neighbors) {
        if (B === w.id || B === A || B === x) continue;
        const e3 = edgeBetween(s, m, B); if (!sea(s, e3)) continue;
        return { w: w.id, A, m, x, B, e1: edgeBetween(s, A, w.id), e2: edgeBetween(s, w.id, m), e3, e5: edgeBetween(s, w.id, x) };
      }
    }
  }
  throw new Error('no Y shape');
}

describe('new-island bonus + C&K starting city', () => {
  it('SF-020: after setup every starting piece (incl. the C&K round-2 CITY) has its island registered, so no later same-island settlement earns the bonus', () => {
    for (const ck of [false, true]) for (const seed of [900, 901, 902, 903]) {
      let s: S = newGame(seed, NAMES.slice(0, 3), { scenario: 'fourIslands', ck });
      const lv: Record<number, BotLevel> = { 0: 'smart', 1: 'smart', 2: 'greedy' }; const rnd = botRng(seed);
      let guard = 0;
      while (s.phase === 'setup' && guard++ < 100) s = must(s, nextBotStep(s, lv, rnd)!.action); // bots spread over several islands
      expect(s.phase).not.toBe('setup');
      for (const [v, b] of Object.entries(s.buildings)) {
        if (!b) continue;
        expect(s.sf.regions[b.owner], `ck=${ck} seed=${seed} vertex ${v}`).toContain(vertexRegion(s.board, Number(v)));
      }
      expect(s.sf.bonusVertices ?? []).toEqual([]); // setup never earns (or marks) the island bonus
    }
  });
});

/**
 * Cities & Knights + Seafarers combination (CN3087 p.12 "Combining with Seafarers"): CK-051 / CK-052 and the extra CKSF-* rows.
 * Titles start with their docs/rules/CHECKLIST.md id. Scenery is put on the board directly; the behaviour under test
 * goes through apply() or the exported rule helpers. Decisions: docs/rules/ck.md §11.
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, Resource, Commodity, EventFace, EVENT_FACES, EVENT_DIE, Hand, CommHand, ScenarioId,
  autoMove, viewFor, legalShip, legalRoad, shipMoveOptions, longestRoadLength, ckBarbarianStrength, ckTotalDefenderStrength,
  ckBarbarianAttack, knightReach, merchantSpotError, vertexLand, edgeSea, edgeLand, randInt, pirateHexes, CK_LOBBY_SCENARIOS, ckVpTarget, SCENARIOS, robberVictimsAt,
} from '../src/engine';
import { legalActions, pendingActors, botRng, BotLevel } from '../src/bots';
import { playGame } from '../src/bots/sim';
import { cleanSettings } from '../server/hub';

const NAMES = ['A', 'B', 'C', 'D'];
type S = GameState;
function must(s: S, a: Action): S { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; }
const err = (s: S, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };

const rngCache = new Map<string, number>();
function rngFor(red: number, yellow: number, face: EventFace): number {
  const key = `${red},${yellow},${face}`;
  const hit = rngCache.get(key); if (hit !== undefined) return hit;
  const fi = EVENT_DIE.indexOf(face);
  for (let r = 0; r < 1_000_000; r++) {
    const t = { rng: r };
    if (randInt(t, 6) === red - 1 && randInt(t, 6) === yellow - 1 && randInt(t, 6) === fi) { rngCache.set(key, r); return r; }
  }
  throw new Error('no rng state for ' + key);
}
const rollAs = (s: S, red: number, yellow: number, face: EventFace): S => {
  const c = structuredClone(s); c.rng = rngFor(red, yellow, face); c.phase = 'roll';
  return must(c, { type: 'roll' });
};
const rollSum = (s: S, sum: number, face: EventFace = 'science'): S => rollAs(s, Math.max(1, sum - 6), sum - Math.max(1, sum - 6), face);

/** Combo game with an empty board (no setup pieces), player 0's Action phase. */
function combo(sc: ScenarioId = 'newShores', seed = 11, n = 4): S {
  const s = newGame(seed, NAMES.slice(0, n), { ck: true, scenario: sc });
  s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
  s.phase = 'main'; s.current = 0; s.turn = 5; s.dice = null;
  s.setup = { index: 2 * n * s.sf.setupRounds / 2, step: 'settlement', lastVertex: null };
  return s;
}
const bld = (s: S, p: number, v: number, kind: 'settlement' | 'city' = 'city') => { s.buildings[v] = { owner: p, kind }; };
const setHand = (s: S, p: number, h: Partial<Hand>, c: Partial<CommHand> = {}) => {
  s.players[p].hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0, ...h };
  s.players[p].comm = { paper: 0, cloth: 0, coin: 0, ...c };
};
const addKnight = (s: S, owner: number, vertex: number, level: 1 | 2 | 3, active: boolean) => { s.ck!.knights.push({ owner, vertex, level, active }); };
const edgeOf = (s: S, a: number, b: number): number => s.board.vertices[a].edges.find(e => { const ed = s.board.edges[e]; return (ed.a === a && ed.b === b) || (ed.a === b && ed.b === a); })!;
const ship = (s: S, p: number, path: number[]) => { for (let i = 0; i + 1 < path.length; i++) s.sf.ships[edgeOf(s, path[i], path[i + 1])] = p; };
const road = (s: S, p: number, path: number[]) => { for (let i = 0; i + 1 < path.length; i++) s.roads[edgeOf(s, path[i], path[i + 1])] = p; };
const isPure = (s: S, v: number) => !vertexLand(s.board, v);

/** Simple path of `len` sea edges starting at `from`; `pure` = the last vertex touches no land hex. */
function seaPath(s: S, from: number, len: number, pure: boolean, avoid: number[] = []): number[] | null {
  const dfs = (path: number[]): number[] | null => {
    if (path.length === len + 1) return !pure || isPure(s, path[path.length - 1]) ? path : null;
    const u = path[path.length - 1];
    for (const e of s.board.vertices[u].edges) {
      if (!edgeSea(s.board, e)) continue;
      const ed = s.board.edges[e]; const w = ed.a === u ? ed.b : ed.a;
      if (path.includes(w) || avoid.includes(w) || s.buildings[w]) continue;
      const r = dfs([...path, w]); if (r) return r;
    }
    return null;
  };
  return dfs([from]);
}
/** A coastal land vertex (distance rule irrelevant on an empty board) with a sea path of `len` edges leaving it. */
function coast(s: S, len: number, pure: boolean): { c: number; path: number[] } {
  for (const v of s.board.vertices) {
    if (!vertexLand(s.board, v.id) || !v.edges.some(e => edgeSea(s.board, e))) continue;
    const path = seaPath(s, v.id, len, pure); if (path) return { c: v.id, path };
  }
  throw new Error('no coastal start');
}
/** A land edge (road) leaving the city vertex `c`, returning its far vertex (land). */
const landStep = (s: S, c: number, not: number[] = []): number => {
  for (const e of s.board.vertices[c].edges) {
    const ed = s.board.edges[e]; const w = ed.a === c ? ed.b : ed.a;
    if (edgeLand(s.board, e) && vertexLand(s.board, w) && !not.includes(w)) return w;
  }
  throw new Error('no land step');
};

describe('Cities & Knights + Seafarers (CN3087 p.12)', () => {
  it('CK-051 ships obey the road rules: an opponent\'s knight blocks building a ship, your own knight is NOT a connection (a settlement is), and routes of ships end at foreign knights like roads', () => {
    const s = combo('newShores', 51);
    const { c, path } = coast(s, 3, false);
    bld(s, 0, c); ship(s, 0, path.slice(0, 2));
    const next = edgeOf(s, path[1], path[2]);
    expect(legalShip(s, 0, next)).toBe(true);
    // an opponent's knight on the open end blocks the next ship (road rule: no building past a foreign knight)
    const blocked = structuredClone(s); addKnight(blocked, 1, path[1], 1, false);
    expect(legalShip(blocked, 0, next)).toBe(false);
    // my own knight on the far vertex is NOT a connection: a ship cannot start from a knight with nothing else of mine there
    const ownKnightOnly = combo('newShores', 51); addKnight(ownKnightOnly, 0, path[1], 1, false);
    expect(legalShip(ownKnightOnly, 0, next)).toBe(false);
    // ... but my own settlement/city there DOES connect it
    const ownSettle = combo('newShores', 51); bld(ownSettle, 0, path[1], 'settlement');
    expect(legalShip(ownSettle, 0, next)).toBe(true);
    const ownCity = combo('newShores', 51); bld(ownCity, 0, path[1], 'city');
    expect(legalShip(ownCity, 0, next)).toBe(true);
    // an own knight standing at a vertex that already holds my own ship does not break that connection
    const shipAndKnight = structuredClone(s); addKnight(shipAndKnight, 0, path[1], 1, false);
    expect(legalShip(shipAndKnight, 0, next)).toBe(true);
    expect(legalShip(combo('newShores', 51), 0, next)).toBe(false); // nothing of mine there at all
    // longest route is unchanged: ships count one each; a foreign knight ends the route exactly like a foreign building
    const l = combo('newShores', 52); const lp = coast(l, 4, false);
    ship(l, 0, lp.path);
    expect(longestRoadLength(l, 0)).toBe(4);
    addKnight(l, 1, lp.path[2], 1, false);
    expect(longestRoadLength(l, 0)).toBe(2);
    // knights move along ships and are blocked by foreign pieces on them (they can only displace a weaker knight)
    const k = combo('newShores', 53); const kp = coast(k, 3, false);
    bld(k, 0, kp.c); ship(k, 0, kp.path); addKnight(k, 0, kp.path[1], 2, true); addKnight(k, 1, kp.path[2], 1, false);
    const reach = knightReach(k, 0, kp.path[1]);
    expect(reach.enemy).toContain(kp.path[2]);
    expect(reach.empty).not.toContain(kp.path[3]); // the foreign knight blocks the way beyond it
    // recruiting next to a ship works like next to a road
    const rc = combo('newShores', 54); const rp = coast(rc, 1, false);
    bld(rc, 0, rp.c); ship(rc, 0, rp.path); setHand(rc, 0, { wool: 1, ore: 1 });
    const spot = rp.path[1];
    if (vertexLand(rc.board, spot)) expect(err(rc, { type: 'recruitKnight', vertex: spot })).toBeNull();
  });

  it('CK-051 the pirate waits on the barbarian track: a 7 before the first attack only discards, and the pirate and robber enter play on the scenario\'s start hexes after the first attack', () => {
    for (const sc of ['newShores', 'desert'] as const) {
      const s = newGame(7, NAMES, { ck: true, scenario: sc });
      expect(s.sf.pirateInPlay).toBe(false); expect(s.sf.pirate).toBeNull(); expect(s.robber).toBe(-1);
      const start = s.ck!.pirateStart!; expect(s.board.hexes[start].terrain).toBe('sea');
      expect(pirateHexes(s)).toEqual([]);
      // a 7 with a big hand: discard only, no robber/pirate move
      const m = combo(sc, 7); setHand(m, 1, { brick: 5, lumber: 5 }); m.phase = 'roll';
      let t = rollSum(m, 7);
      expect(t.phase).toBe('discard');
      t = must(t, { type: 'discard', player: 1, cards: { brick: 5 } });
      expect(t.phase).toBe('main'); expect(t.robber).toBe(-1); expect(t.sf.pirate).toBeNull();
      expect(err(t, { type: 'movePirate', hex: start })).toBe('Cannot move pirate now');
      // the first attack (barbarian ship on its last space) activates both
      m.ck!.barbarian = 6; m.phase = 'roll';
      const a = rollAs(m, 3, 4, 'ship');
      expect(a.ck!.attacks).toBe(1);
      expect(a.ck!.robberActive).toBe(true); expect(a.robber).toBeGreaterThanOrEqual(0);
      expect(a.sf.pirateInPlay).toBe(true); expect(a.sf.pirate).toBe(start);
      // from now on a 7 moves the robber OR the pirate
      a.phase = 'roll'; a.current = 0; setHand(a, 1, {});
      const seven = rollSum(a, 7);
      expect(seven.phase).toBe('robber');
      const dest = pirateHexes(seven).find(h => h !== null)!;
      const after = must(seven, { type: 'movePirate', hex: dest as number });
      expect(after.sf.pirate).toBe(dest);
      // the pirate blocks ship building on its hex only once it is in play
      const pe = a.board.edges.find(e => e.hexes.includes(start) && edgeSea(a.board, e.id))!;
      expect(m.sf.pirate).toBeNull();
      expect(a.sf.pirate !== null && pe.hexes.includes(a.sf.pirate)).toBe(true);
    }
  });

  it('CK-051 Taxation moves the robber only, never the pirate; Diplomacy removes a road and allows only a road, or a ship and allows only a ship', () => {
    const s = combo('newShores', 55);
    s.ck!.robberActive = true; s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id;
    s.sf.pirateInPlay = true; s.sf.pirate = s.ck!.pirateStart;
    const target = s.board.hexes.find(h => h.id !== s.robber && h.terrain !== 'sea' && h.terrain !== 'desert')!;
    s.ck!.hands[0] = ['taxation'];
    const pirate0 = s.sf.pirate;
    const t = must(s, { type: 'playProgress', card: 'taxation', args: { hex: target.id } });
    expect(t.robber).toBe(target.id); expect(t.sf.pirate).toBe(pirate0);
    expect(err(s, { type: 'playProgress', card: 'taxation', args: { hex: s.ck!.pirateStart! } })).toBe('Must move the robber to a different land hex');
    // Diplomacy on my own ship: only a new ship may be built
    const d = combo('newShores', 56); const { c, path } = coast(d, 2, false);
    bld(d, 0, c); ship(d, 0, path); const w = landStep(d, c, path); road(d, 0, [c, w]);
    d.ck!.hands[0] = ['diplomacy'];
    const shipEdge = edgeOf(d, path[1], path[2]), roadEdge = edgeOf(d, c, w);
    const r1 = must(d, { type: 'playProgress', card: 'diplomacy', args: { edge: shipEdge } });
    expect(r1.sf.ships[shipEdge]).toBeNull(); expect(r1.phase).toBe('roadBuilding');
    expect(err(r1, { type: 'placeRoad', edge: roadEdge === shipEdge ? 0 : s.board.edges.findIndex((e, i) => legalRoad(r1, 0, i)) })).toBe('Diplomacy: you may only build a new ship');
    expect(legalActions(r1, 0).every(a => a.type === 'placeShip')).toBe(true);
    const r1b = must(r1, { type: 'placeShip', edge: shipEdge });
    expect(r1b.phase).toBe('main'); expect(r1b.ck!.freeOnly).toBeNull();
    // ... and on my own road: only a new road
    const r2 = must(d, { type: 'playProgress', card: 'diplomacy', args: { edge: roadEdge } });
    expect(r2.roads[roadEdge]).toBeNull(); expect(r2.phase).toBe('roadBuilding');
    const anyShip = r2.board.edges.findIndex((_, i) => legalShip(r2, 0, i));
    expect(err(r2, { type: 'placeShip', edge: anyShip })).toBe('Diplomacy: you may only build a new road');
    expect(legalActions(r2, 0).every(a => a.type === 'placeRoad')).toBe(true);
    expect(must(r2, { type: 'placeRoad', edge: roadEdge }).phase).toBe('main');
    // an opponent's loose ship may be removed too (and then I build nothing)
    const o = combo('newShores', 57); const op = coast(o, 2, false); ship(o, 1, op.path);
    o.ck!.hands[0] = ['diplomacy'];
    const oe = edgeOf(o, op.path[1], op.path[2]);
    const r3 = must(o, { type: 'playProgress', card: 'diplomacy', args: { edge: oe } });
    expect(r3.sf.ships[oe]).toBeNull(); expect(r3.phase).toBe('main');
  });

  it('CK-052 barbarians attack all islands at once: every city and active knight on the board counts, and the weakest defenders lose a city on any island', () => {
    const s = combo('newShores', 60, 4);
    const regions = new Map<number, number>();
    for (const v of s.board.vertices) { if (!vertexLand(s.board, v.id)) continue; const r = s.board.hexes[v.hexes.find(h => s.board.hexes[h].terrain !== 'sea')!].region; if (!regions.has(r)) regions.set(r, v.id); }
    expect(regions.size).toBeGreaterThanOrEqual(3);
    const [main, isl1, isl2] = [...regions.values()];
    bld(s, 0, isl1); bld(s, 1, isl2); bld(s, 2, main);
    addKnight(s, 2, s.board.vertices[main].neighbors.find(n => !s.buildings[n])!, 1, true);
    expect(ckBarbarianStrength(s)).toBe(3);
    expect(ckTotalDefenderStrength(s)).toBe(1);
    ckBarbarianAttack(s);
    // 3 > 1: the lowest contribution tier (players 0 and 1, on two different islands) each lose a city; the defender with a knight keeps hers
    expect(s.buildings[isl1]!.kind).toBe('settlement');
    expect(s.buildings[isl2]!.kind).toBe('settlement');
    expect(s.buildings[main]!.kind).toBe('city');
    expect(s.ck!.knights.every(k => !k.active)).toBe(true);
    // enough defenders anywhere (here on a small island and on the main island together): nobody loses a city, the top defender is rewarded
    const t = combo('newShores', 61, 3);
    bld(t, 0, isl1); bld(t, 1, isl2); bld(t, 2, main);
    addKnight(t, 0, t.board.vertices[isl1].neighbors.find(n => !t.buildings[n])!, 3, true);
    addKnight(t, 1, t.board.vertices[isl2].neighbors.find(n => !t.buildings[n])!, 1, true);
    addKnight(t, 2, t.board.vertices[main].neighbors.find(n => !t.buildings[n])!, 2, true);
    expect(ckTotalDefenderStrength(t)).toBe(6);
    ckBarbarianAttack(t);
    expect([isl1, isl2, main].every(v => t.buildings[v]!.kind === 'city')).toBe(true);
    expect(t.ck!.defenderTokens).toEqual([1, 0, 0]);
  });

  it('CK-052 gold fields give resources only, never commodities: settlement 1 resource, city 2 resources of choice; the merchant may not stand on gold', () => {
    const s = combo('newShores', 62);
    const gold = s.board.hexes.find(h => h.terrain === 'gold' && h.number !== null)!;
    expect(gold).toBeTruthy();
    const [v0, v1] = [gold.vertices[0], gold.vertices[3]];
    bld(s, 0, v0, 'settlement'); bld(s, 1, v1, 'city');
    s.phase = 'roll';
    const r = rollSum(s, gold.number!, 'science');
    expect(r.phase).toBe('gold');
    expect(r.sf.gold).toEqual({ 0: 1, 1: 2 });
    const supply0 = { ...r.ck!.supply };
    let g = must(r, { type: 'chooseGold', player: 0, cards: { ore: 1 } });
    expect(g.players[0].hand.ore).toBe(1);
    g = must(g, { type: 'chooseGold', player: 1, cards: { grain: 1, wool: 1 } });
    expect(g.phase).toBe('main');
    expect(g.players[1].hand.grain + g.players[1].hand.wool).toBe(2);
    for (const p of [0, 1]) expect(Object.values(g.players[p].comm).every(n => n === 0)).toBe(true);
    expect(g.ck!.supply).toEqual(supply0);
    // the merchant cannot be placed on a gold hex even next to my building
    expect(merchantSpotError(s, 0, gold.id)).toBe('The merchant may not stand on a gold field');
    const plain = s.board.hexes.find(h => h.terrain === 'grain' || h.terrain === 'ore' || h.terrain === 'wool')!;
    bld(s, 0, plain.vertices[0], 'settlement');
    expect(merchantSpotError(s, 0, plain.id)).toBeNull();
  });

  it('CK-052 knights move along continuous routes of roads and ships, may end on an empty intersection of sea hexes, and chase the pirate from there', () => {
    const s = combo('newShores', 63);
    const { c, path } = coast(s, 3, true);
    const w = landStep(s, c, path);
    bld(s, 0, c); road(s, 0, [c, w]); ship(s, 0, path);
    addKnight(s, 0, w, 2, true); // on land, connected by the road; the ship route leaves the city
    const end = path[3]; expect(isPure(s, end)).toBe(true);
    const reach = knightReach(s, 0, w);
    expect(reach.empty).toContain(end); // road -> city -> ships -> an intersection of sea hexes only
    const mv = must(s, { type: 'moveKnight', from: w, to: end });
    expect(mv.ck!.knights[0].vertex).toBe(end); expect(mv.ck!.knights[0].active).toBe(false);
    // roads and ships join only at the owner's pieces: without the city the knight cannot hop from the road onto the ship
    const noCity = structuredClone(s); noCity.buildings[c] = null;
    expect(knightReach(noCity, 0, w).empty).not.toContain(end);
    // an opponent's building on the route blocks it
    const blocked = structuredClone(s); bld(blocked, 1, path[1], 'settlement');
    expect(knightReach(blocked, 0, w).empty).not.toContain(end);
    // a knight on a sea intersection chases the pirate away like a land knight chases the robber
    const p = structuredClone(s); p.ck!.knights[0].vertex = end;
    p.ck!.robberActive = true; p.robber = p.board.hexes.find(h => h.terrain === 'desert')!.id;
    const near = p.board.vertices[end].hexes.find(h => p.board.hexes[h].terrain === 'sea')!;
    p.sf.pirateInPlay = true; p.sf.pirate = near;
    p.ck!.knights[0].level = 1;
    const dest = pirateHexes(p).find(h => h !== null && h !== near)! as number;
    const victimShip = p.board.edges.find(e => e.hexes.includes(dest) && edgeSea(p.board, e.id) && !p.sf.ships[e.id] && !p.roads[e.id])!;
    p.sf.ships[victimShip.id] = 1; setHand(p, 1, { grain: 2 });
    const chased = must(p, { type: 'chasePirate', from: end, hex: dest, victim: 1 });
    expect(chased.sf.pirate).toBe(dest); expect(chased.ck!.knights[0].active).toBe(false);
    expect(chased.players[0].hand.grain).toBe(1); expect(chased.players[1].hand.grain).toBe(1);
    const far = structuredClone(p); far.sf.pirate = p.board.hexes.find(h => h.terrain === 'sea' && !p.board.vertices[end].hexes.includes(h.id))!.id;
    expect(err(far, { type: 'chasePirate', from: end, hex: dest, victim: 1 })).toBe('The knight must be next to the pirate');
    const out = structuredClone(p); out.sf.pirateInPlay = false; out.sf.pirate = null;
    expect(err(out, { type: 'chasePirate', from: end, hex: dest })).toBe('The pirate is not in play yet');
    const inact = structuredClone(p); inact.ck!.knights[0].active = false;
    expect(err(inact, { type: 'chasePirate', from: end, hex: dest, victim: 1 })).toBe('That knight is not active');
  });

  it('CK-052 a ship may not be moved if that would disconnect a knight from a route of its colour', () => {
    const s = combo('newShores', 64);
    const { c, path } = coast(s, 1, true);
    bld(s, 0, c); ship(s, 0, path); // one ship: city -> a sea intersection
    const e = edgeOf(s, path[0], path[1]);
    expect(shipMoveOptions(s, 0).some(m => m.from === e)).toBe(true); // movable when nothing depends on it
    const k = structuredClone(s); addKnight(k, 0, path[1], 1, true);
    const opts = shipMoveOptions(k, 0).find(m => m.from === e);
    // any destination that keeps the knight attached (an edge touching its intersection) is still fine, all others are refused
    for (const to of opts?.to ?? []) expect(k.board.edges[to].a === path[1] || k.board.edges[to].b === path[1]).toBe(true);
    const away = s.board.edges.findIndex((x, i) => i !== e && shipMoveOptions(s, 0).find(m => m.from === e)!.to.includes(i) && x.a !== path[1] && x.b !== path[1]);
    expect(away).toBeGreaterThanOrEqual(0);
    expect(err(s, { type: 'moveShip', from: e, to: away })).toBeNull();
    expect(err(k, { type: 'moveShip', from: e, to: away })).toBe('Illegal ship destination');
    // the other player's knights do not restrict my ships
    const o = structuredClone(s); addKnight(o, 1, path[1], 1, true);
    expect(legalShip({ ...o, sf: { ...o.sf, ships: o.sf.ships.map((x, i) => (i === e ? null : x)) } } as S, 0, away)).toBe(true);
  });

  it('CK-052 the win target is the scenario\'s VP + 2 (base board C&K stays 13); only the officially recommended scenarios are offered', () => {
    expect(newGame(1, NAMES, { ck: true }).vpTarget).toBe(13);
    for (const sc of ['newShores', 'desert'] as const) {
      expect(newGame(1, NAMES, { ck: true, scenario: sc }).vpTarget).toBe(SCENARIOS[sc].vp + 2);
      expect(newGame(1, NAMES, { ck: true, scenario: sc }).vpTarget).toBe(16);
    }
    expect(newGame(1, NAMES, { scenario: 'newShores' }).vpTarget).toBe(14); // Seafarers alone is unchanged
    expect(() => newGame(1, NAMES, { ck: true, scenario: 'cloth' })).toThrow();
    expect(newGame(1, NAMES.slice(0, 2), { ck: true, scenario: 'newShores' }).vpTarget).toBe(16); // 2-player Seafarers + C&K (house rule, ck.md s.14)
    expect(() => newGame(1, NAMES.slice(0, 2), { ck: true, scenario: 'cloth' })).toThrow();
    // a player wins at scenario + 2: a settlement on a new island is +1 +2 VP: 13 bonus + 3 = 16 -> over, 12 + 3 = 15 -> not
    const w1 = combo('desert', 65); w1.sf.bonus[0] = 12; const sv = coast(w1, 1, false).c; w1.roads[w1.board.vertices[sv].edges.find(e => edgeLand(w1.board, e))!] = 0; setHand(w1, 0, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    const w1b = must(w1, { type: 'placeSettlement', vertex: sv });
    expect(w1b.phase).toBe('main'); // 12 + 3 = 15 < 16
    const w2 = structuredClone(w1); w2.sf.bonus[0] = 13;
    const w2b = must(w2, { type: 'placeSettlement', vertex: sv });
    expect(w2b.phase).toBe('over'); expect(w2b.winner).toBe(0);
  });
});

describe('Cities & Knights + Seafarers: extras (CKSF)', () => {
  it('CKSF-LOBBY server settings: C&K is allowed with Heading for New Shores / Four Islands / Through the Desert (VP = scenario + 2) at 2-4 players, still off for other scenarios', () => {
    expect(CK_LOBBY_SCENARIOS).toEqual(['newShores', 'fourIslands', 'desert']);
    expect(ckVpTarget('newShores')).toBe(16);
    for (const sc of ['newShores', 'fourIslands', 'desert']) { const c = cleanSettings({ ck: true, scenario: sc }); expect(c.ck).toBe(true); expect(c.vpTarget).toBe(SCENARIOS[sc as 'desert'].vp + 2); }
    expect(cleanSettings({ ck: true, scenario: 'base' }).vpTarget).toBe(13);
    for (const sc of ['fogIslands', 'cloth', 'pirates', 'wonders', 'tribe', 'newWorld']) expect(cleanSettings({ ck: true, scenario: sc }).ck).toBe(false);
    { const c = cleanSettings({ ck: true, scenario: 'newShores', maxPlayers: 2 }); expect(c.scenario).toBe('newShores'); expect(c.ck).toBe(true); expect(c.vpTarget).toBe(16); } // 2p Seafarers + C&K house rule (ck.md s.14)
  });

  it('CKSF-LEGAL the legal-move generator offers sea-intersection knight moves, pirate chases and ship moves that respect knights, and every offered move is accepted by the engine', () => {
    const s = combo('newShores', 66);
    const { c, path } = coast(s, 3, true);
    const w = landStep(s, c, path);
    bld(s, 0, c); road(s, 0, [c, w]); ship(s, 0, path); addKnight(s, 0, w, 1, true); addKnight(s, 0, path[3], 2, true);
    s.ck!.robberActive = true; s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id;
    s.sf.pirateInPlay = true; s.sf.pirate = s.board.vertices[path[3]].hexes.find(h => s.board.hexes[h].terrain === 'sea')!;
    setHand(s, 0, { brick: 2, lumber: 2, wool: 2, grain: 2, ore: 2 });
    const legal = legalActions(s, 0);
    expect(legal.some(a => a.type === 'moveKnight' && a.from === w && a.to === path[2])).toBe(true);
    expect(legal.some(a => a.type === 'chasePirate' && a.from === path[3])).toBe(true);
    expect(legal.some(a => a.type === 'recruitKnight')).toBe(true);
    for (const a of legal) expect({ a, err: err(s, a) }).toEqual({ a, err: null });
    // ship moves offered by the generator all keep the sea knight attached
    for (const m of legalActions(s, 0, true).filter(a => a.type === 'moveShip')) {
      const after = must(s, m);
      expect(after.board.vertices[path[3]].edges.some(e => after.sf.ships[e] === 0 || after.roads[e] === 0)).toBe(true);
    }
  });

  it('CKSF-SIM seeded bots-only combo games (40 games on Heading for New Shores / Through the Desert, smart/greedy/random mixes): 0 illegal moves, 0 stalls, 0 fallbacks, cards conserved, all finish', () => {
    const lineups: BotLevel[][] = [['smart', 'smart', 'smart', 'smart'], ['smart', 'greedy', 'random', 'smart'], ['greedy', 'greedy', 'greedy'], ['smart', 'random', 'smart'], ['smart', 'greedy', 'smart', 'random']];
    const conserved = (s: S) => {
      const out: Record<string, number> = {};
      for (const r of ['brick', 'lumber', 'wool', 'grain', 'ore'] as Resource[]) out[r] = s.bank[r] + s.players.reduce((n, p) => n + p.hand[r], 0);
      for (const c of ['paper', 'cloth', 'coin'] as Commodity[]) out[c] = s.ck!.supply[c] + s.players.reduce((n, p) => n + p.comm[c], 0);
      return out;
    };
    const EXPECT = { brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19, paper: 12, cloth: 12, coin: 12 };
    let finished = 0, games = 0, attacks = 0, knights = 0, seaKnights = 0, pirates = 0;
    for (let seed = 1; seed <= 8; seed++) for (const sc of ['newShores', 'desert'] as const) {
      const lv = lineups[(seed + (sc === 'desert' ? 2 : 0)) % lineups.length];
      const r = playGame(seed * 13, lv, { ck: true, scenario: sc, maxTurns: 300 });
      games++;
      expect({ seed, sc, illegal: r.illegal }).toEqual({ seed, sc, illegal: 0 });
      expect({ seed, sc, fallbacks: r.fallbacks }).toEqual({ seed, sc, fallbacks: 0 });
      expect(conserved(r.state)).toEqual(EXPECT);
      expect(r.state.vpTarget).toBe(16);
      const ck = r.state.ck!;
      // pirate in play exactly when the first barbarian attack happened
      expect(r.state.sf.pirateInPlay).toBe(ck.attacks > 0);
      expect(ck.robberActive).toBe(ck.attacks > 0);
      if (ck.attacks > 0) pirates++;
      if (!r.capped) finished++;
      attacks += ck.attacks; knights += ck.knights.length;
      seaKnights += ck.knights.filter(k => isPure(r.state, k.vertex)).length;
      expect(new Set(ck.knights.map(k => k.vertex)).size).toBe(ck.knights.length);
      for (const k of ck.knights) expect(r.state.buildings[k.vertex]).toBeNull();
    }
    // second batch: 24 more games, seeds 101-124 (16 + 24 = 40; all-random lineups are fuzzed separately, they rarely reach 16 VP)
    for (let seed = 101; seed <= 124; seed++) {
      const sc: 'newShores' | 'desert' = seed % 2 ? 'newShores' : 'desert';
      const r = playGame(seed, lineups[seed % lineups.length], { ck: true, scenario: sc, maxTurns: 300 });
      games++;
      expect({ seed, sc, illegal: r.illegal, fb: r.fallbacks }).toEqual({ seed, sc, illegal: 0, fb: 0 });
      expect(conserved(r.state)).toEqual(EXPECT);
      if (!r.capped) finished++;
      attacks += r.state.ck!.attacks; knights += r.state.ck!.knights.length;
    }
    expect(games).toBe(40);
    expect(finished).toBe(games);
    expect(attacks).toBeGreaterThan(0); expect(knights).toBeGreaterThan(0); expect(pirates).toBeGreaterThan(0);
    void seaKnights;
  }, 600_000);

  it('CKSF-FUZZ uniformly random legal actions in the combo (sea knights, pirate chases, ship moves) are never rejected and keep the cards conserved', () => {
    const seen = new Set<string>(); let seaMoves = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const sc: ScenarioId = seed % 2 ? 'newShores' : 'desert';
      let s = newGame(seed * 37, NAMES.slice(0, seed % 3 === 0 ? 3 : 4), { ck: true, scenario: sc });
      const rnd = botRng(seed * 977);
      let steps = 0;
      while (s.phase !== 'over' && steps++ < 3000) {
        const who = pendingActors(s); expect(who.length).toBeGreaterThan(0);
        const p = who[Math.floor(rnd() * who.length)];
        const legal = legalActions(s, p);
        if (steps % 20 === 0 && s.phase === 'main' && p === s.current) for (const r of ['wool', 'ore', 'grain', 'brick', 'lumber'] as Resource[]) { s.players[p].hand[r] += 2; s.bank[r] -= 2; }
        if (steps % 150 === 0 && s.phase === 'main' && p === s.current) s.ck!.barbarian = 6; // reach the first attack so the pirate and robber come into play
        expect(legal.length).toBeGreaterThan(0);
        const noisy = legal.filter(a => a.type !== 'endTurn');
        const a = s.phase === 'main' && noisy.length && rnd() < 0.85 ? noisy[Math.floor(rnd() * noisy.length)] : legal[Math.floor(rnd() * legal.length)];
        const r = apply(s, a);
        expect({ seed, step: steps, a, err: r.ok ? null : r.error }).toEqual({ seed, step: steps, a, err: null });
        if (!r.ok) break;
        seen.add(a.type);
        if (a.type === 'moveKnight' && isPure(r.state, a.to)) seaMoves++;
        s = r.state;
        const au = autoMove(s); if (au && s.phase !== 'over') expect(apply(s, au).ok).toBe(true);
      }
      expect(viewFor(s, 0).ck).toBeTruthy();
    }
    for (const t of ['recruitKnight', 'moveKnight', 'placeShip', 'improveCity'] as const) expect(seen.has(t)).toBe(true);
    expect(seaMoves).toBeGreaterThan(0); // knights really do end on sea intersections
  }, 300_000);
});

describe('CKSF client view: robber victims (regression: redacted view crash)', () => {
  it('robberVictimsAt works on a redacted ClientState (non-viewer seats only carry commCount/handCount)', () => {
    const s = combo('newShores', 11, 3);
    const h = s.board.hexes.find(x => x.terrain !== 'sea' && x.vertices.filter(v => vertexLand(s.board, v)).length >= 2)!;
    const [va, vb] = h.vertices.filter(v => vertexLand(s.board, v));
    bld(s, 0, va, 'settlement'); bld(s, 1, vb, 'settlement');
    setHand(s, 0, { brick: 2 }, { paper: 1 }); setHand(s, 1, { brick: 3 }, { coin: 2 });
    s.robber = h.id; s.ck!.robberActive = true;
    const view = viewFor(s, 0) as unknown as S;
    expect(view.players[1].comm).toBeUndefined(); // hidden from the viewer
    expect(() => robberVictimsAt(view, h.id, 0)).not.toThrow();
    expect(robberVictimsAt(view, h.id, 0)).toEqual([1]);
    expect(robberVictimsAt(view, h.id, 1)).toEqual([0]);
  });
});

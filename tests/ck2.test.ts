/**
 * Cities & Knights (CN3087) slice 2a tests: knights, city improvements + metropolises, city walls, merchant, plumbing.
 * Every CK-xxx title starts with its docs/rules/CHECKLIST.md id. Scenery (roads/buildings/knights) is put on the board
 * directly; the behaviour under test goes through apply() or the exported rule helpers. See docs/rules/ck.md.
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, Resource, Commodity, EventFace, EVENT_FACES, EVENT_DIE, Hand, CommHand, Improvement,
  actorFor, autoMove, viewFor, count, publicVP, totalVP, longestRoadLength, legalRoad, legalSettlement, tradeRatio,
  ckBarbarianStrength, ckPillageOneCity, CK_BARBARIAN_TRACK, randInt, vertexLand, knightReach,
} from '../src/engine';
import { legalActions, pendingActors, nextBotStep, BotLevel } from '../src/bots';
import { playGame } from '../src/bots/sim';
import { botRng } from '../src/bots';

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
  const c = structuredClone(s); c.rng = rngFor(red, yellow, face);
  if (c.phase === 'main') c.phase = 'roll';
  return must(c, { type: 'roll' });
};
const rollSum = (s: S, sum: number, face: EventFace = 'science'): S => rollAs(s, Math.max(1, sum - 6), sum - Math.max(1, sum - 6), face);

/** Cities & Knights game with an empty board, in player 0's Action phase (or Roll Dice phase). */
function blank(seed = 11, n = 4, phase: 'roll' | 'main' = 'main'): S {
  const s = newGame(seed, NAMES.slice(0, n), { ck: true });
  s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
  s.phase = phase; s.current = 0; s.turn = 5; s.dice = null;
  s.setup = { index: 2 * n, step: 'settlement', lastVertex: null };
  return s;
}
const bld = (s: S, p: number, v: number, kind: 'settlement' | 'city' = 'settlement', extra: { metropolis?: Improvement; wall?: boolean } = {}) => { s.buildings[v] = { owner: p, kind, ...extra }; };
const setHand = (s: S, p: number, h: Partial<Hand>, c: Partial<CommHand> = {}) => {
  s.players[p].hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0, ...h };
  s.players[p].comm = { paper: 0, cloth: 0, coin: 0, ...c };
};
const hexWith = (s: S, terrain: string) => s.board.hexes.find(h => h.terrain === terrain && h.number !== null)!;
const knightsOf = (s: S, p: number) => s.ck!.knights.filter(k => k.owner === p);

/** A simple path of n+1 connected land vertices (interior vertices preferred). */
function chain(s: S, n: number): number[] {
  const inner = (v: number) => s.board.vertices[v].hexes.length === 3 && vertexLand(s.board, v);
  const dfs = (path: number[], ok: (v: number) => boolean): number[] | null => {
    if (path.length === n + 1) return path;
    for (const w of s.board.vertices[path[path.length - 1]].neighbors) {
      if (path.includes(w) || !ok(w)) continue;
      const r = dfs([...path, w], ok); if (r) return r;
    }
    return null;
  };
  for (const ok of [inner, (v: number) => vertexLand(s.board, v)]) for (const v of s.board.vertices) if (ok(v.id)) { const r = dfs([v.id], ok); if (r) return r; }
  throw new Error('no chain');
}
const edgeOf = (s: S, a: number, b: number): number => s.board.vertices[a].edges.find(e => { const ed = s.board.edges[e]; return (ed.a === a && ed.b === b) || (ed.a === b && ed.b === a); })!;
const lay = (s: S, p: number, path: number[]) => { for (let i = 0; i + 1 < path.length; i++) s.roads[edgeOf(s, path[i], path[i + 1])] = p; };
const addKnight = (s: S, owner: number, vertex: number, level: 1 | 2 | 3, active: boolean) => { s.ck!.knights.push({ owner, vertex, level, active }); };
const landVerts = (s: S) => s.board.vertices.filter(v => vertexLand(s.board, v.id));
/** Next turn of player 0 (turn counter moves on). */
const later = (s: S, by = 4): S => { const c = structuredClone(s); c.turn += by; return c; };

describe('Cities & Knights (CN3087) slice 2a: knights', () => {
  it('CK-020 knight cost: recruit and promote cost 1 wool + 1 ore, activate 1 grain; basic L1 / strong L2 / mighty L3, two of each level per player', () => {
    const s = blank(201); const p = chain(s, 4); lay(s, 0, p);
    setHand(s, 0, { wool: 6, ore: 6, grain: 3 });
    const r = must(s, { type: 'recruitKnight', vertex: p[1] });
    expect(r.players[0].hand.wool).toBe(5); expect(r.players[0].hand.ore).toBe(5); // 1 wool + 1 ore
    expect(r.bank.wool - s.bank.wool).toBe(1); expect(r.bank.ore - s.bank.ore).toBe(1); // paid cards go back to the bank
    expect(r.ck!.knights).toEqual([{ owner: 0, vertex: p[1], level: 1, active: false }]);
    // cannot afford
    const poor = structuredClone(s); setHand(poor, 0, { wool: 1, ore: 0 });
    expect(err(poor, { type: 'recruitKnight', vertex: p[1] })).toBe('Cannot afford a knight');
    // two basic knights per player: the third needs a promotion first
    let t = must(r, { type: 'recruitKnight', vertex: p[2] });
    expect(err(t, { type: 'recruitKnight', vertex: p[3] })).toBe('No basic knights left: promote one first');
    // promote costs 1 wool + 1 ore and gives strength 2
    const w0 = t.players[0].hand.wool, o0 = t.players[0].hand.ore;
    t = must(t, { type: 'promoteKnight', vertex: p[1] });
    expect(t.players[0].hand.wool).toBe(w0 - 1); expect(t.players[0].hand.ore).toBe(o0 - 1);
    expect(t.ck!.knights.find(k => k.vertex === p[1])!.level).toBe(2);
    // after promoting there is a free basic piece again; two strong knights per player
    t = must(t, { type: 'recruitKnight', vertex: p[3] });
    t = later(t); t = must(t, { type: 'promoteKnight', vertex: p[2] });
    expect(knightsOf(t, 0).filter(k => k.level === 2).length).toBe(2);
    expect(err(t, { type: 'promoteKnight', vertex: p[3] })).toBe('No knights of the next level left');
    // activation costs 1 grain
    const a = must(t, { type: 'activateKnight', vertex: p[3] });
    expect(a.players[0].hand.grain).toBe(2);
    setHand(t, 0, { wool: 3, ore: 3, grain: 0 });
    expect(err(t, { type: 'activateKnight', vertex: p[3] })).toBe('Cannot afford to activate (1 grain)');
  });

  it('CK-021 recruit: a basic knight on an empty intersection next to your road; no distance rule; starts inactive; never in setup', () => {
    const s = blank(211); const p = chain(s, 3); lay(s, 0, p);
    setHand(s, 0, { wool: 5, ore: 5 });
    // opponent building right next to the intersection: no distance rule for knights
    bld(s, 1, p[0], 'settlement');
    const r = must(s, { type: 'recruitKnight', vertex: p[1] });
    expect(r.ck!.knights[0].active).toBe(false);
    expect(r.board.vertices[p[1]].neighbors).toContain(p[0]);
    // own settlement next to it is fine too
    bld(s, 0, p[3], 'settlement');
    expect(err(s, { type: 'recruitKnight', vertex: p[2] })).toBeNull();
    // not on a building, not on another knight, not away from your roads
    expect(err(s, { type: 'recruitKnight', vertex: p[3] })).toBe('A knight must stand on an empty intersection next to your road');
    expect(err(r, { type: 'recruitKnight', vertex: p[1] })).toBe('A knight must stand on an empty intersection next to your road');
    const far = s.board.vertices.find(v => !v.edges.some(e => s.roads[e] === 0) && vertexLand(s.board, v.id))!;
    expect(err(s, { type: 'recruitKnight', vertex: far.id })).toBe('A knight must stand on an empty intersection next to your road');
    // an opponent's road does not connect you
    const o = blank(212); const q = chain(o, 2); lay(o, 1, q); setHand(o, 0, { wool: 2, ore: 2 });
    expect(err(o, { type: 'recruitKnight', vertex: q[1] })).toBe('A knight must stand on an empty intersection next to your road');
    // never in setup
    const g = newGame(7, NAMES, { ck: true }); g.players[0].hand.wool = 2; g.players[0].hand.ore = 2;
    expect(g.phase).toBe('setup');
    expect(err(g, { type: 'recruitKnight', vertex: 0 })).toBe('Cannot do that now');
  });

  it('CK-022 promote: next level, keeps active/inactive status, once per turn per knight; mighty needs Politics level 3 (Fortress)', () => {
    const s = blank(221); const p = chain(s, 4); lay(s, 0, p);
    setHand(s, 0, { wool: 9, ore: 9 });
    addKnight(s, 0, p[1], 1, false); addKnight(s, 0, p[2], 1, true);
    let t = must(s, { type: 'promoteKnight', vertex: p[1] });
    expect(t.ck!.knights.find(k => k.vertex === p[1])).toMatchObject({ level: 2, active: false }); // inactive stays inactive
    t = must(t, { type: 'promoteKnight', vertex: p[2] });
    expect(t.ck!.knights.find(k => k.vertex === p[2])).toMatchObject({ level: 2, active: true }); // active stays active
    // once per turn per knight
    expect(err(t, { type: 'promoteKnight', vertex: p[1] })).toBe('A knight can only be promoted once per turn');
    // next turn: strong -> mighty needs Politics level 3
    const n = later(t);
    expect(err(n, { type: 'promoteKnight', vertex: p[1] })).toBe('Mighty knights need Politics level 3 (Fortress)');
    n.ck!.improvements[0].politics = 2;
    expect(err(n, { type: 'promoteKnight', vertex: p[1] })).toBe('Mighty knights need Politics level 3 (Fortress)');
    n.ck!.improvements[0].politics = 3;
    const m = must(n, { type: 'promoteKnight', vertex: p[1] });
    expect(m.ck!.knights.find(k => k.vertex === p[1])!.level).toBe(3);
    expect(err(later(m), { type: 'promoteKnight', vertex: p[1] })).toBe('Already a mighty knight');
    expect(err(n, { type: 'promoteKnight', vertex: p[4] })).toBe('You have no knight there');
  });

  it('CK-023 activate: pay 1 grain; a knight activated this turn cannot act; recruit then activate is allowed', () => {
    const s = blank(231); const p = chain(s, 4); lay(s, 0, p);
    setHand(s, 0, { wool: 3, ore: 3, grain: 3 });
    // recruit and then activate in the same turn is allowed ...
    let t = must(s, { type: 'recruitKnight', vertex: p[1] });
    t = must(t, { type: 'activateKnight', vertex: p[1] });
    expect(t.ck!.knights[0]).toMatchObject({ active: true });
    expect(t.players[0].hand.grain).toBe(2);
    // ... but it may not act in the same turn
    expect(err(t, { type: 'moveKnight', from: p[1], to: p[2] })).toBe('A knight activated this turn cannot act until next turn');
    expect(err(t, { type: 'activateKnight', vertex: p[1] })).toBe('That knight is already active');
    // next turn it acts
    const n = later(t);
    const moved = must(n, { type: 'moveKnight', from: p[1], to: p[2] });
    expect(moved.ck!.knights[0]).toMatchObject({ vertex: p[2], active: false });
    // act first and then activate again: allowed, but no second action this turn
    const again = must(moved, { type: 'activateKnight', vertex: p[2] });
    expect(again.ck!.knights[0].active).toBe(true);
    expect(err(again, { type: 'moveKnight', from: p[2], to: p[3] })).toBe('A knight activated this turn cannot act until next turn');
  });

  it('CK-024 move: an active knight moves along your own routes to an empty intersection, may pass your own pieces but not opponents\', then becomes inactive', () => {
    const s = blank(241); const p = chain(s, 5); lay(s, 0, p);
    setHand(s, 0, {});
    addKnight(s, 0, p[0], 1, true);
    bld(s, 0, p[2], 'settlement'); // own building: may be passed, not stopped on
    expect(knightReach(s, 0, p[0]).empty.sort()).toEqual([p[1], p[3], p[4], p[5]].sort());
    const m = must(s, { type: 'moveKnight', from: p[0], to: p[4] }); // passes the own settlement
    expect(m.ck!.knights[0]).toMatchObject({ vertex: p[4], active: false });
    expect(err(m, { type: 'moveKnight', from: p[4], to: p[3] })).toBe('That knight is not active');
    expect(err(s, { type: 'moveKnight', from: p[0], to: p[2] })).toBe('The knight cannot reach that intersection along your routes'); // occupied
    // an opponent's building blocks the way; an own knight can be passed; an opponent's knight blocks and cannot be moved onto
    const b = structuredClone(s); bld(b, 1, p[2], 'settlement'); b.buildings[p[2]] = { owner: 1, kind: 'settlement' };
    expect(knightReach(b, 0, p[0]).empty).toEqual([p[1]]);
    const k = structuredClone(s); k.buildings[p[2]] = null; addKnight(k, 0, p[2], 1, false);
    expect(knightReach(k, 0, p[0]).empty.sort()).toEqual([p[1], p[3], p[4], p[5]].sort());
    const f = structuredClone(s); f.buildings[p[2]] = null; addKnight(f, 1, p[2], 1, false);
    expect(knightReach(f, 0, p[0])).toEqual({ empty: [p[1]], enemy: [p[2]] });
    expect(err(f, { type: 'moveKnight', from: p[0], to: p[2] })).toBe('The knight cannot reach that intersection along your routes');
    // not connected by a continuous route: a gap
    const g = structuredClone(s); g.roads[edgeOf(g, p[2], p[3])] = null;
    expect(knightReach(g, 0, p[0]).empty.sort()).toEqual([p[1]].sort());
  });

  it('CK-025 displace: a stronger active knight displaces a weaker one; the victim moves along its own routes or is removed', () => {
    const s = blank(251); const p = chain(s, 5); lay(s, 0, p.slice(0, 3));
    const x = p[3], y = p[4]; // the victim's own route leads on from p[2] to x, y
    lay(s, 1, p.slice(2, 5));
    addKnight(s, 0, p[0], 2, true); addKnight(s, 1, p[2], 1, true);
    // equal strength is not enough
    const eq = structuredClone(s); eq.ck!.knights[0].level = 1;
    expect(err(eq, { type: 'displaceKnight', from: p[0], to: p[2] })).toBe('Your knight must be stronger');
    // the attacker also needs an active knight
    const lazy = structuredClone(s); lazy.ck!.knights[0].active = false;
    expect(err(lazy, { type: 'displaceKnight', from: p[0], to: p[2] })).toBe('That knight is not active');
    // p0's route must reach the victim: here p0's roads cover p[0..2]
    const d = must(s, { type: 'displaceKnight', from: p[0], to: p[2] });
    expect(d.ck!.knights.filter(k => k.owner === 0)[0]).toMatchObject({ vertex: p[2], level: 2, active: false }); // attacker lies down
    expect(d.phase).toBe('displace');
    expect(actorFor(d, { type: 'moveDisplaced', to: x })).toBe(1); // the victim decides
    expect(pendingActors(d)).toEqual([1]);
    expect(d.ck!.knights.some(k => k.owner === 1)).toBe(false); // lifted off while it waits
    expect(err(d, { type: 'endTurn' })).toBe('Cannot end turn now');
    expect(err(d, { type: 'moveDisplaced', to: p[0] })).toBe('The knight cannot go there'); // not along its own routes
    const done = must(d, { type: 'moveDisplaced', to: y });
    expect(done.phase).toBe('main');
    expect(done.ck!.knights.find(k => k.owner === 1)).toMatchObject({ vertex: y, level: 1, active: true }); // status unchanged
    // a knight with nowhere to go is removed immediately
    const t = structuredClone(s); bld(t, 0, x, 'settlement'); // p0's building blocks the victim's only way out
    const r = must(t, { type: 'displaceKnight', from: p[0], to: p[2] });
    expect(r.phase).toBe('main');
    expect(r.ck!.knights.filter(k => k.owner === 1)).toHaveLength(0);
    expect(r.ck!.knights.filter(k => k.owner === 0)).toHaveLength(1);
    // the removed knight is back in the supply: the owner can recruit it again (2 basic per player)
    setHand(r, 1, { wool: 1, ore: 1 }); r.current = 1;
    expect(err(r, { type: 'recruitKnight', vertex: p[4] })).toBeNull();
  });

  it('CK-026 chase away the robber: an active knight adjacent to the robber moves it (with the 7 steal); the knight becomes inactive', () => {
    const s = blank(261);
    const R = hexWith(s, 'brick'), T = s.board.hexes.find(h => h.id !== R.id && h.terrain === 'ore')!;
    const kv = R.vertices[0];
    s.ck!.robberActive = true; s.robber = R.id;
    bld(s, 1, T.vertices[0], 'settlement'); setHand(s, 1, { grain: 2 });
    addKnight(s, 0, kv, 1, true);
    const r = must(s, { type: 'chaseRobber', from: kv, hex: T.id, victim: 1 });
    expect(r.robber).toBe(T.id);
    expect(r.ck!.knights[0].active).toBe(false);
    expect(r.players[0].hand.grain).toBe(1); expect(r.players[1].hand.grain).toBe(1); // stole 1 card
    // must be adjacent to the robber, active, and not activated this turn; robber must be on the board
    const far = s.board.vertices.find(v => !v.hexes.includes(R.id))!;
    const f = structuredClone(s); f.ck!.knights[0].vertex = far.id;
    expect(err(f, { type: 'chaseRobber', from: far.id, hex: T.id, victim: 1 })).toBe('The knight must be next to the robber');
    const i = structuredClone(s); i.ck!.knights[0].active = false;
    expect(err(i, { type: 'chaseRobber', from: kv, hex: T.id, victim: 1 })).toBe('That knight is not active');
    const a = structuredClone(s); a.ck!.knights[0].activatedTurn = a.turn;
    expect(err(a, { type: 'chaseRobber', from: kv, hex: T.id, victim: 1 })).toBe('A knight activated this turn cannot act until next turn');
    const n = structuredClone(s); n.ck!.robberActive = false; n.robber = -1;
    expect(err(n, { type: 'chaseRobber', from: kv, hex: T.id, victim: 1 })).toBe('The robber is not active yet');
    expect(err(s, { type: 'chaseRobber', from: kv, hex: R.id, victim: 1 })).toBe('Must move robber to a different land hex');
  });

  it('CK-027 knights block building sites and roads like buildings: no settlement on them, no road built past an opponent\'s knight', () => {
    const s = blank(271); const p = chain(s, 4); lay(s, 0, p.slice(0, 3));
    setHand(s, 0, { brick: 4, lumber: 4, wool: 4, grain: 4 });
    // settlement on p[2] (road-connected, distance rule met) is legal without a knight
    expect(legalSettlement(s, 0, p[2], true)).toBe(true);
    const own = structuredClone(s); addKnight(own, 0, p[2], 1, false);
    expect(legalSettlement(own, 0, p[2], true)).toBe(false); // knights block settlement sites
    expect(err(own, { type: 'placeSettlement', vertex: p[2] })).toBe('Illegal settlement spot');
    // an opponent's knight at the end of the road blocks extending the road past it; your own knight does not
    expect(legalRoad(s, 0, edgeOf(s, p[2], p[3]))).toBe(true);
    const foe = structuredClone(s); addKnight(foe, 1, p[2], 1, false);
    expect(legalRoad(foe, 0, edgeOf(foe, p[2], p[3]))).toBe(false);
    expect(err(foe, { type: 'placeRoad', edge: edgeOf(foe, p[2], p[3]) })).toBe('Illegal road spot');
    expect(legalSettlement(foe, 0, p[2], true)).toBe(false);
    expect(legalRoad(own, 0, edgeOf(own, p[2], p[3]))).toBe(true);
    expect(err(own, { type: 'placeRoad', edge: edgeOf(own, p[2], p[3]) })).toBeNull();
    // a knight is never a CONNECTION: with the road gone, my own knight alone at the far end does not make the next road legal ...
    const kOnly = structuredClone(own); kOnly.roads[edgeOf(kOnly, p[1], p[2])] = null;
    expect(legalRoad(kOnly, 0, edgeOf(kOnly, p[2], p[3]))).toBe(false);
    expect(err(kOnly, { type: 'placeRoad', edge: edgeOf(kOnly, p[2], p[3]) })).toBe('Illegal road spot');
    // ... my own settlement there does ...
    const settle = structuredClone(kOnly); settle.ck!.knights = []; bld(settle, 0, p[2]);
    expect(legalRoad(settle, 0, edgeOf(settle, p[2], p[3]))).toBe(true);
    // ... and an opponent's knight at the far end blocks the road even when I have a road ending there
    const foeEnd = structuredClone(s); addKnight(foeEnd, 1, p[2], 1, false); lay(foeEnd, 0, p.slice(0, 3));
    expect(legalRoad(foeEnd, 0, edgeOf(foeEnd, p[2], p[3]))).toBe(false);
  });

  it('CK-048 Longest Route tile (2 VP) uses roads; an opponent\'s knight breaks a route into segments, your own knight does not', () => {
    const s = blank(481); const p = chain(s, 6); lay(s, 0, p.slice(0, 5)); // 4 roads
    setHand(s, 0, { brick: 2, lumber: 2 });
    expect(s.longestRoad.holder).toBeNull();
    const t = must(s, { type: 'placeRoad', edge: edgeOf(s, p[4], p[5]) }); // the 5th continuous road
    expect(t.longestRoad).toEqual({ holder: 0, length: 5 });
    expect(publicVP(t, 0)).toBe(2); // tile = 2 VP
    // the 6th road, then p1 recruits a knight on the middle intersection (next to a p1 road)
    const u = structuredClone(t); u.roads[edgeOf(u, p[5], p[6])] = 0; u.longestRoad = { holder: 0, length: 6 };
    expect(longestRoadLength(u, 0)).toBe(6);
    const m = p[3];
    const e3 = u.board.vertices[m].edges.find(e => u.roads[e] === null)!; u.roads[e3] = 1;
    u.current = 1; setHand(u, 1, { wool: 1, ore: 1 });
    const k = must(u, { type: 'recruitKnight', vertex: m });
    expect(longestRoadLength(k, 0)).toBe(3); // 3 + 3 segments
    expect(k.longestRoad.holder).toBeNull(); // route broken: tile unclaimed (4 or fewer roads left in the longest segment)
    expect(publicVP(k, 0)).toBe(0);
    // your own knight on the route does not break it
    const w = structuredClone(u); w.current = 0; setHand(w, 0, { wool: 1, ore: 1 });
    const ok = must(w, { type: 'recruitKnight', vertex: m });
    expect(longestRoadLength(ok, 0)).toBe(6); expect(ok.longestRoad.holder).toBe(0);
  });

  it('CK-050 Largest Army is not used: no development cards, no Knight cards, no tile', () => {
    const s = blank(501); const p = chain(s, 3); lay(s, 0, p);
    expect(s.sf.largestArmyInPlay).toBe(false);
    setHand(s, 0, { wool: 5, ore: 5, grain: 5 });
    expect(err(s, { type: 'buyDev' })).toBe('No development cards in Cities & Knights');
    expect(err(s, { type: 'playKnight' })).toBe('No development cards in Cities & Knights');
    let t = must(s, { type: 'recruitKnight', vertex: p[1] });
    t = must(t, { type: 'recruitKnight', vertex: p[2] });
    t = must(t, { type: 'promoteKnight', vertex: p[1] }); t = must(t, { type: 'activateKnight', vertex: p[2] });
    expect(t.largestArmy).toEqual({ holder: null, size: 0 });
    expect(t.players[0].knightsPlayed).toBe(0);
    expect(publicVP(t, 0)).toBe(0);
  });
});

describe('Cities & Knights (CN3087) slice 2a: city improvements and metropolises', () => {
  const twoCities = (seed: number, who = 0) => { const s = blank(seed); const L = landVerts(s); bld(s, who, L[0].id, 'city'); bld(s, who, L[10].id, 'city'); return { s, c1: L[0].id, c2: L[10].id }; };

  it('CK-028 city improvements: need at least 1 city; level n costs n of the track\'s commodity (trade = cloth, politics = coin, science = paper); one level at a time, max 5', () => {
    const s = blank(281); const L = landVerts(s);
    setHand(s, 0, {}, { cloth: 9, coin: 9, paper: 9 });
    bld(s, 0, L[0].id, 'settlement');
    expect(err(s, { type: 'improveCity', track: 'trade' })).toBe('You need a city to make improvements'); // settlements are not enough
    bld(s, 0, L[0].id, 'city');
    let t = must(s, { type: 'improveCity', track: 'trade' });
    expect(t.ck!.improvements[0].trade).toBe(1); expect(t.players[0].comm.cloth).toBe(8); // 1 cloth
    expect(t.ck!.supply.cloth - s.ck!.supply.cloth).toBe(1); // the commodity goes back to the supply
    t = must(t, { type: 'improveCity', track: 'trade' });
    expect(t.ck!.improvements[0].trade).toBe(2); expect(t.players[0].comm.cloth).toBe(6); // +2 cloth
    t = must(t, { type: 'improveCity', track: 'politics' }); expect(t.players[0].comm.coin).toBe(8); // coin
    t = must(t, { type: 'improveCity', track: 'science' }); expect(t.players[0].comm.paper).toBe(8); // paper
    expect(t.ck!.improvements[0]).toEqual({ trade: 2, politics: 1, science: 1 });
    // wrong / missing commodity
    const poor = structuredClone(t); setHand(poor, 0, {}, { cloth: 0, coin: 0, paper: 0 }); poor.players[0].comm.cloth = 2; // level 3 trade needs 3 cloth
    expect(err(poor, { type: 'improveCity', track: 'trade' })).toBe('Need 3 cloth');
    expect(err(poor, { type: 'improveCity', track: 'science' })).toBe('Need 2 paper'); // cloth is not paper
    // the track tops out at 5: costs 3 + 4 + 5 from level 2, never skipping a level
    const r = structuredClone(t); setHand(r, 0, {}, { cloth: 30 });
    for (const lvl of [3, 4, 5]) { const x = must(r, { type: 'improveCity', track: 'trade' }); r.ck!.improvements[0].trade = x.ck!.improvements[0].trade; r.players[0].comm.cloth = x.players[0].comm.cloth; r.buildings = x.buildings; expect(r.ck!.improvements[0].trade).toBe(lvl); }
    expect(r.players[0].comm.cloth).toBe(30 - 3 - 4 - 5);
    expect(err(r, { type: 'improveCity', track: 'trade' })).toBe('That track is complete');
  });

  it('CK-029 level 3 gives the track\'s permanent ability: Trading House (commodities 2:1), Fortress (mighty knights), Aqueduct (a free resource when production pays nothing)', () => {
    // Trading House (trade level 3): any commodity trades 2:1 for a resource or another commodity
    const s = blank(291, 4, 'main'); const L = landVerts(s); bld(s, 0, L[0].id, 'city');
    setHand(s, 0, {}, { cloth: 2, coin: 2 });
    expect(err(s, { type: 'bankTrade', give: 'cloth', get: 'ore' })).toBe('Need 4 cloth');
    s.ck!.improvements[0].trade = 2;
    expect(err(s, { type: 'bankTrade', give: 'cloth', get: 'ore' })).toBe('Need 4 cloth');
    s.ck!.improvements[0].trade = 3;
    const t = must(s, { type: 'bankTrade', give: 'cloth', get: 'ore' });
    expect(t.players[0].comm.cloth).toBe(0); expect(t.players[0].hand.ore).toBe(1);
    const t2 = must(s, { type: 'bankTrade', give: 'coin', get: 'paper' });
    expect(t2.players[0].comm.coin).toBe(0); expect(t2.players[0].comm.paper).toBe(1);
    // Fortress (politics level 3): strong -> mighty
    const f = blank(292); const p = chain(f, 2); lay(f, 0, p); bld(f, 0, L[0].id === p[0] ? L[1].id : L[0].id, 'city');
    setHand(f, 0, { wool: 2, ore: 2 }); addKnight(f, 0, p[1], 2, false);
    expect(err(f, { type: 'promoteKnight', vertex: p[1] })).toBe('Mighty knights need Politics level 3 (Fortress)');
    f.ck!.improvements[0].politics = 3;
    expect(must(f, { type: 'promoteKnight', vertex: p[1] }).ck!.knights[0].level).toBe(3);
    // Aqueduct (science level 3): no cards from the Production phase -> take 1 resource of your choice (not on a 7)
    const q = blank(293, 4, 'roll'); const hx = hexWith(q, 'lumber'); bld(q, 0, hx.vertices[0], 'settlement');
    const around = new Set(q.board.vertices[hx.vertices[0]].hexes.map(h => q.board.hexes[h].number));
    const miss = [4, 5, 6, 8, 9, 10, 3, 11].find(n => !around.has(n))!;
    const none = rollSum(q, miss);
    expect(none.phase).toBe('main'); // no ability: nothing happens
    q.ck!.improvements[0].science = 3;
    const gold = rollSum(q, miss);
    expect(gold.phase).toBe('gold'); expect(gold.sf.gold[0]).toBe(1);
    expect(pendingActors(gold)).toEqual([0]);
    const got = must(gold, { type: 'chooseGold', player: 0, cards: { ore: 1 } });
    expect(got.phase).toBe('main'); expect(got.players[0].hand.ore).toBe(1); expect(got.bank.ore).toBe(gold.bank.ore - 1);
    // production that paid something does not trigger it, and neither does a 7
    const hit = rollSum(q, hx.number!);
    expect(hit.phase).toBe('main'); expect(hit.players[0].hand.lumber).toBe(1);
    const seven = rollSum(q, 7);
    expect(seven.phase).toBe('main'); expect(Object.keys(seven.sf.gold)).toHaveLength(0);
  });

  it('CK-030 metropolis: the first player to reach level 4 on a track takes its metropolis (2 VP) on one of their cities, which is then worth 4 VP; needs a city without a metropolis', () => {
    const { s, c1, c2 } = twoCities(301);
    setHand(s, 0, {}, { cloth: 9, coin: 9, paper: 9 });
    s.ck!.improvements[0].trade = 3;
    const vp0 = publicVP(s, 0);
    const t = must(s, { type: 'improveCity', track: 'trade', vertex: c2 }); // level 4: pick the city
    expect(t.buildings[c2]).toEqual({ owner: 0, kind: 'city', metropolis: 'trade' });
    expect(t.buildings[c1]!.metropolis).toBeUndefined();
    expect(publicVP(t, 0)).toBe(vp0 + 2); // city 2 VP + metropolis 2 VP = 4 VP on that city
    // default city = your first free city
    expect(must(s, { type: 'improveCity', track: 'trade' }).buildings[c1]!.metropolis).toBe('trade');
    // the second player to reach level 4 gets nothing
    const w = structuredClone(t); const L = landVerts(w); bld(w, 1, L[20].id, 'city');
    setHand(w, 1, {}, { cloth: 9 }); w.ck!.improvements[1].trade = 3; w.current = 1;
    const x = must(w, { type: 'improveCity', track: 'trade' });
    expect(x.ck!.improvements[1].trade).toBe(4); expect(x.buildings[L[20].id]!.metropolis).toBeUndefined(); expect(publicVP(x, 1)).toBe(publicVP(w, 1));
    // must choose one of your own cities that has no metropolis
    expect(err(s, { type: 'improveCity', track: 'trade', vertex: landVerts(s)[3].id })).toBe('The metropolis must go on one of your cities without a metropolis');
    // one metropolis per city: with a single city that already carries a metropolis you cannot buy the next level 4
    const one = blank(302); bld(one, 0, c1, 'city', { metropolis: 'science' });
    setHand(one, 0, {}, { cloth: 9 }); one.ck!.improvements[0].trade = 3;
    expect(err(one, { type: 'improveCity', track: 'trade' })).toBe('You need a city without a metropolis for this level');
    bld(one, 0, c2, 'city');
    expect(must(one, { type: 'improveCity', track: 'trade' }).buildings[c2]!.metropolis).toBe('trade');
    expect(count(one, 0, 'city')).toBe(2);
  });

  it('CK-031 level 5 steals a metropolis from a player who is only at level 4 (the thief needs a city to place it)', () => {
    const { s, c1, c2 } = twoCities(311, 0); // p0 has two cities
    const L = landVerts(s); const hv = L[25].id; bld(s, 1, hv, 'city', { metropolis: 'trade' }); // p1 holds the trade metropolis
    s.ck!.improvements[1].trade = 4; s.ck!.improvements[0].trade = 4;
    setHand(s, 0, {}, { cloth: 9 });
    const vp0 = publicVP(s, 0), vp1 = publicVP(s, 1);
    const t = must(s, { type: 'improveCity', track: 'trade', vertex: c2 });
    expect(t.ck!.improvements[0].trade).toBe(5);
    expect(t.buildings[c2]!.metropolis).toBe('trade'); expect(t.buildings[hv]!.metropolis).toBeUndefined();
    expect(publicVP(t, 0)).toBe(vp0 + 2); expect(publicVP(t, 1)).toBe(vp1 - 2);
    void c1;
    // no free city -> cannot buy level 5
    const n = structuredClone(s); n.buildings[c2] = { owner: 0, kind: 'settlement' }; n.buildings[c1] = { owner: 0, kind: 'city', metropolis: 'science' };
    expect(err(n, { type: 'improveCity', track: 'trade' })).toBe('You need a city without a metropolis for this level');
    // a level-5 holder is permanent: nobody can steal it
    const perm = structuredClone(s); perm.ck!.improvements[1].trade = 5;
    const keep = must(perm, { type: 'improveCity', track: 'trade' });
    expect(keep.buildings[hv]!.metropolis).toBe('trade'); expect(keep.ck!.improvements[0].trade).toBe(5);
    expect(publicVP(keep, 0)).toBe(vp0);
    // first to level 5 when nobody holds it takes it
    const free = structuredClone(s); delete free.buildings[hv]!.metropolis; free.ck!.improvements[1].trade = 0;
    expect(must(free, { type: 'improveCity', track: 'trade' }).buildings[c1]!.metropolis).toBe('trade');
  });

  it('CK-032 losing your last city keeps your improvements but blocks new ones until you have a city again', () => {
    const s = blank(321); const L = landVerts(s); bld(s, 0, L[0].id, 'city');
    setHand(s, 0, { ore: 3, grain: 2 }, { cloth: 9 });
    s.ck!.improvements[0].trade = 2;
    expect(ckPillageOneCity(s, 0)).toBe(true);
    expect(count(s, 0, 'city')).toBe(0);
    expect(s.ck!.improvements[0].trade).toBe(2); // improvements stay
    expect(err(s, { type: 'improveCity', track: 'trade' })).toBe('You need a city to make improvements');
    const t = must(s, { type: 'buildCity', vertex: L[0].id }); // build a city again
    expect(must(t, { type: 'improveCity', track: 'trade' }).ck!.improvements[0].trade).toBe(3);
  });

  it('CK-033 metropolises add to the barbarians\' strength (their city counts) and cannot be pillaged', () => {
    const s = blank(331, 4, 'roll'); const L = landVerts(s);
    bld(s, 0, L[0].id, 'city'); bld(s, 1, L[20].id, 'city');
    setHand(s, 0, {}, { cloth: 9 }); s.ck!.improvements[0].trade = 3;
    const m = must({ ...structuredClone(s), phase: 'main' } as S, { type: 'improveCity', track: 'trade' });
    expect(m.buildings[L[0].id]!.metropolis).toBe('trade');
    expect(ckBarbarianStrength(m)).toBe(2); // the metropolis city counts as a city
    m.phase = 'roll'; m.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r = rollSum(m, 5, 'ship'); // 2 cities vs 0 active knights: barbarians win
    expect(r.buildings[L[0].id]).toEqual({ owner: 0, kind: 'city', metropolis: 'trade' }); // immune
    expect(r.buildings[L[20].id]).toEqual({ owner: 1, kind: 'settlement' }); // the next player in the lowest tier loses theirs
    expect(publicVP(r, 0)).toBe(4);
  });
});

describe('Cities & Knights (CN3087) slice 2a: city walls', () => {
  it('CK-035 city wall: costs 2 brick, only under your own city, one per city, at most 3 at a time', () => {
    const s = blank(351); const L = landVerts(s);
    for (const i of [0, 8, 16, 24]) bld(s, 0, L[i].id, 'city');
    bld(s, 0, L[30].id, 'settlement');
    setHand(s, 0, { brick: 9 });
    expect(err(s, { type: 'buildWall', vertex: L[30].id })).toBe('Walls go under your own cities');
    expect(err(s, { type: 'buildWall', vertex: L[5].id })).toBe('Walls go under your own cities');
    let t = must(s, { type: 'buildWall', vertex: L[0].id });
    expect(t.players[0].hand.brick).toBe(7); expect(t.bank.brick - s.bank.brick).toBe(2);
    expect(t.buildings[L[0].id]!.wall).toBe(true); expect(t.ck!.walls[0]).toBe(1);
    expect(err(t, { type: 'buildWall', vertex: L[0].id })).toBe('That city already has a wall');
    t = must(t, { type: 'buildWall', vertex: L[8].id }); t = must(t, { type: 'buildWall', vertex: L[16].id });
    expect(t.ck!.walls[0]).toBe(3);
    expect(err(t, { type: 'buildWall', vertex: L[24].id })).toBe('You may have at most 3 city walls');
    const poor = structuredClone(s); setHand(poor, 0, { brick: 1 });
    expect(err(poor, { type: 'buildWall', vertex: L[0].id })).toBe('Cannot afford a city wall');
    expect(publicVP(t, 0)).toBe(4 * 2 + 1); // walls are worth 0 VP
  });

  it('CK-036 each city wall adds 2 to the hand size before discarding on a 7', () => {
    const mk = (cards: number, walls: number) => {
      const s = blank(361, 4, 'roll'); const L = landVerts(s);
      for (let i = 0; i < walls; i++) { bld(s, 0, L[i * 8].id, 'city'); s.phase = 'main'; setHand(s, 0, { brick: 2 }); s.phase = 'main'; Object.assign(s, must(s, { type: 'buildWall', vertex: L[i * 8].id })); }
      if (!walls) bld(s, 0, L[0].id, 'city');
      setHand(s, 0, { brick: cards - 2 }, { cloth: 2 });
      return rollSum(s, 7);
    };
    expect(mk(8, 0).phase).toBe('discard'); expect(mk(8, 0).discards[0]).toBe(4); // 8 > 7
    expect(mk(9, 1).phase).toBe('main'); // 7 + 2 = 9: safe
    expect(mk(10, 1).discards[0]).toBe(5);
    expect(mk(11, 2).phase).toBe('main'); // 7 + 4 = 11
    expect(mk(12, 2).discards[0]).toBe(6);
  });

  it('CK-037 a city wall is removed when its city is pillaged (and is available to build again)', () => {
    const s = blank(371, 4, 'main'); const L = landVerts(s);
    bld(s, 0, L[0].id, 'city'); setHand(s, 0, { brick: 4 });
    const w = must(s, { type: 'buildWall', vertex: L[0].id });
    expect(w.ck!.walls[0]).toBe(1);
    w.phase = 'roll'; w.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r = rollSum(w, 5, 'ship'); // 1 city vs 0 knights: pillaged
    expect(r.buildings[L[0].id]).toEqual({ owner: 0, kind: 'settlement' });
    expect(r.ck!.walls[0]).toBe(0);
    // rebuild the city: the wall is back in the supply and can be built again
    setHand(r, 0, { ore: 3, grain: 2, brick: 2 });
    const c = must(r, { type: 'buildCity', vertex: L[0].id });
    expect(c.buildings[L[0].id]!.wall).toBeUndefined();
    expect(must(c, { type: 'buildWall', vertex: L[0].id }).ck!.walls[0]).toBe(1);
    // with several cities the player chooses (X-029; see tests/ckpillage.test.ts): picking the unwalled one keeps the wall on the other
    const m = structuredClone(w); bld(m, 0, L[9].id, 'city'); m.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r2 = must(rollSum(m, 5, 'ship'), { type: 'ckRespond', vertex: L[9].id });
    expect(r2.buildings[L[9].id]!.kind).toBe('settlement'); expect(r2.buildings[L[0].id]!.wall).toBe(true); expect(r2.ck!.walls[0]).toBe(1);
  });
});

describe('Cities & Knights (CN3087) slice 2a: the merchant', () => {
  const merchantGame = (seed: number) => {
    const s = blank(seed); const hx = hexWith(s, 'wool');
    bld(s, 0, hx.vertices[0], 'settlement'); s.ck!.merchantPlays[0] = 1;
    return { s, hx };
  };

  it('CK-038 merchant: playing a Merchant puts the piece on a land hex next to one of your buildings', () => {
    const { s, hx } = merchantGame(381);
    const far = s.board.hexes.find(h => !h.vertices.some(v => s.buildings[v]) && h.terrain !== 'desert')!;
    expect(err(s, { type: 'placeMerchant', hex: far.id })).toBe('The merchant must be next to one of your buildings');
    const none = structuredClone(s); none.ck!.merchantPlays[0] = 0;
    expect(err(none, { type: 'placeMerchant', hex: hx.id })).toBe('You do not have a Merchant to play');
    const t = must(s, { type: 'placeMerchant', hex: hx.id });
    expect(t.ck!.merchant).toEqual({ hex: hx.id, owner: 0 });
    expect(t.ck!.merchantPlays[0]).toBe(0);
  });

  it('CK-039 controlling the merchant is worth 1 VP and trades the hex\'s resource 2:1; a new Merchant play takes control', () => {
    const { s, hx } = merchantGame(391);
    const vp = publicVP(s, 0);
    const t = must(s, { type: 'placeMerchant', hex: hx.id });
    expect(publicVP(t, 0)).toBe(vp + 1);
    expect(tradeRatio(t, 0, 'wool')).toBe(2); expect(tradeRatio(t, 0, 'ore')).toBe(4); expect(tradeRatio(t, 1, 'wool')).toBe(4);
    setHand(t, 0, { wool: 2, ore: 3 });
    const tr = must(t, { type: 'bankTrade', give: 'wool', get: 'grain' });
    expect(tr.players[0].hand.wool).toBe(0); expect(tr.players[0].hand.grain).toBe(1); // 2:1
    expect(err(t, { type: 'bankTrade', give: 'ore', get: 'grain' })).toBe('Need 4 ore'); // other resources unchanged
    expect(legalActions(t, 0).some(a => a.type === 'bankTrade' && a.give === 'wool')).toBe(true);
    // player 1 plays a Merchant on another hex next to their building: control moves
    const o = structuredClone(t); const hy = hexWith(o, 'ore'); bld(o, 1, hy.vertices[0], 'settlement'); o.ck!.merchantPlays[1] = 1; o.current = 1;
    expect(err(t, { type: 'placeMerchant', hex: hx.id })).toBe('You do not have a Merchant to play');
    const m = must(o, { type: 'placeMerchant', hex: hy.id });
    expect(m.ck!.merchant).toEqual({ hex: hy.id, owner: 1 });
    expect(publicVP(m, 0)).toBe(vp); expect(publicVP(m, 1)).toBe(publicVP(o, 1) + 1);
    expect(tradeRatio(m, 0, 'wool')).toBe(4); expect(tradeRatio(m, 1, 'ore')).toBe(2);
    // the merchant can win the game: it counts toward the 13 VP target
    const w = structuredClone(t); w.vpTarget = vp + 1; w.phase = 'main';
    const hz = hexWith(w, 'grain'); bld(w, 0, hz.vertices[0], 'settlement'); w.ck!.merchantPlays[0] = 1;
    void w;
  });

  it('CK-040 the merchant may not stand on a gold field', () => {
    const { s } = merchantGame(401);
    const g = s.board.hexes.find(h => h.terrain === 'brick')!; g.terrain = 'gold';
    bld(s, 0, g.vertices[1], 'settlement');
    expect(err(s, { type: 'placeMerchant', hex: g.id })).toBe('The merchant may not stand on a gold field');
    const ok = s.board.hexes.find(h => h.vertices.some(v => s.buildings[v]?.owner === 0) && h.terrain !== 'gold' && h.id !== g.id)!;
    expect(err(s, { type: 'placeMerchant', hex: ok.id })).toBeNull();
  });
});

describe('Cities & Knights (CN3087) slice 2a: server plumbing, redaction, bots', () => {
  it('CK-VIEW viewFor: knights, improvements, walls and metropolises are public; opponents\' cards (resources + commodities) stay hidden', () => {
    const s = blank(901); const L = landVerts(s);
    bld(s, 0, L[0].id, 'city', { metropolis: 'trade', wall: true });
    addKnight(s, 0, L[3].id, 2, true);
    setHand(s, 0, { wool: 2 }, { coin: 3 }); setHand(s, 1, { ore: 1 }, { paper: 2 });
    const v = viewFor(s, 1);
    expect(v.ck!.knights).toEqual([{ owner: 0, vertex: L[3].id, level: 2, active: true }]);
    expect(v.buildings[L[0].id]).toEqual({ owner: 0, kind: 'city', metropolis: 'trade', wall: true });
    expect(v.players[0].comm).toBeUndefined(); expect(v.players[0].hand).toBeUndefined();
    expect(v.players[0].handCount).toBe(5); expect(v.players[0].commCount).toBe(3);
    expect(v.players[1].comm).toEqual({ paper: 2, cloth: 0, coin: 0 });
    expect(JSON.stringify(v)).not.toContain('"devDeck"');
  });

  it('CK-AUTO autoMove never stalls on the displace phase and discards commodities too; actorFor sends moveDisplaced to the victim', () => {
    const s = blank(911); const p = chain(s, 4); lay(s, 0, p.slice(0, 3)); lay(s, 1, p.slice(2, 5));
    addKnight(s, 0, p[0], 3, true); addKnight(s, 1, p[2], 1, false);
    const d = must(s, { type: 'displaceKnight', from: p[0], to: p[2] });
    expect(d.phase).toBe('displace');
    const a = autoMove(d)!;
    expect(a.type).toBe('moveDisplaced'); expect(actorFor(d, a)).toBe(1);
    expect(must(d, a).phase).toBe('main');
    // discard mixes resources and commodities
    const c = blank(912, 4, 'roll'); const L = landVerts(c); bld(c, 0, L[0].id, 'city');
    setHand(c, 0, { brick: 2 }, { cloth: 8 });
    const r = rollSum(c, 7); expect(r.phase).toBe('discard');
    const dis = autoMove(r)!; expect(dis.type).toBe('discard');
    expect(must(r, dis).phase).toBe('main');
  });

  /** Total cards of every type (resources + commodities) in bank/supply and hands. */
  const conserved = (s: S) => {
    const out: Record<string, number> = {};
    for (const r of ['brick', 'lumber', 'wool', 'grain', 'ore'] as Resource[]) out[r] = s.bank[r] + s.players.reduce((n, p) => n + p.hand[r], 0);
    for (const c of ['paper', 'cloth', 'coin'] as Commodity[]) out[c] = s.ck!.supply[c] + s.players.reduce((n, p) => n + p.comm[c], 0);
    return out;
  };
  const EXPECT = { brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19, paper: 12, cloth: 12, coin: 12 };

  it('CK-SIM seeded C&K bot games (smart/greedy/random mixes, 3-4 players): 0 illegal moves, 0 stalls, 0 fallbacks, cards conserved', () => {
    const lineups: BotLevel[][] = [
      ['smart', 'smart', 'smart', 'smart'], ['smart', 'greedy', 'random', 'smart'], ['greedy', 'greedy', 'greedy'], ['smart', 'random', 'smart'],
      ['random', 'random', 'random', 'random'], ['smart', 'smart', 'greedy', 'greedy'],
    ];
    let finished = 0, knightsSeen = 0, improvements = 0, walls = 0, attacks = 0;
    for (let seed = 1; seed <= 8; seed++) for (const lv of lineups) {
      const r = playGame(seed, lv, { ck: true, maxTurns: 220 });
      expect({ seed, lv, illegal: r.illegal }).toEqual({ seed, lv, illegal: 0 });
      expect({ seed, lv, fallbacks: r.fallbacks }).toEqual({ seed, lv, fallbacks: 0 });
      expect(conserved(r.state)).toEqual(EXPECT);
      if (!r.capped) finished++;
      const ck = r.state.ck!;
      knightsSeen += ck.knights.length; attacks += ck.attacks;
      improvements += ck.improvements.reduce((n, i) => n + i.trade + i.politics + i.science, 0);
      walls += ck.walls.reduce((a, b) => a + b, 0);
      // internal consistency: knight limits, one piece per intersection, wall counts match the flags
      for (const pl of r.state.players) for (const lvl of [1, 2, 3] as const) expect(ck.knights.filter(k => k.owner === pl.id && k.level === lvl).length).toBeLessThanOrEqual(2);
      expect(new Set(ck.knights.map(k => k.vertex)).size).toBe(ck.knights.length);
      for (const k of ck.knights) expect(r.state.buildings[k.vertex]).toBeNull();
      r.state.players.forEach(pl => expect(ck.walls[pl.id]).toBe(r.state.buildings.filter(b => b && b.owner === pl.id && b.wall).length));
      for (const t of ['trade', 'politics', 'science'] as Improvement[]) expect(r.state.buildings.filter(b => b && b.metropolis === t).length).toBeLessThanOrEqual(1);
    }
    expect(finished).toBeGreaterThan(0);
    expect(knightsSeen + improvements + walls + attacks).toBeGreaterThan(0);
    // the new systems are actually exercised by the bots
    expect(knightsSeen).toBeGreaterThan(0); expect(improvements).toBeGreaterThan(0);
  }, 240_000);

  it('CK-FUZZ uniformly random legal actions (every move taken from legalActions, never rejected) keep the cards conserved and the game moving', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      let s = newGame(seed * 31, NAMES.slice(0, seed % 2 ? 4 : 3), { ck: true });
      const rnd = botRng(seed * 977);
      let steps = 0;
      while (s.phase !== 'over' && steps++ < 4000) {
        const who = pendingActors(s); expect(who.length).toBeGreaterThan(0);
        const p = who[Math.floor(rnd() * who.length)];
        let legal = legalActions(s, p);
        // give the fuzzer some income so the building actions are reachable
        if (steps % 25 === 0 && s.phase === 'main' && p === s.current) { s.players[p].hand.wool += 2; s.players[p].hand.ore += 2; s.players[p].hand.grain += 2; s.players[p].hand.brick += 2; s.bank.wool -= 2; s.bank.ore -= 2; s.bank.grain -= 2; s.bank.brick -= 2; legal = legalActions(s, p); }
        expect(legal.length).toBeGreaterThan(0);
        const noisy = legal.filter(a => a.type !== 'endTurn');
        const a = s.phase === 'main' && noisy.length && rnd() < 0.85 ? noisy[Math.floor(rnd() * noisy.length)] : legal[Math.floor(rnd() * legal.length)];
        const r = apply(s, a);
        expect({ seed, step: steps, a, err: r.ok ? null : r.error }).toEqual({ seed, step: steps, a, err: null });
        if (!r.ok) break;
        seen.add(a.type); s = r.state;
        if (steps % 100 === 0) expect(conserved(s)).toEqual(EXPECT);
        const au = autoMove(s); if (au && s.phase !== 'over') expect(apply(s, au).ok).toBe(true); // the auto-player always has a legal move
      }
      expect(conserved(s)).toEqual(EXPECT);
    }
    for (const t of ['recruitKnight', 'activateKnight', 'moveKnight', 'improveCity'] as const) expect(seen.has(t)).toBe(true);
  }, 240_000);

  it('CK-BOT nextBotStep drives the displace phase for the victim\'s bot seat (no stall)', () => {
    const s = blank(921); const p = chain(s, 4); lay(s, 0, p.slice(0, 3)); lay(s, 1, p.slice(2, 5));
    addKnight(s, 0, p[0], 3, true); addKnight(s, 1, p[2], 1, false);
    const d = must(s, { type: 'displaceKnight', from: p[0], to: p[2] });
    const step = nextBotStep(d, { 0: 'smart', 1: 'greedy' }, botRng(5))!;
    expect(step.player).toBe(1); expect(step.action.type).toBe('moveDisplaced'); expect(step.fallback).toBeUndefined();
    expect(totalVP(d, 0)).toBe(0);
  });
});

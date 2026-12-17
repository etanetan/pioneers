/**
 * Seafarers bot brain (all 8 scenarios). The base-game bot (index.ts) is untouched; `decide()` hands every non-base game to `sfDecide`.
 *
 * Core idea: a *plan* = a list of ship targets (a settlement spot not yet connectable, a fog edge, a village, a token edge, ...)
 * each with a value in "pip" units; a backward BFS over free sea edges gives, for every edge, the number of ships still needed
 * to reach the target through it. Building a ship scores `sc(value, ships)`, moving a ship is judged by the same function.
 */
import { Action, GameState, Hand, RESOURCES, Resource } from '../engine/types';
import { COSTS, LIMITS, count, goldDue, legalSettlement, longestRoadLength, publicVP, roadCount, shipCount, totalVP, tradeRatio } from '../engine/game';
import { edgeLand, edgeSea, vertexRegion } from '../engine/geo';
import { piratesLine, piratesWarshipCount } from '../engine/sf/pirates';
import { WONDER_COST, WONDER_LEVELS, wonderOf } from '../engine/sf/wonders';
import { devPlays, shipMoves } from './legal';
import type { BotLevel } from './index';
import { Rnd, roadAdvance, emptyRes, missing, pickBy, pipOf, portsAt, production, RES_W, sumP, total } from './common';
import { proposeTradeFor } from './trade';

type A<K extends Action['type']> = Extract<Action, { type: K }>;
const of = <K extends Action['type']>(legal: Action[], t: K) => legal.filter((a): a is A<K> => a.type === t);
const INF = 999;

// ---------- spot values ----------
export function spotValueSf(s: GameState, p: number, v: number, smart: boolean, setup = false): number {
  const b = s.board; const vx = b.vertices[v];
  const vp = emptyRes(); let gold = 0, fog = 0;
  for (const h of vx.hexes) {
    const hex = b.hexes[h];
    if (hex.terrain === 'gold') gold += pipOf(hex.number);
    else if (hex.terrain === 'fog') fog++;
    else if ((RESOURCES as string[]).includes(hex.terrain)) vp[hex.terrain as Resource] += pipOf(hex.number);
  }
  if (!smart) return sumP(vp) + gold + fog * 1.5;
  const have = production(s, p);
  let val = 0;
  for (const r of RESOURCES) val += RES_W[r] * vp[r] * (have[r] === 0 && vp[r] > 0 ? 1.35 : 1);
  let kinds = RESOURCES.filter(r => vp[r] > 0).length;
  if (gold > 0) { // a gold hex is worth roughly the resource I lack most
    const lack = RESOURCES.reduce((m, r) => (have[r] + vp[r] < have[m] + vp[m] ? r : m), RESOURCES[0]);
    val += RES_W[lack] * gold * 1.15 * (have[lack] + vp[lack] === 0 ? 1.35 : 1); kinds++;
  }
  val += fog * 1.6 + kinds * 0.6;
  for (const h of portsAt(s, v)) {
    if (h.type === 'any') val += 0.9 + sumP(have) * 0.04;
    else { const prod = have[h.type] + vp[h.type]; val += prod >= 5 ? 2.6 : prod >= 3 ? 1.4 : 0.3; }
  }
  if (!setup && s.sf.islandBonus > 0) { const r = vertexRegion(b, v); if (r >= 0 && !s.sf.regions[p].includes(r)) val += s.sf.islandBonus * 3.4; }
  const wd = s.sf.wonders;
  if (wd && !wonderOf(s, p)) {
    const open = (id: string) => wd.tiles.find(t => t.id === id)?.owner === null;
    if ((wd.bridgeMarkers.includes(v) && open('bridge')) || (wd.wallMarkers.includes(v) && open('wall'))) val += 3.5;
  }
  const P = s.sf.pirates;
  if (P) {
    if (vx.hexes.some(h => P.track.includes(h))) val -= 1.0; // the fleet raids buildings next to its track
    if (P.beachheads.some(x => x.player === p && x.vertex === v)) val += 3;
  }
  if (setup) { // the second start of a region-free scenario: a new home island forfeits its bonus
    if (s.sf.islandBonus > 0 && !s.sf.startRegions.length && s.sf.regions[p].length > 0) { const r = vertexRegion(b, v); if (r >= 0 && !s.sf.regions[p].includes(r)) val -= 1.5; }
  }
  return val;
}

// ---------- ship planning ----------
interface Target { value: number; goals: number[]; kind: 'spot' | 'fog' | 'village' | 'token'; vertex?: number }
export interface Plan { targets: Target[]; dist: number[][]; score: number[]; best: number }
const sc = (value: number, d: number) => (d <= 0 ? value : value * Math.pow(0.88, d - 1) - 1.2 * d);

function passableFn(s: GameState, p: number) {
  const b = s.board; const pir = s.sf.pirate;
  return (e: number) => edgeSea(b, e) && s.roads[e] === null && (s.sf.ships[e] === null || s.sf.ships[e] === p) && !(pir !== null && b.edges[e].hexes.includes(pir));
}
/** Ships still to build for every edge if the chain through it ends on one of `goals` (my own ships are free, opponents' buildings cut chains). */
function distFrom(s: GameState, p: number, goals: number[], pass: (e: number) => boolean): number[] {
  const b = s.board; const d: number[] = Array(b.edges.length).fill(INF);
  const dq: number[] = [];
  const cost = (e: number) => (s.sf.ships[e] === p ? 0 : 1);
  for (const g of goals) if (pass(g)) { d[g] = cost(g); dq.push(g); }
  // small label-correcting loop (edge costs are 0/1)
  while (dq.length) {
    const e = dq.shift()!; const ed = b.edges[e];
    for (const v of [ed.a, ed.b]) {
      const bv = s.buildings[v]; if (bv && bv.owner !== p) continue;
      for (const f of b.vertices[v].edges) {
        if (f === e || !pass(f)) continue;
        const nd = d[e] + cost(f);
        if (nd < d[f]) { d[f] = nd; if (cost(f) === 0) dq.unshift(f); else dq.push(f); }
      }
    }
  }
  return d;
}
function landDist(s: GameState, p: number): number[] {
  const b = s.board; const d: number[] = Array(b.vertices.length).fill(INF); const q: number[] = [];
  s.buildings.forEach((x, v) => { if (x && x.owner === p) { d[v] = 0; q.push(v); } });
  b.edges.forEach(e => { if (s.roads[e.id] === p) for (const v of [e.a, e.b]) if (d[v] > 0) { d[v] = 0; q.push(v); } });
  for (let i = 0; i < q.length; i++) {
    const u = q[i]; const bu = s.buildings[u]; if (bu && bu.owner !== p) continue;
    for (const e of b.vertices[u].edges) {
      if (!edgeLand(b, e) || (s.roads[e] !== null && s.roads[e] !== p)) continue;
      const ed = b.edges[e]; const w = ed.a === u ? ed.b : ed.a;
      if (d[w] > d[u] + 1) { d[w] = d[u] + 1; q.push(w); }
    }
  }
  return d;
}
const fogAt = (s: GameState, v: number) => s.board.vertices[v].hexes.filter(h => s.board.hexes[h].terrain === 'fog');

export function makePlan(s: GameState, p: number, smart: boolean): Plan {
  const b = s.board; const pass = passableFn(s, p); const targets: Target[] = [];
  const noPlan = s.scenario === 'pirates' || shipCount(s, p) >= LIMITS.ship;
  if (!noPlan) {
    // settlement spots that are not connectable yet
    const ld = landDist(s, p); const spots: Target[] = [];
    for (const vx of b.vertices) {
      const v = vx.id;
      if (ld[v] <= 2 || !legalSettlement(s, p, v, false) || legalSettlement(s, p, v, true)) continue;
      const goals = vx.edges.filter(pass); if (!goals.length) continue;
      spots.push({ value: spotValueSf(s, p, v, smart) + 1, goals, kind: 'spot', vertex: v });
    }
    spots.sort((x, y) => y.value - x.value); targets.push(...spots.slice(0, 10));
    if (s.sf.fog) {
      const one: number[] = [], two: number[] = [];
      for (const e of b.edges) {
        if (!pass(e.id)) continue;
        const n = new Set([...fogAt(s, e.a), ...fogAt(s, e.b)]).size;
        if (n >= 2) two.push(e.id); else if (n === 1) one.push(e.id);
      }
      if (two.length) targets.push({ value: 5.2, goals: two, kind: 'fog' });
      if (one.length) targets.push({ value: 3.6, goals: one, kind: 'fog' });
    }
    const c = s.sf.cloth;
    if (c) c.villages.forEach(vl => {
      if (vl.traders.includes(p)) return;
      const hex = b.hexes[vl.hex]; const goals = new Set<number>();
      for (const v of hex.vertices) for (const e of b.vertices[v].edges) if (pass(e)) goals.add(e);
      if (goals.size) targets.push({ value: (vl.cloth > 0 ? 3.4 : 0.6) + 0.5 * pipOf(hex.number), goals: [...goals], kind: 'village' });
    });
    for (const [e, t] of Object.entries(s.sf.tokens)) {
      const edge = Number(e); if (!pass(edge) || s.sf.ships[edge] !== null) continue;
      const value = t.kind === 'vp' ? 4.4 : t.kind === 'dev' ? 3.2 : t.port === 'any' ? 1.8 : 2.6;
      targets.push({ value, goals: [edge], kind: 'token' });
    }
  }
  const dist = targets.map(t => distFrom(s, p, t.goals, pass));
  const score: number[] = Array(b.edges.length).fill(-Infinity);
  targets.forEach((t, i) => { for (let e = 0; e < score.length; e++) if (dist[i][e] < INF) score[e] = Math.max(score[e], sc(t.value, dist[i][e])); });
  return { targets, dist, score, best: -Infinity };
}
/** Edges a new ship could attach to right now (ignoring cost): next to my building, or the open end of my ship. */
function frontierEdges(s: GameState, p: number, skipShip: number | null, pass: (e: number) => boolean): number[] {
  const b = s.board; const out = new Set<number>();
  for (let v = 0; v < b.vertices.length; v++) {
    const bv = s.buildings[v];
    let ok: boolean;
    if (bv) ok = bv.owner === p;
    else ok = b.vertices[v].edges.some(e => e !== skipShip && s.sf.ships[e] === p);
    if (!ok) continue;
    for (const e of b.vertices[v].edges) if (s.sf.ships[e] === null && s.roads[e] === null && pass(e)) out.add(e);
  }
  if (skipShip !== null && pass(skipShip)) { /* the vacated edge is free again but not a sensible target */ }
  return [...out];
}
function bestFrontier(plan: Plan, edges: number[]): number {
  let m = -Infinity; for (const e of edges) if (plan.score[e] > m) m = plan.score[e]; return m;
}

// ---------- roads (land) ----------
function futureSpot(s: GameState, p: number, extraRoad?: number): number {
  const roads = extraRoad === undefined ? s.roads : s.roads.map((r, i) => (i === extraRoad ? p : r));
  const g = { board: s.board, buildings: s.buildings, roads, sf: s.sf };
  const reach = new Set<number>();
  s.buildings.forEach((x, v) => { if (x && x.owner === p) reach.add(v); });
  s.board.edges.forEach(e => { if (roads[e.id] === p || s.sf.ships[e.id] === p) { reach.add(e.a); reach.add(e.b); } });
  let best = 0;
  for (const v of reach) for (const cand of [v, ...s.board.vertices[v].neighbors]) {
    if (!legalSettlement(g, p, cand, false)) continue;
    const val = spotValueSf(s, p, cand, true) * (reach.has(cand) ? 1 : 0.85);
    if (val > best) best = val;
  }
  return best;
}
function roadScoreSf(s: GameState, p: number, e: number): number {
  // a road that brings no currently-legal settlement site closer is only worth building to explore fog
  const adv = roadAdvance(s, p, e, v => spotValueSf(s, p, v, true));
  let sc0 = adv > 0 ? Math.max(adv, futureSpot(s, p, e)) : (s.sf.fog ? 0 : -1);
  const ed = s.board.edges[e];
  const touches = (v: number) => s.board.vertices[v].edges.some(x => s.roads[x] === p) || s.buildings[v]?.owner === p;
  if (adv > 0 && !(touches(ed.a) && touches(ed.b))) sc0 += 0.5;
  if (s.sf.fog) sc0 += Math.min(3, new Set([...fogAt(s, ed.a), ...fogAt(s, ed.b)]).size) * 1.8;
  return sc0;
}

// ---------- goals ----------
type Goal = 'city' | 'settlement' | 'dev' | 'road' | 'ship' | 'wonder';
interface GoalPick { goal: Goal; cost: Partial<Hand> }
function pickGoalSf(s: GameState, p: number, spotConnectable: boolean, shipUseful: boolean): GoalPick | null {
  const hand = s.players[p].hand; const cands: { goal: Goal; cost: Partial<Hand>; bias: number }[] = [];
  const cities = count(s, p, 'city'), sets = count(s, p, 'settlement');
  if (sets > 0 && cities < LIMITS.city) cands.push({ goal: 'city', cost: COSTS.city, bias: 0 });
  if (sets < LIMITS.settlement) {
    if (spotConnectable) cands.push({ goal: 'settlement', cost: COSTS.settlement, bias: 0 });
    else if (shipUseful && shipCount(s, p) < LIMITS.ship) cands.push({ goal: 'ship', cost: COSTS.ship, bias: 0.2 });
    else if (roadCount(s, p) < LIMITS.road) cands.push({ goal: 'road', cost: COSTS.road, bias: 0.5 });
  }
  if (s.devDeck.length) cands.push({ goal: 'dev', cost: COSTS.dev, bias: s.scenario === 'pirates' ? -0.3 : 0.6 });
  const w = wonderOf(s, p);
  if (w && w.level < WONDER_LEVELS) cands.push({ goal: 'wonder', cost: WONDER_COST[w.id], bias: -0.2 });
  if (!cands.length) return null;
  cands.sort((a, c) => (missing(hand, a.cost) + a.bias) - (missing(hand, c.cost) + c.bias));
  return cands[0];
}

// ---------- robber / pirate ----------
function leaderVP(s: GameState, p: number) { return Math.max(...s.players.filter(x => x.id !== p).map(x => publicVP(s, x.id))); }
function landHexScore(s: GameState, p: number, hexId: number, leader: number): number {
  const h = s.board.hexes[hexId]; const pips = pipOf(h.number); let score = 0;
  for (const v of h.vertices) {
    const bd = s.buildings[v]; if (!bd) continue;
    const m = bd.kind === 'city' ? 2 : 1;
    if (bd.owner === p) { score -= 1.6 * pips * m; continue; }
    const vp = publicVP(s, bd.owner);
    score += pips * m * (1 + 0.12 * vp) * (vp >= leader ? 1.4 : 1);
  }
  return score;
}
function robberActionScore(s: GameState, p: number, a: Action, leader: number): number {
  const handOf = (x: number) => total(s.players[x].hand);
  if (a.type === 'moveRobber') {
    if (s.robber < 0) return a.victim === undefined ? 0 : handOf(a.victim) * 0.5 + publicVP(s, a.victim) * 1.5;
    let score = landHexScore(s, p, a.hex, leader);
    if (a.victim !== undefined) score += 1.5 + handOf(a.victim) * 0.4 + publicVP(s, a.victim) * 0.3;
    return score;
  }
  if (a.type !== 'movePirate') return -Infinity;
  let score = a.hex === null ? 0.2 : 0;
  if (a.hex !== null) {
    for (const e of s.board.edges) {
      if (!e.hexes.includes(a.hex)) continue; const o = s.sf.ships[e.id]; if (o === null) continue;
      if (o === p) score -= 1.3; else { const vp = publicVP(s, o); score += 0.9 * (1 + 0.12 * vp) * (vp >= leader ? 1.4 : 1); }
    }
    if (a.victim !== undefined) {
      if (a.cloth) score += 2.4 + 0.5 * (s.sf.cloth?.held[a.victim] ?? 0); else score += 1.5 + handOf(a.victim) * 0.4 + publicVP(s, a.victim) * 0.3;
    }
  }
  if (s.sf.pirate !== null) { // the pirate currently sits on my plans?
    let mine = 0; const cur = s.sf.pirate;
    for (const e of s.board.edges) {
      if (!e.hexes.includes(cur)) continue;
      if (s.sf.ships[e.id] === p) mine += 0.8;
      else if (s.buildings[e.a]?.owner === p || s.buildings[e.b]?.owner === p) mine += 0.5;
    }
    score += mine;
  }
  return score;
}
function robberSf(s: GameState, p: number, level: BotLevel, rnd: Rnd, legal: Action[]): Action | null {
  const acts = legal.filter(a => a.type === 'moveRobber' || a.type === 'movePirate');
  if (!acts.length) return null;
  if (level === 'random') return acts[Math.floor(rnd() * acts.length)];
  const leader = leaderVP(s, p);
  const smart = level === 'smart';
  return pickBy(acts, a => robberActionScore(s, p, a, leader) + (smart ? 0 : rnd() * 2) + rnd() * 0.01);
}
function knightGain(s: GameState, p: number, legalRob: Action[]): number {
  const leader = leaderVP(s, p); let best = -Infinity;
  for (const a of legalRob) best = Math.max(best, robberActionScore(s, p, a, leader));
  let mine = 0;
  if (s.robber >= 0) { const cur = s.board.hexes[s.robber]; const cp = pipOf(cur.number); for (const v of cur.vertices) if (s.buildings[v]?.owner === p) mine += cp * (s.buildings[v]!.kind === 'city' ? 2 : 1); }
  return best + mine * 1.2;
}
/** Candidate robber/pirate moves if the robber phase started right now (pre-computed through the legal generator on a copy). */
function hypotheticalRobberActions(s: GameState, p: number): Action[] {
  const t: GameState = { ...s, phase: 'robber' };
  // reuse the exact generator (cheap: no ship moves)
  return legalRobber(t, p);
}
import { legalActions } from './legal';
function legalRobber(t: GameState, p: number): Action[] { return legalActions(t, p, false); }

// ---------- gold ----------
function goldSf(s: GameState, p: number, level: BotLevel, rnd: Rnd, legal: Action[]): Action | null {
  const due = goldDue(s, p); if (due <= 0 || !legal.length) return null;
  if (level === 'random') return legal[Math.floor(rnd() * legal.length)];
  const hand: Hand = { ...s.players[p].hand }; const bank: Hand = { ...s.bank }; const cards: Partial<Hand> = {};
  const g = pickGoalSf(s, p, true, false);
  const cost = g?.cost ?? COSTS.city;
  for (let i = 0; i < due; i++) {
    let best: Resource | null = null, bs = -Infinity;
    for (const r of RESOURCES) {
      if (bank[r] <= 0) continue;
      const need = Math.max(0, (cost[r] ?? 0) - hand[r]);
      const s0 = need * 10 + (r === 'ore' || r === 'grain' ? 1 : 0) + (hand[r] === 0 ? 0.6 : 0) - hand[r] * 0.3 + rnd() * 0.01;
      if (s0 > bs) { bs = s0; best = r; }
    }
    if (!best) break;
    hand[best]++; bank[best]--; cards[best] = (cards[best] ?? 0) + 1;
  }
  const act: Action = { type: 'chooseGold', player: p, cards };
  return act;
}

// ---------- setup ----------
function setupSf(s: GameState, p: number, level: BotLevel, rnd: Rnd, legal: Action[]): Action | null {
  if (level === 'random') return legal[Math.floor(rnd() * legal.length)];
  const smart = level === 'smart';
  const sets = of(legal, 'placeSettlement');
  if (sets.length) return pickBy(sets, a => spotValueSf(s, p, a.vertex, smart, true) + rnd() * 0.01);
  const roads = of(legal, 'placeRoad'), ships = of(legal, 'placeShip');
  const last = s.setup.lastVertex!;
  const g = { board: s.board, buildings: s.buildings, roads: s.roads, sf: s.sf };
  const roadSc = (e: number) => {
    const ed = s.board.edges[e]; const w = ed.a === last ? ed.b : ed.a; let best = 0;
    for (const cand of [w, ...s.board.vertices[w].neighbors]) if (cand !== last && legalSettlement(g, p, cand, false)) best = Math.max(best, spotValueSf(s, p, cand, smart));
    if (s.sf.fog) best += Math.min(3, new Set([...fogAt(s, ed.a), ...fogAt(s, ed.b)]).size) * 1.5;
    return best;
  };
  const cand: { a: Action; sc: number }[] = roads.map(a => ({ a, sc: roadSc(a.edge) + roadAdvance(s, p, a.edge, v => spotValueSf(s, p, v, smart)) * 0.02 + rnd() * 0.01 }));
  if (ships.length && smart) {
    const plan = makePlan(s, p, true);
    for (const a of ships) cand.push({ a, sc: (plan.score[a.edge] > -Infinity ? plan.score[a.edge] : -5) + 0.8 + rnd() * 0.01 }); // a start ship is free
  }
  if (!cand.length) return null;
  return cand.reduce((m, x) => (x.sc > m.sc ? x : m)).a;
}

// ---------- road building (2 free pieces) ----------
function roadBuildingSf(s: GameState, p: number, level: BotLevel, rnd: Rnd, legal: Action[]): Action | null {
  if (level === 'random') return legal[Math.floor(rnd() * legal.length)];
  const roads = of(legal, 'placeRoad'), ships = of(legal, 'placeShip');
  const cand: { a: Action; sc: number }[] = roads.map(a => ({ a, sc: roadScoreSf(s, p, a.edge) }));
  if (ships.length) {
    if (s.scenario === 'pirates') for (const a of lineShips(s, p, ships, 99)) cand.push({ a, sc: 6 + rnd() * 0.01 });
    else { const plan = makePlan(s, p, level === 'smart'); for (const a of ships) cand.push({ a, sc: plan.score[a.edge] }); }
  }
  if (!cand.length) return legal[0] ?? null;
  return cand.reduce((m, x) => (x.sc > m.sc ? x : m)).a;
}

// ---------- Pirate Islands ----------
const isWing = (s: GameState, e: number) => vertexRegion(s.board, s.board.edges[e].a) === 0 && vertexRegion(s.board, s.board.edges[e].b) === 0;
function pirateThreshold(s: GameState): number { return s.turn < 70 ? 5 : s.turn < 130 ? 4 : 3; }
/** Line ships (non-wing); the tip may only step onto the fortress when my warships beat the expected die. */
function lineShips(s: GameState, p: number, ships: A<'placeShip'>[], thr: number): A<'placeShip'>[] {
  const P = s.sf.pirates; const fort = P?.fortresses.find(f => f.player === p);
  const w = piratesWarshipCount(s, p);
  return ships.filter(a => {
    if (isWing(s, a.edge)) return false;
    const ed = s.board.edges[a.edge];
    if (fort && (ed.a === fort.vertex || ed.b === fort.vertex) && w < thr) return false;
    return true;
  });
}

// ---------- main phase ----------
function bankTradeSf(s: GameState, p: number, legal: Action[], goal: GoalPick | null, rnd: Rnd): Action | null {
  const hand = s.players[p].hand;
  // bots only play base/Seafarers, where bank trades are resource-only
  const trades = of(legal, 'bankTrade').filter(t => (RESOURCES as string[]).includes(t.give) && (RESOURCES as string[]).includes(t.get))
    .map(t => ({ ...t, give: t.give as Resource, get: t.get as Resource }));
  if (!trades.length) return null;
  if (goal) {
    const miss = missing(hand, goal.cost);
    if (miss > 0) {
      const need = emptyRes(); for (const r of RESOURCES) need[r] = goal.cost[r] ?? 0;
      const options = trades.filter(t => (goal.cost[t.get] ?? 0) > hand[t.get] && hand[t.give] - tradeRatio(s, p, t.give) >= need[t.give]);
      if (options.length) return pickBy(options, t => (hand[t.give] - need[t.give]) - tradeRatio(s, p, t.give) * 2 + (miss <= 1 ? 2 : 0) + rnd() * 0.01);
    }
  }
  if (total(hand) > 7) {
    const opts = trades.filter(t => t.get === 'ore' || t.get === 'grain').filter(t => hand[t.give] - tradeRatio(s, p, t.give) >= (t.give === 'ore' || t.give === 'grain' ? 3 : 1));
    if (opts.length) return pickBy(opts, t => hand[t.give] - tradeRatio(s, p, t.give) * 2);
  }
  return null;
}

function rollSf(s: GameState, p: number, level: BotLevel, rnd: Rnd): Action | null {
  const plays = devPlays(s, p);
  const k = plays.find(a => a.type === 'playKnight');
  if (k && s.scenario === 'pirates' && level !== 'random') return k; // warships first: they defend the coast against the fleet
  if (k && level === 'smart' && s.scenario !== 'pirates' && knightGain(s, p, hypotheticalRobberActions(s, p)) >= 5) return k;
  if (level === 'random') { const nonRoll = plays.filter(a => a.type !== 'playRoadBuilding'); if (nonRoll.length && rnd() < 0.15) return nonRoll[Math.floor(rnd() * nonRoll.length)]; }
  return { type: 'roll' };
}

function randomMainSf(s: GameState, p: number, legal: Action[], rnd: Rnd): Action {
  const end: Action = { type: 'endTurn' };
  if (rnd() < 0.3) return end;
  if (s.scenario !== 'base' && !s.sf.shipMoved && rnd() < 0.08) { const mv = shipMoves(s, p); if (mv.length) return mv[Math.floor(rnd() * mv.length)]; }
  const rest = legal.filter(a => a.type !== 'endTurn' && !(a.type === 'bankTrade' && rnd() < 0.7));
  if (!rest.length) return end;
  const types = [...new Set(rest.map(a => a.type))]; // pick a kind first so rare kinds (ships, wonders) get exercised
  const t = types[Math.floor(rnd() * types.length)];
  const same = rest.filter(a => a.type === t);
  return same[Math.floor(rnd() * same.length)];
}

function mainSf(s: GameState, p: number, level: BotLevel, rnd: Rnd, legal: Action[]): Action {
  if (level === 'random') return randomMainSf(s, p, legal, rnd);
  const smart = level === 'smart';
  const me = s.players[p]; const hand = me.hand;
  const sets = of(legal, 'placeSettlement'), cities = of(legal, 'placeSettlement').length ? of(legal, 'buildCity') : of(legal, 'buildCity');
  const ships = of(legal, 'placeShip'), roads = of(legal, 'placeRoad');
  const end: Action = { type: 'endTurn' };
  const vp = totalVP(s, p);
  const pirates = s.scenario === 'pirates' ? s.sf.pirates : null;
  const fort = pirates?.fortresses.find(f => f.player === p);
  const myWar = pirates ? piratesWarshipCount(s, p) : 0;
  const thr = pirateThreshold(s);
  let plan: Plan | null = null;
  const getPlan = () => (plan ??= makePlan(s, p, smart));
  const pass = passableFn(s, p);
  let spotConn: boolean | null = null;
  const spotConnectable = () => (spotConn ??= s.board.vertices.some(v => legalSettlement(s, p, v.id, true)));
  const shipUseful = () => { if (pirates) return !!fort && !fort.captured; const pl = getPlan(); return bestFrontier(pl, frontierEdges(s, p, null, pass)) >= 2.0; };
  const goal = () => pickGoalSf(s, p, spotConnectable(), shipUseful());
  const cityV = (a: { vertex: number }) => sumP(production(s, p)) * 0 + spotValueSf(s, p, a.vertex, false) * (1 + 0.1 * RESOURCES.filter(r => (r === 'ore' || r === 'grain') && s.board.vertices[a.vertex].hexes.some(h => s.board.hexes[h].terrain === r)).length);

  // ----- wonders -----
  const claims = of(legal, 'claimWonder');
  if (claims.length) {
    const prod = production(s, p);
    return pickBy(claims, a => -RESOURCES.reduce((n, r) => n + (WONDER_COST[a.wonder][r] ?? 0) / (prod[r] + 1), 0));
  }
  const lvl = legal.find(a => a.type === 'buildWonderLevel');
  const myW = wonderOf(s, p);
  const maxOther = Math.max(0, ...s.players.filter(x => x.id !== p).map(x => wonderOf(s, x.id)?.level ?? 0));
  if (lvl && myW && (vp >= s.vpTarget - 2 || vp >= 7 || myW.level <= maxOther)) return lvl;

  // ----- development cards in play -----
  if (smart || me.dev.knight > 0) {
    const plays = devPlays(s, p);
    const k = plays.find(a => a.type === 'playKnight');
    if (k) {
      if (pirates) return k;
      const armyGain = s.sf.largestArmyInPlay && me.knightsPlayed + 1 >= 3 && s.largestArmy.holder !== p && me.knightsPlayed + 1 > s.largestArmy.size;
      if (!smart) return k;
      if (armyGain || me.dev.knight >= 2 || knightGain(s, p, hypotheticalRobberActions(s, p)) >= 3) return k;
    }
    if (!s.devPlayedThisTurn) {
      const rb = plays.find(a => a.type === 'playRoadBuilding');
      if (rb && !sets.length && !(cities.length && missing(hand, COSTS.city) === 0)) {
        if (pirates ? !!fort && !fort.captured : (roadCount(s, p) <= 12 || shipCount(s, p) < 12) && (getPlan().targets.length > 0 || roadCount(s, p) <= 12)) return rb;
      }
      if (plays.some(a => a.type === 'playYearOfPlenty')) {
        const g = goal();
        if (g) {
          const need: Resource[] = [];
          for (const r of RESOURCES) for (let i = 0; i < Math.max(0, (g.cost[r] ?? 0) - hand[r]); i++) need.push(r);
          if (need.length >= 1 && need.length <= 2) {
            const [a, b] = need.length === 2 ? need : [need[0], need[0] === 'ore' ? 'grain' : 'ore'] as Resource[];
            const [x, y] = [a, b].sort() as Resource[];
            const cand = plays.find(c => c.type === 'playYearOfPlenty' && c.a === x && c.b === y);
            if (cand) return cand;
          }
        }
      }
      if (smart && plays.some(a => a.type === 'playMonopoly')) {
        let bestR: Resource = 'ore', bs = -1; const est = emptyRes();
        for (const o of s.players) if (o.id !== p) { const pr = production(s, o.id); for (const r of RESOURCES) est[r] += pr[r] * 1.1 + 0.4 * (total(o.hand) / 5); }
        for (const r of RESOURCES) if (est[r] > bs) { bs = est[r]; bestR = r; }
        if (bs >= 7) return { type: 'playMonopoly', resource: bestR };
      }
    }
  }

  // ----- Pirate Islands: the beachhead is the first stepping stone -----
  if (pirates) {
    const bh = pirates.beachheads.find(x => x.player === p);
    const set = sets.find(a => a.vertex === bh?.vertex);
    if (set) return set;
  }

  // ----- settlements / cities -----
  const setVal = (a: { vertex: number }) => spotValueSf(s, p, a.vertex, smart);
  const bestSet = sets.length ? pickBy(sets, setVal) : null;
  const bestSetVal = bestSet ? setVal(bestSet) : 0;
  if (bestSet && (count(s, p, 'settlement') < 3 || bestSetVal >= 11 || !cities.length)) return bestSet;
  if (cities.length) return pickBy(cities, cityV);
  if (bestSet) return bestSet;
  if (lvl && myW) return lvl;

  // ----- free ship repositioning (smart) -----
  if (smart && !pirates && !s.sf.shipMoved && shipCount(s, p) > 0 && s.scenario !== 'base') {
    const mv = moveShipChoice(s, p, getPlan(), pass);
    if (mv) return mv;
  }

  const g = goal();
  const buy = of(legal, 'buyDev')[0];
  // ----- Pirate Islands: ship line + knights -----
  if (pirates && fort && !fort.captured) {
    const line = lineShips(s, p, ships, thr);
    const lineLen = piratesLine(s, p)?.edges.length ?? 0;
    const knights = me.dev.knight + me.newDev.knight;
    if (buy && myWar + knights < Math.min(thr + 1, lineLen + 1) && !(count(s, p, 'city') < 4 && count(s, p, 'settlement') > 0 && missing(hand, COSTS.city) <= 1)) return buy;
    if (line.length) return line[Math.floor(rnd() * line.length)];
    if (buy && myWar + knights < thr + 1) return buy;
  } else if (buy) {
    const cityClose = count(s, p, 'settlement') > 0 && count(s, p, 'city') < 4 && missing(hand, COSTS.city) <= 1;
    if (!cityClose && (g?.goal === 'dev' || (missing(hand, COSTS.city) > 0 && hand.ore + hand.grain + hand.wool >= 3 && hand.grain >= 1 && hand.ore >= 1))) return buy;
  }

  // ----- ships towards the best target -----
  if (ships.length && !pirates) {
    const pl = getPlan();
    const settleClose = spotConnectable() && missing(hand, COSTS.settlement) <= 1;
    const thrShip = smart ? 2.3 : 1.5;
    let best: A<'placeShip'> | null = null, bs = -Infinity;
    for (const a of ships) { const v = pl.score[a.edge] + rnd() * 0.01; if (v > bs) { bs = v; best = a; } }
    if (best && bs >= thrShip && !settleClose) return best;
  }

  // ----- roads -----
  if (roads.length) {
    const best = pickBy(roads, a => roadScoreSf(s, p, a.edge));
    const noSpot = !spotConnectable() && count(s, p, 'settlement') < LIMITS.settlement;
    const bestSc = roadScoreSf(s, p, best.edge);
    const cur = futureSpot(s, p);
    let lr = false;
    if (s.sf.longestRouteInPlay) { const myLen = longestRoadLength(s, p); lr = s.longestRoad.holder !== p && myLen >= 3 && myLen + 1 >= Math.max(5, s.longestRoad.length + 1); }
    const exploring = !!s.sf.fog && s.board.hexes.some(h => h.terrain === 'fog') && bestSc >= cur + 1.5;
    const farShip = !!ships.length && !pirates && bestFrontier(getPlan(), frontierEdges(s, p, null, pass)) >= 3;
    if (((noSpot && bestSc > cur + 0.2 && hand.brick >= 1 && !farShip) || lr || exploring) && !pirates) return best;
    if (pirates && noSpot && bestSc > cur + 0.2) return best;
    if (noSpot && bestSc > cur + 0.2 && g?.goal === 'road') return best;
  }

  // player trade: fair swap for the card the next build is missing (max 1 per turn; skipped while an offer is open)
  if (smart && !s.trade) {
    const offer = proposeTradeFor(s, p, g?.cost ?? null, rnd);
    if (offer) return offer;
  }

  const t = bankTradeSf(s, p, legal, g, rnd);
  if (t) return t;
  return end;
}

/** One free ship move per turn: take it only if it brings a worthwhile target clearly closer. */
function moveShipChoice(s: GameState, p: number, plan: Plan, pass: (e: number) => boolean): Action | null {
  if (!plan.targets.length) return null;
  const before = bestFrontier(plan, frontierEdges(s, p, null, pass));
  const moves = shipMoves(s, p) as A<'moveShip'>[];
  if (!moves.length) return null;
  const b = s.board;
  const connectable = new Set<number>(); for (const v of b.vertices) if (legalSettlement(s, p, v.id, true)) connectable.add(v.id);
  const heldOtherwise = (v: number, from: number) => b.vertices[v].edges.some(x => x !== from && (s.roads[x] === p || s.sf.ships[x] === p));
  const afterOf = new Map<number, number>(); // from -> best frontier without that ship
  let best: A<'moveShip'> | null = null, bs = before + 1.2;
  for (const m of moves) {
    const fe = b.edges[m.from];
    if ((connectable.has(fe.a) && !heldOtherwise(fe.a, m.from)) || (connectable.has(fe.b) && !heldOtherwise(fe.b, m.from))) continue;
    // never abandon a village / token connection that is already worth something (routes stay: the engine blocks closed ones anyway)
    let base = afterOf.get(m.from);
    if (base === undefined) { base = bestFrontier(plan, frontierEdges(s, p, m.from, pass)); afterOf.set(m.from, base); }
    let atTo = -Infinity;
    for (let i = 0; i < plan.targets.length; i++) { const d = plan.dist[i][m.to]; if (d < INF) atTo = Math.max(atTo, sc(plan.targets[i].value, d - 1)); }
    const after = Math.max(base, atTo);
    if (after > bs) { bs = after; best = m; }
  }
  return best;
}

export function sfDecide(s: GameState, p: number, level: BotLevel, rnd: Rnd, legal: Action[]): Action | null {
  switch (s.phase) {
    case 'setup': return setupSf(s, p, level, rnd, legal);
    case 'gold': return goldSf(s, p, level, rnd, legal);
    case 'robber': return robberSf(s, p, level, rnd, legal);
    case 'roadBuilding': return roadBuildingSf(s, p, level, rnd, legal);
    case 'roll': return rollSf(s, p, level, rnd);
    case 'main': return mainSf(s, p, level, rnd, legal);
  }
  return null;
}

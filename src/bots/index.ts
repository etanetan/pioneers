import { Action, GameState, Hand, RESOURCES, Resource } from '../engine/types';
import { COSTS, count, legalRoad, legalSettlement, longestRoadLength, publicVP, roadCount, robberProtected, totalVP, tradeRatio } from '../engine/game';
import { autoMove } from '../engine/auto';
import { SBP_ACTIONS } from '../engine/p56';
import { apply } from '../engine/game';
import { defaultDiscard, devPlays, legalActions, pendingActors, robberVictims, tradeResponses } from './legal';
import { Rnd, roadAdvance, siteDistances, emptyRes, missing, pickBy, pipOf, portsAt, production, RES_W, SPOT_W, TRADE_W, sumP, total, vertexPips } from './common';
import { sfDecide } from './sf';
import { ckPreMain, ckRespondPick, ckAlchemyPick } from './ck';
import { ckSmartPre } from './cksmart';
import { ACCEPT_WORTH, proposeTradeFor, tradeWorth } from './trade';

export type BotLevel = 'random' | 'greedy' | 'smart';
export const BOT_LEVELS: BotLevel[] = ['random', 'greedy', 'smart'];
export type { Rnd };
export { legalActions, pendingActors, tradeResponses } from './legal';

/** Seeded PRNG for bot decisions (kept separate from the game RNG so bots stay deterministic yet hidden-info-free). */
export function botRng(seed: number): Rnd {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- shared geometry helpers (see common.ts) ----------

/** Heuristic spot quality. `smart` adds diversity + port synergy. */
export function spotValue(s: GameState, p: number, v: number, smart: boolean): number {
  const vp = vertexPips(s, v);
  if (!smart) return sumP(vp);
  const have = production(s, p);
  let val = 0;
  for (const r of RESOURCES) val += SPOT_W[r] * vp[r] * (have[r] === 0 && vp[r] > 0 ? 1.35 : 1);
  const kinds = RESOURCES.filter(r => vp[r] > 0).length;
  val += kinds * 0.6;
  for (const h of portsAt(s, v)) {
    if (h.type === 'any') val += 0.9 + sumP(have) * 0.04;
    else { const prod = have[h.type] + vp[h.type]; val += prod >= 5 ? 2.6 : prod >= 3 ? 1.4 : 0.3; }
  }
  return val;
}

function legalSpots(s: GameState, p: number, needRoad: boolean): number[] {
  return s.board.vertices.filter(v => legalSettlement(s, p, v.id, needRoad)).map(v => v.id);
}
/** Best settlement vertex reachable within `reach` more roads from my network (distance-rule aware). */
function bestFutureSpot(s: GameState, p: number, smart: boolean, extraRoadEdge?: number): number {
  const roads = extraRoadEdge === undefined ? s.roads : s.roads.map((r, i) => (i === extraRoadEdge ? p : r));
  const g = { board: s.board, buildings: s.buildings, roads };
  // vertices owned/connected
  const reach = new Set<number>();
  s.board.vertices.forEach(v => { const b = s.buildings[v.id]; if (b && b.owner === p) reach.add(v.id); });
  s.board.edges.forEach(e => { if (roads[e.id] === p) { reach.add(e.a); reach.add(e.b); } });
  let best = 0;
  for (const v of reach) for (const cand of [v, ...s.board.vertices[v].neighbors]) {
    if (!legalSettlement(g, p, cand, false)) continue;
    const val = spotValue(s, p, cand, smart) * (reach.has(cand) ? 1 : 0.85);
    if (val > best) best = val;
  }
  return best;
}
/** Road score. A road that brings no currently-legal settlement site closer scores -1 (never worth building unless another reason applies, e.g. Longest Road). */
function roadScore(s: GameState, p: number, e: number, smart: boolean): number {
  const adv = roadAdvance(s, p, e, v => spotValue(s, p, v, smart));
  if (adv <= 0) return -1;
  let sc = Math.max(adv, bestFutureSpot(s, p, smart, e));
  const ed = s.board.edges[e];
  // reward reaching new vertices (not retracing)
  const touches = (v: number) => s.board.vertices[v].edges.some(x => s.roads[x] === p) || s.buildings[v]?.owner === p;
  if (!(touches(ed.a) && touches(ed.b))) sc += 0.5;
  return sc;
}
/** Does any legal road of mine bring a currently-legal settlement site closer? */
function anyAdvancingRoad(s: GameState, p: number, roads: { edge: number }[], smart: boolean): boolean {
  const db = siteDistances(s, p);
  return db.size > 0 && roads.some(a => roadAdvance(s, p, a.edge, v => spotValue(s, p, v, smart), db) > 0);
}
/** Road extending my longest road the most (Longest Road bid); ties broken by the usual road score. */
function longestRoadPick(s: GameState, p: number, roads: { edge: number }[], smart: boolean): { edge: number } {
  const lenAfter = (e: number) => longestRoadLength({ ...s, roads: s.roads.map((r, i) => (i === e ? p : r)) }, p);
  let best = roads[0], bs = -Infinity;
  for (const a of roads) { const sc = lenAfter(a.edge) * 20 + roadScore(s, p, a.edge, smart); if (sc > bs) { bs = sc; best = a; } }
  return best;
}

/** Road Building is only worth playing when a free road would advance toward a legal settlement site (or the Longest Road bid is on). */
function rbUseful(s: GameState, p: number): boolean {
  const edges = s.board.edges.filter(e => legalRoad(s, p, e.id)).map(e => ({ edge: e.id }));
  if (anyAdvancingRoad(s, p, edges, true)) return true;
  const myLen = longestRoadLength(s, p);
  return s.longestRoad.holder !== p && myLen >= 3 && myLen + 2 >= Math.max(5, s.longestRoad.length + 1);
}

// ---------- target planning ----------
type Goal = 'city' | 'settlement' | 'dev' | 'road';
function pickGoal(s: GameState, p: number): { goal: Goal; cost: Partial<Hand> } | null {
  const hand = s.players[p].hand;
  const cands: { goal: Goal; cost: Partial<Hand>; bias: number }[] = [];
  const cities = count(s, p, 'city'), sets = count(s, p, 'settlement');
  if (sets > 0 && cities < 4) cands.push({ goal: 'city', cost: COSTS.city, bias: 0 });
  if (sets < 5) {
    if (legalSpots(s, p, true).length) cands.push({ goal: 'settlement', cost: COSTS.settlement, bias: 0 });
    else if (roadCount(s, p) < 15) cands.push({ goal: 'road', cost: COSTS.road, bias: 0.5 });
  }
  if (s.devDeck.length) cands.push({ goal: 'dev', cost: COSTS.dev, bias: 0.6 });
  if (!cands.length) return null;
  cands.sort((a, b) => (missing(hand, a.cost) + a.bias) - (missing(hand, b.cost) + b.bias));
  return cands[0];
}

function chooseDiscard(s: GameState, p: number, smart: boolean, rnd: Rnd): Action {
  let owe = s.discards[p];
  const hand: Hand = { ...s.players[p].hand };
  const cards: Partial<Hand> = {};
  const need = emptyRes();
  if (smart) for (const c of [COSTS.city, COSTS.settlement]) for (const r of RESOURCES) need[r] += c[r] ?? 0;
  while (owe > 0) {
    const have = RESOURCES.filter(r => hand[r] > 0);
    const r = smart ? have.reduce((b, x) => (hand[x] - need[x] > hand[b] - need[b] ? x : b)) : have[Math.floor(rnd() * have.length)];
    hand[r]--; cards[r] = (cards[r] ?? 0) + 1; owe--;
  }
  return { type: 'discard', player: p, cards };
}

function chooseRobber(s: GameState, p: number, smart: boolean, rnd: Rnd): Action {
  const myVP = publicVP(s, p);
  let best: Action | null = null, bestScore = -Infinity;
  const leader = Math.max(...s.players.filter(x => x.id !== p).map(x => publicVP(s, x.id)));
  for (const h of s.board.hexes) {
    if (h.id === s.robber) continue;
    // Friendly Robber (2p): can't block an opponent who openly shows <= 2 VP
    if (h.vertices.some(v => { const b = s.buildings[v]; return !!b && b.owner !== p && robberProtected(s, b.owner); })) continue;
    const pips = pipOf(h.number);
    let score = smart ? 0 : rnd();
    const victims = new Map<number, number>();
    for (const v of h.vertices) {
      const b = s.buildings[v]; if (!b) continue;
      const m = b.kind === 'city' ? 2 : 1;
      if (b.owner === p) { score -= (smart ? 1.6 : 0.5) * pips * m + (smart ? 0 : 5); continue; }
      const vp = publicVP(s, b.owner);
      score += (smart ? pips * m * (1 + 0.12 * vp) * (vp >= leader ? 1.4 : 1) : 0);
      victims.set(b.owner, (victims.get(b.owner) ?? 0) + m);
    }
    const vs = robberVictims(s, h.id, p);
    let victim: number | undefined;
    if (vs.length) {
      if (smart) {
        victim = vs.reduce((b, x) => { const sx = publicVP(s, x) * 3 + total(s.players[x].hand); const sb = publicVP(s, b) * 3 + total(s.players[b].hand); return sx > sb ? x : b; });
        score += 1.5 + total(s.players[victim].hand) * 0.4;
      } else victim = vs[Math.floor(rnd() * vs.length)];
    }
    if (score > bestScore) { bestScore = score; best = { type: 'moveRobber', hex: h.id, victim }; }
  }
  void myVP;
  return best!;
}

/** Score of the best robber move (used to decide whether a Knight is worth playing). */
function robberGain(s: GameState, p: number): number {
  const a = chooseRobber(s, p, true, Math.random) as Extract<Action, { type: 'moveRobber' }>;
  const h = s.board.hexes[a.hex]; const pips = pipOf(h.number);
  let me = 0, them = 0;
  for (const v of h.vertices) { const b = s.buildings[v]; if (!b) continue; const m = b.kind === 'city' ? 2 : 1; if (b.owner === p) me += pips * m; else them += pips * m; }
  // value of un-blocking my own hex
  const cur = s.board.hexes[s.robber]; const cp = pipOf(cur.number); let mine = 0;
  for (const v of cur.vertices) { const b = s.buildings[v]; if (b?.owner === p) mine += cp * (b.kind === 'city' ? 2 : 1); }
  return them - me * 1.5 + mine * 1.2 + (a.victim !== undefined ? 1 : 0);
}

// ---------- setup ----------
/** New World port placement: put the port on the coast of the most productive land (highest pip sum at either corner). */
function choosePort(s: GameState, p: number, legal: Action[], level: BotLevel, rnd: Rnd): Action {
  const ports = legal.filter((a): a is Extract<Action, { type: 'placePort' }> => a.type === 'placePort');
  if (level === 'random' || ports.length <= 1) return ports[Math.floor(rnd() * ports.length)];
  const value = (edge: number) => {
    const ed = s.board.edges[edge]; let best = 0;
    for (const v of [ed.a, ed.b]) {
      let sc = 0;
      for (const h of s.board.vertices[v].hexes) { const x = s.board.hexes[h]; if (x.number) sc += pipOf(x.number) * (x.terrain === 'gold' ? 1.2 : 1); }
      if (sc > best) best = sc;
    }
    return best;
  };
  return pickBy(ports, a => value(a.edge) + rnd() * 0.01);
}

function chooseSetup(s: GameState, p: number, level: BotLevel, rnd: Rnd): Action {
  const smart = level === 'smart';
  if (s.setup.step === 'settlement') {
    const spots = legalSpots(s, p, false);
    let best = spots[0], bs = -Infinity;
    for (const v of spots) { const sc = spotValue(s, p, v, smart) + rnd() * 0.01; if (sc > bs) { bs = sc; best = v; } }
    return { type: 'placeSettlement', vertex: best };
  }
  const last = s.setup.lastVertex!;
  const edges = s.board.vertices[last].edges.filter(e => s.roads[e] === null);
  if (!smart && level === 'random') return { type: 'placeRoad', edge: edges[Math.floor(rnd() * edges.length)] };
  // look at far ends: best legal spot within 1 step beyond
  let best = edges[0], bs = -Infinity;
  for (const e of edges) {
    const ed = s.board.edges[e]; const w = ed.a === last ? ed.b : ed.a;
    const g = { board: s.board, buildings: s.buildings, roads: s.roads };
    let sc = 0;
    for (const cand of [w, ...s.board.vertices[w].neighbors]) if (cand !== last && legalSettlement(g, p, cand, false)) sc = Math.max(sc, spotValue(s, p, cand, smart));
    sc += roadAdvance(s, p, e, v => spotValue(s, p, v, smart)) * 0.02 + rnd() * 0.01; // tie-break toward any legal site within 4 edges
    if (sc > bs) { bs = sc; best = e; }
  }
  return { type: 'placeRoad', edge: best };
}

// ---------- main phase ----------
function smartMain(s: GameState, p: number, legal: Action[], rnd: Rnd): Action {
  const me = s.players[p]; const hand = me.hand;
  const of = <K extends Action['type']>(t: K) => legal.filter((a): a is Extract<Action, { type: K }> => a.type === t);
  const target = s.vpTarget;
  const vp = totalVP(s, p);
  const cities = of('buildCity'), sets = of('placeSettlement'), roads = of('placeRoad');
  const cityV = (a: { vertex: number }) => sumP(vertexPips(s, a.vertex)) * (1 + 0.1 * RESOURCES.reduce((n, r) => n + (vertexPips(s, a.vertex)[r] > 0 && (r === 'ore' || r === 'grain') ? 1 : 0), 0));

  // tactical dev cards
  if (!s.devPlayedThisTurn) {
    const plays = devPlays(s, p);
    const k = plays.find(a => a.type === 'playKnight');
    if (k) {
      const armyGain = me.knightsPlayed + 1 >= 3 && s.largestArmy.holder !== p && me.knightsPlayed + 1 > s.largestArmy.size;
      if (armyGain || robberGain(s, p) >= 3 || me.dev.knight >= 2) return k;
    }
    const rb = plays.find(a => a.type === 'playRoadBuilding');
    if (rb && !sets.length && roadCount(s, p) <= 12 && !(cities.length && missing(hand, COSTS.city) === 0) && rbUseful(s, p)) return rb;
    if (plays.some(a => a.type === 'playYearOfPlenty')) {
      const g = pickGoal(s, p);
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
    if (plays.some(a => a.type === 'playMonopoly')) {
      let bestR: Resource = 'ore', bs = -1;
      const est = emptyRes();
      for (const o of s.players) if (o.id !== p) { const pr = production(s, o.id); for (const r of RESOURCES) est[r] += pr[r] * 1.1 + 0.4 * (total(o.hand) / 5); }
      for (const r of RESOURCES) if (est[r] > bs) { bs = est[r]; bestR = r; }
      if (bs >= 7) return { type: 'playMonopoly', resource: bestR };
    }
  }

  // winning / building
  void vp; void target;
  if (sets.length && count(s, p, 'settlement') < 3) return pickBy(sets, a => spotValue(s, p, a.vertex, true));
  if (cities.length) return pickBy(cities, cityV);
  if (sets.length) return pickBy(sets, a => spotValue(s, p, a.vertex, true));
  const goal = pickGoal(s, p);
  const buy = of('buyDev')[0];
  if (buy && (goal?.goal === 'dev' || missing(hand, COSTS.city) > 0 && hand.ore + hand.grain + hand.wool >= 3 && (hand.grain >= 1 && hand.ore >= 1))) {
    // don't spend ore/grain needed for an imminent city
    const cityClose = count(s, p, 'settlement') > 0 && count(s, p, 'city') < 4 && missing(hand, COSTS.city) <= 1;
    if (!cityClose) return buy;
  }
  if (roads.length) {
    const best = pickBy(roads, a => roadScore(s, p, a.edge, true));
    const noSpot = !legalSpots(s, p, true).length && count(s, p, 'settlement') < 5;
    const advances = roadScore(s, p, best.edge, true) > 0; // leads toward a currently-legal settlement site
    // longest-road push
    const myLen = longestRoadLength(s, p);
    const lr = s.longestRoad.holder !== p && myLen >= 3 && myLen + 1 >= Math.max(5, s.longestRoad.length + 1);
    if (noSpot && advances && hand.brick + hand.lumber >= 2 && hand.brick >= 1) return best;
    if (lr) return longestRoadPick(s, p, roads, true) as typeof best;
    if (noSpot && advances && goal?.goal === 'road') return best;
  }

  // player trade: offer a fair swap for the card the next build is missing (max 1 per turn, none while an offer is open)
  if (!s.trade) {
    const g0 = pickGoal(s, p);
    const offer = proposeTradeFor(s, p, g0?.cost ?? null, rnd);
    if (offer) return offer;
  }

  // bank trades toward goal (bots only play base/Seafarers: bank trades are resource-only there)
  const trades = of('bankTrade').filter(t => (RESOURCES as string[]).includes(t.give) && (RESOURCES as string[]).includes(t.get))
    .map(t => ({ ...t, give: t.give as Resource, get: t.get as Resource }));
  if (trades.length) {
    const g = pickGoal(s, p);
    if (g) {
      const miss = missing(hand, g.cost);
      if (miss > 0) {
        const need = emptyRes(); for (const r of RESOURCES) need[r] = g.cost[r] ?? 0;
        const options = trades.filter(t => (g.cost[t.get] ?? 0) > hand[t.get] && hand[t.give] - tradeRatio(s, p, t.give) >= need[t.give]);
        if (options.length) {
          return pickBy(options, t => (hand[t.give] - need[t.give]) - tradeRatio(s, p, t.give) * 2 + (miss <= 1 ? 2 : 0) + rnd() * 0.01);
        }
      }
    }
    // big hand: convert surplus into ore/grain (cities/dev) to avoid 7-discard
    if (total(hand) > 7) {
      const opts = trades.filter(t => t.get === 'ore' || t.get === 'grain').filter(t => hand[t.give] - tradeRatio(s, p, t.give) >= (t.give === 'ore' || t.give === 'grain' ? 3 : 1));
      if (opts.length) return pickBy(opts, t => hand[t.give] - tradeRatio(s, p, t.give) * 2);
    }
  }
  return { type: 'endTurn' };
}

function greedyMain(s: GameState, p: number, legal: Action[], rnd: Rnd): Action {
  const me = s.players[p];
  const of = <K extends Action['type']>(t: K) => legal.filter((a): a is Extract<Action, { type: K }> => a.type === t);
  if (!s.devPlayedThisTurn && me.dev.knight > 0 && legal.some(a => a.type === 'playKnight')) return { type: 'playKnight' };
  if (!s.devPlayedThisTurn) {
    const y = legal.find(a => a.type === 'playYearOfPlenty') as Extract<Action, { type: 'playYearOfPlenty' }> | undefined;
    if (y) return legal.find(a => a.type === 'playYearOfPlenty' && a.a === 'grain' && a.b === 'ore') ?? y;
    const m = legal.find(a => a.type === 'playMonopoly'); if (m) return { type: 'playMonopoly', resource: RESOURCES[Math.floor(rnd() * 5)] };
    const r = legal.find(a => a.type === 'playRoadBuilding'); if (r) return r;
  }
  const sets = of('placeSettlement'); if (sets.length) return pickBy(sets, a => spotValue(s, p, a.vertex, false));
  const cities = of('buildCity'); if (cities.length) return pickBy(cities, a => spotValue(s, p, a.vertex, false));
  const buy = of('buyDev')[0]; if (buy) return buy;
  const roads = of('placeRoad');
  if (roads.length && roadCount(s, p) < 12 && !legalSpots(s, p, true).length && count(s, p, 'settlement') < 5) {
    const r = pickBy(roads, a => roadScore(s, p, a.edge, false) + rnd() * 0.5);
    if (roadScore(s, p, r.edge, false) > 0) return r; // only toward a legal settlement site
  }
  // naive 4:1 (or whatever ratio) conversion of a big pile into something missing for the next goal
  const g = pickGoal(s, p);
  if (g) {
    const trades = of('bankTrade').filter(t => (RESOURCES as string[]).includes(t.give) && (RESOURCES as string[]).includes(t.get))
      .map(t => ({ ...t, give: t.give as Resource, get: t.get as Resource }))
      .filter(t => (g.cost[t.get] ?? 0) > me.hand[t.get] && me.hand[t.give] - tradeRatio(s, p, t.give) >= (g.cost[t.give] ?? 0));
    if (trades.length) return trades[0];
  }
  return { type: 'endTurn' };
}

function randomMain(legal: Action[], rnd: Rnd): Action {
  const end: Action = { type: 'endTurn' };
  const rest = legal.filter(a => a.type !== 'endTurn' && !(a.type === 'bankTrade' && rnd() < 0.7));
  if (!rest.length || rnd() < 0.3) return end;
  return rest[Math.floor(rnd() * rest.length)];
}

function roadBuildingPick(s: GameState, p: number, legal: Action[], level: BotLevel, rnd: Rnd): Action {
  const roads = legal.filter((a): a is Extract<Action, { type: 'placeRoad' }> => a.type === 'placeRoad');
  if (level === 'random') return roads[Math.floor(rnd() * roads.length)];
  return pickBy(roads, a => roadScore(s, p, a.edge, level === 'smart'));
}

/** Decide an action for player `p`, or null if p has nothing to do. Always returns something from the legal set. */
export function decide(s: GameState, p: number, level: BotLevel, rnd: Rnd = Math.random): Action | null {
  const sea = s.scenario !== 'base';
  const legal = legalActions(s, p, !sea); // Seafarers: ship moves are enumerated lazily by the planner (expensive)
  if (!legal.length) return null;
  const smart = level === 'smart';
  const pick = (): Action => {
    if (sea && s.ck && s.phase === 'main' && level !== 'random') { const a = ckPreMain(s, p, level, legal, rnd); if (a) return a; } // combo: C&K knights/improvements first, then the Seafarers planner
    if (sea && s.phase !== 'discard') { const a = sfDecide(s, p, level, rnd, legal); if (a) return a; }
    switch (s.phase) {
      case 'ports': return choosePort(s, p, legal, level, rnd);
      case 'setup': return chooseSetup(s, p, level, rnd);
      case 'discard': return s.ck ? legal[0] : chooseDiscard(s, p, smart, rnd);
      case 'displace': return legal[Math.floor(rnd() * legal.length)];
      case 'respond': return s.ck ? ckRespondPick(s, p, level, legal, rnd) : legal[0];
      case 'robber': return level === 'random' ? legal[Math.floor(rnd() * legal.length)] : chooseRobber(s, p, smart, rnd);
      case 'roadBuilding': return roadBuildingPick(s, p, legal, level, rnd);
      case 'roll': {
        if (s.ck && level !== 'random') { const al = ckAlchemyPick(s, p, legal); if (al) return al; }
        if (smart) {
          const k = devPlays(s, p).find(a => a.type === 'playKnight');
          // pre-roll knight only if my own hex is robbed
          if (k && robberGain(s, p) >= 5) return k;
        }
        if (level === 'random') { const nonRoll = legal.filter(a => a.type !== 'roll'); if (nonRoll.length && rnd() < 0.15) return nonRoll[Math.floor(rnd() * nonRoll.length)]; }
        return { type: 'roll' };
      }
      case 'sbp': { // Special Building Phase: reuse the main-phase strategy on the build-only legal set; anything else = skip
        const ms: GameState = { ...s, phase: 'main', devPlayedThisTurn: true };
        const pre = s.ck && level !== 'random' ? ckPreMain(ms, p, level, legal, rnd) : null;
        const a = pre ?? (level === 'smart' ? smartMain(ms, p, legal, rnd) : level === 'greedy' ? greedyMain(ms, p, legal, rnd) : randomMain(legal, rnd));
        return SBP_ACTIONS.has(a.type) ? a : { type: 'endTurn' };
      }
      case 'main': {
        if (s.ck && level !== 'random') { const a = level === 'smart' ? ckSmartPre(s, p, legal, rnd) : ckPreMain(s, p, level, legal, rnd); if (a) return a; }
        return level === 'smart' ? smartMain(s, p, legal, rnd) : level === 'greedy' ? greedyMain(s, p, legal, rnd) : randomMain(legal, rnd);
      }
    }
    return legal[0];
  };
  let a: Action;
  try { a = pick(); } catch { a = legal[Math.floor(rnd() * legal.length)]; }
  return a;
}

/**
 * Respond to an open trade offer (from a human or from another bot). `p` receives `t.give` and hands over `t.get`.
 * Smart bots accept when the deal is worth it against their own next build (and refuse to feed a near-winner);
 * greedy bots accept any deal that is not a value loss; random bots flip a coin.
 */
export function decideTrade(s: GameState, p: number, level: BotLevel, rnd: Rnd = Math.random): Action | null {
  const opts = tradeResponses(s, p); if (!opts.length) return null;
  const reject = opts[0]; const accept = opts.find(o => o.type === 'respondTrade' && o.response === 'accept');
  const t = s.trade!;
  if (!accept) return reject;
  if (level === 'random') return rnd() < 0.5 ? accept : reject;
  if (level === 'greedy') return tradeWorth(s, p, t.give, t.get, null) >= 0 ? accept : reject;
  if (publicVP(s, t.from) >= s.vpTarget - 2) return reject; // never feed a player about to win
  const g = pickGoal(s, p);
  // A fair deal (worth >= 0 for the bot's next build — it does not lose ground) is accepted; smart bots
  // decline only deals that set their own build back (or that feed a near-winner, above).
  return tradeWorth(s, p, t.give, t.get, g?.cost ?? null) >= 0 ? accept : reject;
}

/**
 * Next actor on an open offer proposed by a bot: a bot target that has not answered yet, else the proposing bot
 * once every target has answered (it confirms a good acceptance / counter, or cancels). null = waiting on a human
 * target to answer (the hub must not mark a bot as "thinking" and must not stall-fallback while a human decides).
 * Returns null for human-proposed offers too (those are handled by the generic trade-response loop).
 */
export function botTradeSeat(s: GameState, levels: Record<number, BotLevel>): number | null {
  const t = s.trade; if (!t || s.phase !== 'main' || levels[t.from] === undefined) return null;
  for (const p of t.to) if (levels[p] !== undefined && !t.responses[p]) return p;
  // every bot target answered: give human targets their chance to accept/decline/counter before the proposer acts
  if (t.to.some(p => levels[p] === undefined && !t.responses[p])) return null;
  return t.from; // confirm a good acceptance/counter, or cancel when nobody accepted
}

/** What a bot proposer does with the answers to its own offer: confirm a good acceptance / counter, else cancel. */
function botProposerReply(s: GameState, p: number, level: BotLevel, rnd: Rnd): Action | null {
  const t = s.trade; if (!t || t.from !== p) return null;
  if (t.to.some(x => !t.responses[x])) return null; // not every target has answered yet
  const accepts = t.to.filter(x => t.responses[x]?.kind === 'accept');
  if (accepts.length) return level === 'random' && rnd() < 0.3 ? { type: 'cancelTrade' } : { type: 'confirmTrade', with: accepts[0] };
  const counters = t.to.filter(x => t.responses[x]?.kind === 'counter');
  if (counters.length) {
    const g = pickGoal(s, p); const cost = g?.cost ?? null;
    let best = counters[0], bestW = -Infinity;
    for (const x of counters) {
      const r = t.responses[x]!;
      // a counter swaps the terms: the proposer now gives r.give and receives r.get (engine `confirmTrade` semantics)
      const w = tradeWorth(s, p, r.get ?? {}, r.give ?? {}, cost, level === 'smart' ? TRADE_W : undefined);
      if (w > bestW) { bestW = w; best = x; }
    }
    const ok = level === 'smart' ? bestW >= ACCEPT_WORTH : level === 'greedy' ? bestW >= 0 : rnd() < 0.5;
    return ok ? { type: 'confirmTrade', with: best } : { type: 'cancelTrade' };
  }
  return { type: 'cancelTrade' }; // everyone answered and nobody accepted
}

export interface BotStep { player: number; action: Action; fallback?: boolean; auto?: boolean }
/** Next move for any bot in `levels` (player -> level). Validates with the real engine; falls back to random legal, then autoMove. */
export function nextBotStep(s: GameState, levels: Record<number, BotLevel>, rnd: Rnd = Math.random): BotStep | null {
  if (s.phase === 'over') return null;
  // An open offer proposed by a bot: its bot targets answer, then the proposer confirms or cancels. If a human
  // target has not answered yet the offer stays open and no bot acts (wait for the human's accept/decline/counter).
  if (s.trade && s.phase === 'main' && levels[s.trade.from] !== undefined) {
    const seat = botTradeSeat(s, levels);
    if (seat === null) return null;
    const t = s.trade;
    const a = seat !== t.from && !t.responses[seat] ? decideTrade(s, seat, levels[seat], rnd) : botProposerReply(s, t.from, levels[t.from], rnd);
    if (a && apply(s, a).ok) return { player: seat, action: a };
  }
  for (const p of pendingActors(s)) {
    const level = levels[p]; if (!level) continue;
    const a = decide(s, p, level, rnd);
    if (!a) continue;
    if (apply(s, a).ok) return { player: p, action: a };
    const legal = legalActions(s, p).filter(x => apply(s, x).ok);
    if (legal.length) return { player: p, action: legal[Math.floor(rnd() * legal.length)], fallback: true };
    const am = autoMove(s, rnd);
    if (am && apply(s, am).ok) return { player: p, action: am, fallback: true, auto: true };
  }
  // trade responses to open offers
  if (s.trade && s.phase === 'main') {
    for (const p of s.trade.to) {
      const level = levels[p]; if (!level || levels[s.trade.from]) continue; // only react to human proposers
      const a = decideTrade(s, p, level, rnd);
      if (a && apply(s, a).ok) return { player: p, action: a };
    }
  }
  return null;
}
export { defaultDiscard };

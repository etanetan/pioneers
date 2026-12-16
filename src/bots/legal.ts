import { Action, GameState, Hand, RESOURCES, Resource } from '../engine/types';
import {
  COSTS, LIMITS, anyFreeRoute, count, goldDue, legalPortEdges, legalRoad, legalSettlement, legalSetupRoad, legalSetupSettlement, legalSetupShip, legalShip,
  pirateHexes, pirateVictimsAt, portsPlayer, robberHexes, robberProtected, robberVictimsAt, roadCount, setupPlayer, shipCount, shipMoveOptions, tradeRatio,
} from '../engine/game';
import { clothPirateAllowed } from '../engine/sf/cloth';
import { piratesLine } from '../engine/sf/pirates';
import { WONDER_COST, WONDER_LEVELS, wonderOf, wonderRequirement } from '../engine/sf/wonders';

const total = (h: Partial<Hand>) => Object.values(h).reduce((a, b) => a + (b ?? 0), 0);
const afford = (h: Hand, c: Partial<Hand>) => RESOURCES.every(r => h[r] >= (c[r] ?? 0));

/** Players who must act right now (discarders, gold pickers, port placer, setup placer, or current player). */
export function pendingActors(s: GameState): number[] {
  if (s.phase === 'over') return [];
  if (s.phase === 'discard') return Object.keys(s.discards).map(Number);
  if (s.phase === 'gold') return Object.keys(s.sf.gold).map(Number).filter(p => goldDue(s, p) > 0);
  if (s.phase === 'ports') return [portsPlayer(s)];
  if (s.phase === 'setup') return [setupPlayer(s)];
  return [s.current];
}

/** Evenly-spread default discard (used as the legal-generator's single discard candidate). */
export function defaultDiscard(s: GameState, p: number): Action {
  let owe = s.discards[p] ?? 0;
  const hand: Hand = { ...s.players[p].hand };
  const cards: Partial<Hand> = {};
  while (owe > 0) {
    const r = RESOURCES.reduce((best, x) => (hand[x] > hand[best] ? x : best), RESOURCES[0]);
    hand[r]--; cards[r] = (cards[r] ?? 0) + 1; owe--;
  }
  return { type: 'discard', player: p, cards };
}

/** Every multiset of `n` cards the bank can pay (gold picks). */
export function goldPicks(s: GameState, p: number): Action[] {
  const n = goldDue(s, p); const out: Action[] = [];
  const rec = (i: number, left: number, cur: Partial<Hand>) => {
    if (i === RESOURCES.length) { if (left === 0) out.push({ type: 'chooseGold', player: p, cards: { ...cur } }); return; }
    const r = RESOURCES[i];
    for (let k = 0; k <= Math.min(left, s.bank[r]); k++) { if (k) cur[r] = k; else delete cur[r]; rec(i + 1, left - k, cur); }
    delete cur[r];
  };
  if (n > 0) rec(0, n, {});
  return out;
}

export function robberVictims(s: GameState, hex: number, p: number): number[] {
  const v = new Set<number>();
  for (const x of s.board.hexes[hex].vertices) {
    const b = s.buildings[x];
    if (b && b.owner !== p && !robberProtected(s, b.owner) && total(s.players[b.owner].hand) > 0) v.add(b.owner);
  }
  return [...v];
}

/** A Knight may be played as a warship (Pirate Islands) only if the line still has an ordinary ship. */
function knightPlayable(s: GameState, p: number): boolean {
  if (s.scenario !== 'pirates') return s.robber >= 0;
  const line = piratesLine(s, p);
  return !!line && line.edges.some(e => !s.sf.pirates!.warships.includes(e));
}

export function devPlays(s: GameState, p: number): Action[] {
  const me = s.players[p]; const out: Action[] = [];
  if (p !== s.current || !(s.phase === 'roll' || s.phase === 'main')) return out;
  // Pirate Islands: Knights (warships) are not limited to one development card per turn
  if (me.dev.knight > 0 && (!s.devPlayedThisTurn || s.scenario === 'pirates') && knightPlayable(s, p)) out.push({ type: 'playKnight' });
  if (s.devPlayedThisTurn) return out;
  // (the engine also accepts a Road Building card with nowhere to build, which only wastes it: not offered)
  if (me.dev.roadBuilding > 0 && anyFreeRoute(s, p)) out.push({ type: 'playRoadBuilding' });
  if (me.dev.yearOfPlenty > 0) {
    for (const a of RESOURCES) for (const b of RESOURCES) {
      if (a > b) continue; // unordered
      const need = a === b ? 2 : 1;
      if (s.bank[a] >= need && s.bank[b] >= need) out.push({ type: 'playYearOfPlenty', a, b });
    }
  }
  if (me.dev.monopoly > 0) for (const resource of RESOURCES) out.push({ type: 'playMonopoly', resource });
  return out;
}

/** Robber / pirate moves (phase 'robber'). */
function robberActions(s: GameState, p: number): Action[] {
  const out: Action[] = [];
  if (s.robber < 0) { // Pirate Islands: a 7 steals from any player with cards (hex ignored)
    const vs = s.players.filter(x => x.id !== p && total(x.hand) > 0).map(x => x.id);
    if (vs.length) for (const victim of vs) out.push({ type: 'moveRobber', hex: 0, victim });
    else out.push({ type: 'moveRobber', hex: 0 });
    return out;
  }
  for (const h of robberHexes(s)) {
    const vs = robberVictimsAt(s, h, p);
    if (!vs.length) out.push({ type: 'moveRobber', hex: h });
    else for (const victim of vs) out.push({ type: 'moveRobber', hex: h, victim });
  }
  if (s.sf.pirateInPlay && (s.scenario !== 'cloth' || clothPirateAllowed(s, p))) {
    const hexes: (number | null)[] = [...pirateHexes(s)];
    if (s.sf.pirate !== null) hexes.push(null);
    for (const h of hexes) {
      if (h === null) { out.push({ type: 'movePirate', hex: null }); continue; }
      const vs = pirateVictimsAt(s, h, p, false);
      if (!vs.length) out.push({ type: 'movePirate', hex: h }); else for (const victim of vs) out.push({ type: 'movePirate', hex: h, victim });
      if (s.scenario === 'cloth') {
        const cv = pirateVictimsAt(s, h, p, true);
        if (!cv.length) out.push({ type: 'movePirate', hex: h, cloth: true }); else for (const victim of cv) out.push({ type: 'movePirate', hex: h, victim, cloth: true });
      }
    }
  }
  return out;
}

/** Ship moves (expensive to enumerate: every movable ship x every legal destination). */
export function shipMoves(s: GameState, p: number): Action[] {
  const out: Action[] = [];
  if (s.scenario === 'base' || p !== s.current) return out;
  for (const m of shipMoveOptions(s, p)) for (const to of m.to) out.push({ type: 'moveShip', from: m.from, to });
  return out;
}

/** Every action `p` may legally send right now (no player-trade proposals; bots bank-trade only). */
export function legalActions(s: GameState, p: number, withMoves = true): Action[] {
  const out: Action[] = [];
  if (s.phase === 'over') return out;
  const me = s.players[p];
  const sea = s.scenario !== 'base';
  switch (s.phase) {
    case 'ports': {
      if (portsPlayer(s) !== p) return out;
      for (const e of legalPortEdges(s)) out.push({ type: 'placePort', edge: e });
      return out;
    }
    case 'setup': {
      if (setupPlayer(s) !== p) return out;
      if (s.setup.step === 'settlement') {
        for (const v of s.board.vertices) if (legalSetupSettlement(s, p, v.id)) out.push({ type: 'placeSettlement', vertex: v.id });
      } else {
        const last = s.setup.lastVertex!;
        for (const e of s.board.vertices[last].edges) {
          if (legalSetupRoad(s, e)) out.push({ type: 'placeRoad', edge: e });
          if (sea && legalSetupShip(s, e)) out.push({ type: 'placeShip', edge: e });
        }
      }
      return out;
    }
    case 'discard': if (s.discards[p]) out.push(defaultDiscard(s, p)); return out;
    case 'gold': return goldPicks(s, p);
    case 'roll': if (p !== s.current) return out; out.push({ type: 'roll' }, ...devPlays(s, p)); return out;
    case 'robber': return p === s.current ? robberActions(s, p) : out;
    case 'roadBuilding': {
      if (p !== s.current) return out;
      if (roadCount(s, p) < LIMITS.road) for (const e of s.board.edges) if (legalRoad(s, p, e.id)) out.push({ type: 'placeRoad', edge: e.id });
      if (sea && shipCount(s, p) < LIMITS.ship) for (const e of s.board.edges) if (legalShip(s, p, e.id)) out.push({ type: 'placeShip', edge: e.id });
      return out;
    }
    case 'main': {
      if (p !== s.current) return out;
      if (roadCount(s, p) < LIMITS.road && afford(me.hand, COSTS.road)) for (const e of s.board.edges) if (legalRoad(s, p, e.id)) out.push({ type: 'placeRoad', edge: e.id });
      if (sea && shipCount(s, p) < LIMITS.ship && afford(me.hand, COSTS.ship)) for (const e of s.board.edges) if (legalShip(s, p, e.id)) out.push({ type: 'placeShip', edge: e.id });
      if (count(s, p, 'settlement') < LIMITS.settlement && afford(me.hand, COSTS.settlement)) for (const v of s.board.vertices) if (legalSettlement(s, p, v.id, true)) out.push({ type: 'placeSettlement', vertex: v.id });
      if (count(s, p, 'city') < LIMITS.city && afford(me.hand, COSTS.city)) for (const v of s.board.vertices) { const b = s.buildings[v.id]; if (b && b.owner === p && b.kind === 'settlement') out.push({ type: 'buildCity', vertex: v.id }); }
      if (s.devDeck.length && afford(me.hand, COSTS.dev)) out.push({ type: 'buyDev' });
      out.push(...devPlays(s, p));
      if (sea && withMoves) out.push(...shipMoves(s, p));
      for (const give of RESOURCES) {
        const ratio = tradeRatio(s, p, give);
        if (me.hand[give] < ratio) continue;
        for (const get of RESOURCES) if (get !== give && s.bank[get] >= 1) out.push({ type: 'bankTrade', give, get });
      }
      if (s.scenario === 'wonders' && s.sf.wonders) {
        const mine = wonderOf(s, p);
        if (!mine) for (const t of s.sf.wonders.tiles) if (t.owner === null && wonderRequirement(s, p, t.id) === null) out.push({ type: 'claimWonder', wonder: t.id });
        if (mine && mine.level < WONDER_LEVELS && afford(me.hand, WONDER_COST[mine.id])) out.push({ type: 'buildWonderLevel' });
      }
      out.push({ type: 'endTurn' });
      return out;
    }
  }
  return out;
}

/** Responses `p` may send to the currently open trade offer. */
export function tradeResponses(s: GameState, p: number): Action[] {
  const t = s.trade; if (!t || s.phase !== 'main' || !t.to.includes(p) || t.responses[p]) return [];
  const out: Action[] = [{ type: 'respondTrade', player: p, response: 'reject' }];
  if (afford(s.players[p].hand, t.get)) out.push({ type: 'respondTrade', player: p, response: 'accept' });
  return out;
}

export type { Resource };

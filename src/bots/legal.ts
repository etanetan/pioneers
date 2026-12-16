import { Action, GameState, Hand, RESOURCES, Resource } from '../engine/types';
import { COSTS, count, legalRoad, legalSettlement, roadCount, setupPlayer, tradeRatio } from '../engine/game';

const total = (h: Partial<Hand>) => Object.values(h).reduce((a, b) => a + (b ?? 0), 0);
const afford = (h: Hand, c: Partial<Hand>) => RESOURCES.every(r => h[r] >= (c[r] ?? 0));

/** Players who must act right now (discarders, setup placer, or current player). */
export function pendingActors(s: GameState): number[] {
  if (s.phase === 'over') return [];
  if (s.phase === 'discard') return Object.keys(s.discards).map(Number);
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

export function robberVictims(s: GameState, hex: number, p: number): number[] {
  const v = new Set<number>();
  for (const x of s.board.hexes[hex].vertices) {
    const b = s.buildings[x];
    if (b && b.owner !== p && total(s.players[b.owner].hand) > 0) v.add(b.owner);
  }
  return [...v];
}

export function devPlays(s: GameState, p: number): Action[] {
  const me = s.players[p]; const out: Action[] = [];
  if (s.devPlayedThisTurn || p !== s.current || !(s.phase === 'roll' || s.phase === 'main')) return out;
  if (me.dev.knight > 0) out.push({ type: 'playKnight' });
  if (me.dev.roadBuilding > 0 && roadCount(s, p) < 15 && s.board.edges.some(e => legalRoad(s, p, e.id))) out.push({ type: 'playRoadBuilding' });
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

/** Every action `p` may legally send right now (no player-trade proposals; bots bank-trade only). */
export function legalActions(s: GameState, p: number): Action[] {
  const out: Action[] = [];
  if (s.phase === 'over') return out;
  const me = s.players[p];
  switch (s.phase) {
    case 'setup': {
      if (setupPlayer(s) !== p) return out;
      if (s.setup.step === 'settlement') {
        for (const v of s.board.vertices) if (legalSettlement(s, p, v.id, false)) out.push({ type: 'placeSettlement', vertex: v.id });
      } else {
        const last = s.setup.lastVertex!;
        for (const e of s.board.vertices[last].edges) if (s.roads[e] === null) out.push({ type: 'placeRoad', edge: e });
      }
      return out;
    }
    case 'discard': if (s.discards[p]) out.push(defaultDiscard(s, p)); return out;
    case 'roll': if (p !== s.current) return out; out.push({ type: 'roll' }, ...devPlays(s, p)); return out;
    case 'robber': {
      if (p !== s.current) return out;
      for (const h of s.board.hexes) {
        if (h.id === s.robber) continue;
        const vs = robberVictims(s, h.id, p);
        if (!vs.length) out.push({ type: 'moveRobber', hex: h.id });
        else for (const victim of vs) out.push({ type: 'moveRobber', hex: h.id, victim });
      }
      return out;
    }
    case 'roadBuilding': {
      if (p !== s.current) return out;
      for (const e of s.board.edges) if (legalRoad(s, p, e.id)) out.push({ type: 'placeRoad', edge: e.id });
      return out;
    }
    case 'main': {
      if (p !== s.current) return out;
      if (roadCount(s, p) < 15 && afford(me.hand, COSTS.road)) for (const e of s.board.edges) if (legalRoad(s, p, e.id)) out.push({ type: 'placeRoad', edge: e.id });
      if (count(s, p, 'settlement') < 5 && afford(me.hand, COSTS.settlement)) for (const v of s.board.vertices) if (legalSettlement(s, p, v.id, true)) out.push({ type: 'placeSettlement', vertex: v.id });
      if (count(s, p, 'city') < 4 && afford(me.hand, COSTS.city)) for (const v of s.board.vertices) { const b = s.buildings[v.id]; if (b && b.owner === p && b.kind === 'settlement') out.push({ type: 'buildCity', vertex: v.id }); }
      if (s.devDeck.length && afford(me.hand, COSTS.dev)) out.push({ type: 'buyDev' });
      out.push(...devPlays(s, p));
      for (const give of RESOURCES) {
        const ratio = tradeRatio(s, p, give);
        if (me.hand[give] < ratio) continue;
        for (const get of RESOURCES) if (get !== give && s.bank[get] >= 1) out.push({ type: 'bankTrade', give, get });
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

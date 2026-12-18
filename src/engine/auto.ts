import { Action, Cards, COMMODITIES, GameState, RESOURCES, Hand } from './types';
import {
  LIMITS, actorFor, cardCount, cardsList, goldDue, legalPortEdges, legalRoad, playerCardTotal, roadCount, shipCount, legalSetupRoad, legalSetupSettlement, legalSetupShip, legalShip, robberHexes, robberVictimsAt, setupPlayer, total,
} from './game';
import { knightReach } from './ckactions';
import { ckPillageDefault } from './ck';

/**
 * Pick a simple legal action to keep a game moving (turn-timer expiry, fuzz tests).
 * Returns the action plus who must send it, or null if nothing is pending.
 */
export function autoMove(s: GameState, rnd: () => number = Math.random): Action | null {
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  switch (s.phase) {
    case 'over': return null;
    case 'ports': return { type: 'placePort', edge: pick(legalPortEdges(s)) };
    case 'sbp': return { type: 'endTurn' };
    case 'setup': {
      const p = setupPlayer(s);
      if (s.setup.step === 'settlement') {
        const v = pick(s.board.vertices.filter(v => legalSetupSettlement(s, p, v.id)));
        return { type: 'placeSettlement', vertex: v.id };
      }
      const last = s.setup.lastVertex!;
      const roads = s.board.vertices[last].edges.filter(e => legalSetupRoad(s, e));
      if (roads.length) return { type: 'placeRoad', edge: pick(roads) };
      return { type: 'placeShip', edge: pick(s.board.vertices[last].edges.filter(e => legalSetupShip(s, e))) };
    }
    case 'roll': return { type: 'roll' };
    case 'discard': {
      const pid = Number(Object.keys(s.discards)[0]);
      let owe = s.discards[pid];
      // resources, plus commodities in Cities & Knights (CN3087 p.7)
      const cards: Partial<Cards> = {};
      for (const c of cardsList(s)) cards[c] = cardCount(s, pid, c);
      const out: Partial<Cards> = {};
      while (owe > 0) {
        const have = cardsList(s).filter(c => (cards[c] ?? 0) > 0);
        const c = pick(have); cards[c]!--; out[c] = (out[c] ?? 0) + 1; owe--;
      }
      return { type: 'discard', player: pid, cards: out };
    }
    case 'gold': {
      const pid = Number(Object.keys(s.sf.gold)[0]);
      let owe = goldDue(s, pid);
      const bank: Hand = { ...s.bank };
      const cards: Partial<Hand> = {};
      while (owe > 0) {
        const have = RESOURCES.filter(r => bank[r] > 0);
        const r = pick(have); bank[r]--; cards[r] = (cards[r] ?? 0) + 1; owe--;
      }
      return { type: 'chooseGold', player: pid, cards };
    }
    case 'robber': {
      if (s.robber < 0) {
        const vs = s.players.filter(p => p.id !== s.current && total(p.hand) > 0).map(p => p.id);
        return { type: 'moveRobber', hex: 0, victim: vs.length ? pick(vs) : undefined };
      }
      const hex = pick(robberHexes(s));
      const victims = robberVictimsAt(s, hex, s.current);
      return { type: 'moveRobber', hex, victim: victims.length ? pick(victims) : undefined };
    }
    case 'roadBuilding': {
      const only = s.ck?.freeOnly ?? null;
      const e = only === 'ship' || roadCount(s, s.current) >= LIMITS.road ? [] : s.board.edges.filter(e => legalRoad(s, s.current, e.id));
      if (e.length) return { type: 'placeRoad', edge: pick(e).id };
      const sh = only === 'road' || s.scenario === 'base' || shipCount(s, s.current) >= LIMITS.ship ? [] : s.board.edges.filter(e => legalShip(s, s.current, e.id));
      return sh.length ? { type: 'placeShip', edge: pick(sh).id } : { type: 'endTurn' };
    }
    case 'main': return { type: 'endTurn' };
    case 'respond': {
      const ck = s.ck; const q = ck?.queue[0]; if (!ck || !q) return { type: 'endTurn' };
      const greedy = (from: number): Partial<Cards> => { // up to 2 cards from `from`'s hand, biggest pile first
        const have: Record<string, number> = {}; for (const c of cardsList(s)) have[c] = cardCount(s, from, c);
        const out: Partial<Cards> = {};
        for (let n = Math.min(2, playerCardTotal(s, from)); n > 0; n--) {
          const c = cardsList(s).reduce((b, x) => (have[x] > have[b] ? x : b), cardsList(s)[0]); have[c]--; out[c] = (out[c] ?? 0) + 1;
        }
        return out;
      };
      switch (q.kind) {
        case 'draw': return { type: 'ckRespond', deck: (['science', 'trade', 'politics'] as const).find(d => ck.decks[d].length) ?? 'science' };
        case 'pillage': return { type: 'ckRespond', vertex: ckPillageDefault(s, q.player) };
        case 'discardCard': return { type: 'ckRespond', card: ck.hands[q.player][0] };
        case 'harbor': return { type: 'ckRespond', comm: COMMODITIES.find(c => s.players[q.player].comm[c] > 0) ?? 'paper' };
        case 'wedding': return { type: 'ckRespond', cards: greedy(q.player) };
        case 'guild': return { type: 'ckRespond', cards: greedy(q.target) };
        case 'treason': return { type: 'ckRespond', vertex: ck.knights.find(k => k.owner === q.player)?.vertex };
        case 'treasonPlace': return { type: 'ckRespond', vertex: -1 };
        case 'spy': return { type: 'ckRespond', index: -1 };
      }
      return null;
    }
    case 'displace': {
      const d = s.ck?.displaced; if (!d) return { type: 'endTurn' };
      const to = knightReach(s, d.player, d.from).empty;
      return to.length ? { type: 'moveDisplaced', to: pick(to) } : null;
    }
  }
  return null;
}

export const autoActor = (s: GameState, a: Action) => actorFor(s, a);

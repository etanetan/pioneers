import { Action, GameState, RESOURCES, Hand } from './types';
import { actorFor, legalRoad, legalSettlement, setupPlayer } from './game';

/**
 * Pick a simple legal action to keep a game moving (turn-timer expiry, fuzz tests).
 * Returns the action plus who must send it, or null if nothing is pending.
 */
export function autoMove(s: GameState, rnd: () => number = Math.random): Action | null {
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  switch (s.phase) {
    case 'over': return null;
    case 'setup': {
      const p = setupPlayer(s);
      if (s.setup.step === 'settlement') {
        const v = pick(s.board.vertices.filter(v => legalSettlement(s, p, v.id, false)));
        return { type: 'placeSettlement', vertex: v.id };
      }
      const last = s.setup.lastVertex!;
      const e = pick(s.board.vertices[last].edges.filter(e => s.roads[e] === null));
      return { type: 'placeRoad', edge: e };
    }
    case 'roll': return { type: 'roll' };
    case 'discard': {
      const pid = Number(Object.keys(s.discards)[0]);
      let owe = s.discards[pid];
      const hand: Hand = { ...s.players[pid].hand };
      const cards: Partial<Hand> = {};
      while (owe > 0) {
        const have = RESOURCES.filter(r => hand[r] > 0);
        const r = pick(have); hand[r]--; cards[r] = (cards[r] ?? 0) + 1; owe--;
      }
      return { type: 'discard', player: pid, cards };
    }
    case 'robber': {
      const hex = pick(s.board.hexes.filter(h => h.id !== s.robber));
      const victims = new Set<number>();
      for (const v of hex.vertices) {
        const b = s.buildings[v];
        if (b && b.owner !== s.current && Object.values(s.players[b.owner].hand).some(n => n > 0)) victims.add(b.owner);
      }
      return { type: 'moveRobber', hex: hex.id, victim: victims.size ? pick([...victims]) : undefined };
    }
    case 'roadBuilding': {
      const e = s.board.edges.filter(e => legalRoad(s, s.current, e.id));
      return e.length ? { type: 'placeRoad', edge: pick(e).id } : { type: 'endTurn' };
    }
    case 'main': return { type: 'endTurn' };
  }
  return null;
}

export const autoActor = (s: GameState, a: Action) => actorFor(s, a);

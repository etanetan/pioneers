/**
 * Cities & Knights bot extras (slice 2a): improvements, knights, walls, commodity conversion, robber chasing.
 * `ckPreMain` runs before the base-game main-phase logic; it returns an action from `legal` or null to fall through.
 * Heuristics are deliberately small: keep C&K games finishing without illegal moves, not strong play.
 */
import { Action, GameState, Resource } from '../engine/types';
import { ckBarbarianStrength, CK_BARBARIAN_TRACK } from '../engine/ck';
import { cardsList, cardCount } from '../engine/game';
import { pipOf, Rnd } from './common';

type A<K extends Action['type']> = Extract<Action, { type: K }>;

export function ckPreMain(s: GameState, p: number, level: 'greedy' | 'smart', legal: Action[], rnd: Rnd): Action | null {
  const ck = s.ck; if (!ck) return null;
  const of = <K extends Action['type']>(t: K) => legal.filter((a): a is A<K> => a.type === t);
  const me = s.players[p];

  // 1. improvements cost commodities only: always take the cheapest-next track
  const imps = of('improveCity');
  if (imps.length) return imps.reduce((b, x) => (ck.improvements[p][x.track] < ck.improvements[p][b.track] ? x : b));

  // 2. let the base logic build cities/settlements first (they compete for ore/grain/wool)
  if (of('buildCity').length || of('placeSettlement').length) return null;

  // 3. chase the robber off my own hex with an active knight
  const robHex = s.robber >= 0 ? s.board.hexes[s.robber] : null;
  if (robHex && robHex.vertices.some(v => s.buildings[v]?.owner === p)) {
    const chases = of('chaseRobber');
    if (chases.length) {
      const score = (a: A<'chaseRobber'>) => {
        let sc = rnd() * 0.01;
        for (const v of s.board.hexes[a.hex].vertices) { const b = s.buildings[v]; if (!b) continue; const m = (b.kind === 'city' ? 2 : 1) * pipOf(s.board.hexes[a.hex].number); sc += b.owner === p ? -m : m; }
        return sc;
      };
      return chases.reduce((b, x) => (score(x) > score(b) ? x : b));
    }
  }

  // 4. defence: activate knights when the barbarians are close; recruit/promote toward a fair share of the strength needed
  const own = ck.knights.filter(k => k.owner === p);
  const potential = own.reduce((n, k) => n + k.level, 0);
  const want = Math.ceil(ckBarbarianStrength(s) / s.players.length) + (level === 'smart' ? 1 : 0);
  if (ck.barbarian >= CK_BARBARIAN_TRACK - 3) {
    const act = of('activateKnight'); if (act.length) return act[0];
  }
  if (potential < want) {
    const rec = of('recruitKnight');
    if (rec.length) return rec[Math.floor(rnd() * rec.length)];
    const pro = of('promoteKnight');
    if (pro.length) return pro[0];
  }

  // 5. walls protect a big hand from a 7 (smart only)
  if (level === 'smart') {
    const total = cardsList(s).reduce((n, c) => n + cardCount(s, p, c), 0);
    if (total >= 6 && me.hand.brick >= 2) { const w = of('buildWall'); if (w.length) return w[0]; }
  }

  // 6. big hand: turn a surplus card into something useful (commodities 4:1/3:1/2:1, resources via the usual ratios)
  const total = cardsList(s).reduce((n, c) => n + cardCount(s, p, c), 0);
  if (total >= 8) {
    const trades = of('bankTrade').filter(t => !(['paper', 'cloth', 'coin'] as string[]).includes(t.get));
    const comm = trades.filter(t => (['paper', 'cloth', 'coin'] as string[]).includes(t.give));
    const pool = comm.length ? comm : trades;
    if (pool.length) {
      const want2: Resource[] = ['ore', 'grain', 'wool'];
      return pool.find(t => (want2 as string[]).includes(t.get)) ?? pool[0];
    }
  }
  return null;
}

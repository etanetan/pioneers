/**
 * Cities & Knights bot extras (slice 2a): improvements, knights, walls, commodity conversion, robber chasing.
 * `ckPreMain` runs before the base-game main-phase logic; it returns an action from `legal` or null to fall through.
 * Heuristics are deliberately small: keep C&K games finishing without illegal moves, not strong play.
 */
import { Action, GameState, Resource } from '../engine/types';
import { ckBarbarianStrength, CK_BARBARIAN_TRACK } from '../engine/ck';
import { cardsList, cardCount } from '../engine/game';
import { pipOf, Rnd } from './common';
import { ckBankRatio } from '../engine/game';

/** Greedy-level knight timing tunables (kept below the smart planner in cksmart.ts). */
export const CKG = { activateAt: 2, recruitAt: 1, knightTrade: 1 };

type A<K extends Action['type']> = Extract<Action, { type: K }>;

export function ckPreMain(s: GameState, p: number, level: 'greedy' | 'smart', legal: Action[], rnd: Rnd): Action | null {
  const ck = s.ck; if (!ck) return null;
  const of = <K extends Action['type']>(t: K) => legal.filter((a): a is A<K> => a.type === t);
  const me = s.players[p];

  // 0. progress cards are free actions: play the best one first
  const pc = ckProgressPlay(s, p, legal, rnd); if (pc) return pc;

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

  // 3b. Seafarers combo: chase the pirate off my own ships
  if (s.sf.pirateInPlay && s.sf.pirate !== null) {
    const pir = s.sf.pirate;
    const mine = (h: number) => s.board.edges.filter(e => e.hexes.includes(h) && s.sf.ships[e.id] === p).length;
    const theirs = (h: number) => s.board.edges.filter(e => e.hexes.includes(h) && s.sf.ships[e.id] !== null && s.sf.ships[e.id] !== p).length;
    const pc = of('chasePirate');
    if (pc.length && mine(pir) > 0) return pc.reduce((b, x) => ((theirs(x.hex) - 2 * mine(x.hex) + rnd() * 0.01) > (theirs(b.hex) - 2 * mine(b.hex)) ? x : b));
  }

  // 4. defence: activate knights when the barbarians are close; recruit/promote toward a fair share of the strength needed
  const own = ck.knights.filter(k => k.owner === p);
  const potential = own.reduce((n, k) => n + k.level, 0);
  const want = Math.ceil(ckBarbarianStrength(s) / s.players.length) + (level === 'smart' ? 1 : 0);
  const early = level === 'greedy' && ck.barbarian >= CKG.activateAt;
  if (ck.barbarian >= CK_BARBARIAN_TRACK - 3 || early) {
    const act = of('activateKnight'); if (act.length) return act[0];
  }
  const greedyEarly = level === 'greedy' && ck.barbarian >= CKG.recruitAt;
  if (potential < want) {
    const rec = of('recruitKnight');
    if (rec.length) return rec[Math.floor(rnd() * rec.length)];
    const pro = of('promoteKnight');
    if (pro.length) return pro[0];
  }
  // 4b. greedy: knights wanted but a resource is missing (grain to activate, ore+wool to recruit): bank-trade surplus for it
  if (level === 'greedy' && CKG.knightTrade && greedyEarly) {
    const need: Resource[] = [];
    if (ck.barbarian >= CKG.activateAt && own.some(k => !k.active) && me.hand.grain < 1) need.push('grain');
    if (potential < want && !of('recruitKnight').length && !of('promoteKnight').length) { if (me.hand.ore < 1) need.push('ore'); if (me.hand.wool < 1) need.push('wool'); }
    const trades = of('bankTrade');
    for (const r of need) {
      const opts = trades.filter(t => t.get === r && (['brick', 'lumber', 'ore', 'grain', 'wool'] as string[]).includes(t.give) && !need.includes(t.give as Resource))
        .map(t => ({ t, spare: me.hand[t.give as Resource] - ckBankRatio(s, p, t.give as never) }))
        .filter(o => o.spare >= 0);
      if (opts.length) return opts.reduce((b, o) => (o.spare > b.spare ? o : b)).t;
    }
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

/** Rough value of keeping a progress card (higher = keep); used when a bot must discard or choose what to take. */
const CARD_KEEP: Record<string, number> = {
  crane: 9, medicine: 9, merchant: 8, mining: 7, irrigation: 7, resourceMonopoly: 7, wedding: 7, guildDues: 6, engineering: 6, smithing: 6, tradeMonopoly: 5,
  espionage: 5, taxation: 5, roadBuilding: 5, sabotage: 4, commercialHarbor: 4, encouragement: 4, invention: 4, alchemy: 4, intrigue: 3, treason: 3, diplomacy: 2, merchantFleet: 1,
};
const CARD_VAL: Record<string, number> = { ore: 1.2, grain: 1.1, wool: 0.9, brick: 1, lumber: 1, coin: 1.3, paper: 1.3, cloth: 1.3 };

/** Smart/greedy bots: play the most useful progress card (free action), or null. */
export function ckProgressPlay(s: GameState, p: number, legal: Action[], rnd: Rnd): Action | null {
  const plays = legal.filter((a): a is A<'playProgress'> => a.type === 'playProgress');
  if (!plays.length) return null;
  const total = cardsList(s).reduce((n, c) => n + cardCount(s, p, c), 0);
  const scored = plays.filter(a => {
    if (a.card === 'diplomacy') return (s.roads[a.args!.edge!] ?? s.sf.ships[a.args!.edge!]) !== p; // never cut my own network (roads or ships)
    if (a.card === 'merchantFleet') return total >= 8;
    if (a.card === 'smithing' && a.args!.vertices!.length < 2 && plays.some(b => b.card === 'smithing' && b.args!.vertices!.length === 2)) return false;
    return true;
  }).map(a => ({ a, sc: (CARD_KEEP[a.card] ?? 3) + rnd() * 0.5 }));
  if (!scored.length) return null;
  return scored.reduce((b, x) => (x.sc > b.sc ? x : b)).a;
}

/** Alchemy: set the production dice to the sum that pays this bot the most (7 never). */
export function ckAlchemyPick(s: GameState, p: number, legal: Action[]): Action | null {
  const plays = legal.filter((a): a is A<'playProgress'> => a.type === 'playProgress' && a.card === 'alchemy');
  if (!plays.length) return null;
  const gain = (sum: number) => { let g = 0; for (const h of s.board.hexes) if (h.number === sum && h.id !== s.robber) for (const v of h.vertices) { const b = s.buildings[v]; if (b?.owner === p) g += b.kind === 'city' ? 2 : 1; else if (b) g -= 0.3; } return g; };
  const best = plays.reduce((b, x) => { const sx = x.args!.dice![0] + x.args!.dice![1]; const sb = b.args!.dice![0] + b.args!.dice![1]; return sx !== 7 && gain(sx) > (sb === 7 ? -99 : gain(sb)) ? x : b; });
  const bs = best.args!.dice![0] + best.args!.dice![1];
  return bs !== 7 && gain(bs) >= 2 ? best : null;
}

/** Answer a pending progress-card decision (phase 'respond'). */
export function ckRespondPick(s: GameState, p: number, level: 'greedy' | 'smart' | 'random', legal: Action[], rnd: Rnd): Action {
  const ck = s.ck!; const q = ck.queue[0];
  const rs = legal.filter((a): a is A<'ckRespond'> => a.type === 'ckRespond');
  if (level === 'random' || !rs.length) return rs[Math.floor(rnd() * rs.length)] ?? legal[0];
  const best = (score: (a: A<'ckRespond'>) => number) => rs.reduce((b, x) => (score(x) > score(b) ? x : b));
  const cardsScore = (a: A<'ckRespond'>) => Object.entries(a.cards ?? {}).reduce((n, [c, k]) => n + (CARD_VAL[c] ?? 1) * (k ?? 0), 0);
  switch (q.kind) {
    case 'pillage': { // lose the least valuable city: low production, no wall (it is lost too)
      const pips = (v: number) => s.board.vertices[v].hexes.reduce((n, h) => { const x = s.board.hexes[h].number; return n + (x ? 6 - Math.abs(7 - x) : 0); }, 0);
      return best(a => -(pips(a.vertex!) + (s.buildings[a.vertex!]?.wall ? 4 : 0)) + rnd() * 0.01);
    }
    case 'draw': return best(a => (a.deck === 'science' ? 3 : a.deck === 'politics' ? 1 : 0) + rnd() * 0.1);
    case 'discardCard': return best(a => -(CARD_KEEP[a.card!] ?? 3));
    case 'harbor': return best(a => s.players[p].comm[a.comm!] - (CARD_VAL[a.comm!] ?? 1) * 0.1);
    case 'wedding': return best(a => -cardsScore(a));
    case 'guild': return best(cardsScore);
    case 'spy': return best(a => (a.index! < 0 ? -1 : CARD_KEEP[ck.hands[q.target][a.index!]] ?? 3));
    case 'treason': return best(a => -(ck.knights.find(k => k.vertex === a.vertex)?.level ?? 0));
    case 'treasonPlace': return rs.find(a => a.vertex! >= 0) ?? rs[0];
  }
  return rs[0];
}

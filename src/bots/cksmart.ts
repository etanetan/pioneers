/**
 * Smart Cities & Knights main-phase planner (used by `smart` bots only; greedy keeps the old small heuristics in ck.ts).
 * Ideas: focus improvements on one track toward a metropolis, time knight activation for the barbarian attack (and
 * stay out of the lowest-contribution tier), promote before recruiting, pick knight spots that do not block my own
 * expansion, build walls only when a 7 would hurt, and play progress cards with sensible arguments.
 */
import { Action, Commodity, GameState, Improvement, ProgressCard, RESOURCES, Resource } from '../engine/types';
import { CK_BARBARIAN_TRACK, ckBarbarianStrength, ckHandLimit } from '../engine/ck';
import { CK_TRACK_COMMODITY, CK_TRACKS, ckMetropolisAt } from '../engine/ckactions';
import { cardCount, cardsList, ckBankRatio, legalSettlement, publicVP } from '../engine/game';
import { Rnd, pipOf } from './common';
import { spotValue } from './index';
import { proposeCkTrade } from './trade';

type A<K extends Action['type']> = Extract<Action, { type: K }>;

/** Tunables (kept as constants; tuned with scripts/bench.ts --ck). */
export const CKP = {
  activateAt: 2,        // activate knights when the barbarian ship is at this space or later
  wantExtra: 2,         // knights: aim for ceil((cities+1)/players) + this strength
  nonPrimaryMaxLevel: 5, // improve secondary tracks only up to this level while the primary track is unfinished
  wallAtSlack: 1,       // build a wall when hand size >= limit - slack
  topMargin: 1,         // aim to out-muscle the strongest rival's knight total by this much (Defender of Pioneers token)
  knightCap: 6,         // never chase more strength than this
  noImp: 0, noWall: 0, noKnights: 0, noCards: 0,
  convert: 1, resOre: 3,
  bias: { science: 6, politics: 0.4, trade: 0 },
  knightTrade: 1,       // bank-trade for the resource a wanted knight is missing
  fairExtra: 0,         // 1b: aim this far above a fair share of the barbarian strength
  propose: 1,           // propose 1:1 player trades for a missing commodity / knight resource
  recruitAt: 1,         // below this ship position knights are bought only after cities
};

const COMM_TERRAIN: Record<Commodity, string> = { paper: 'lumber', cloth: 'wool', coin: 'ore' };

function commProduction(s: GameState, p: number): Record<Commodity, number> {
  const out: Record<Commodity, number> = { paper: 0, cloth: 0, coin: 0 };
  s.buildings.forEach((b, v) => {
    if (!b || b.owner !== p || b.kind !== 'city') return;
    for (const h of s.board.vertices[v].hexes) {
      const hex = s.board.hexes[h];
      for (const c of Object.keys(out) as Commodity[]) if (hex.terrain === COMM_TERRAIN[c]) out[c] += pipOf(hex.number);
    }
  });
  return out;
}

/** Improvement tracks in the order I want to push them; tracks that can no longer pay off are dropped. */
export function trackPlan(s: GameState, p: number): Improvement[] {
  const ck = s.ck!; const prod = commProduction(s, p); const me = s.players[p];
  const rows = CK_TRACKS.map(t => {
    const lvl = ck.improvements[p][t]; const comm = CK_TRACK_COMMODITY[t];
    const mv = ckMetropolisAt(s, t); const holder = mv >= 0 ? s.buildings[mv]!.owner : null;
    const hl = holder !== null ? ck.improvements[holder][t] : 0;
    let sc = lvl * 2.2 + prod[comm] * 0.5 + me.comm[comm] * 0.5 + (CKP.bias as Record<string, number>)[t];
    let dead = lvl >= 5;
    if (holder === p) dead = true; // already have the metropolis: level 5 buys nothing
    else if (holder !== null && hl >= 5) dead = true;
    else if (holder !== null && lvl < 4) sc -= 5; // would need level 5 to take it
    return { t, sc, dead };
  });
  return rows.filter(r => !r.dead).sort((a, b) => b.sc - a.sc).map(r => r.t);
}

const handTotal = (s: GameState, p: number) => cardsList(s).reduce((n, c) => n + cardCount(s, p, c), 0);

/** Contribution picture if the attack happened now: [my active strength, others' active strengths]. */
function barbPicture(s: GameState, p: number) {
  const ck = s.ck!;
  const contrib = s.players.map(x => ck.knights.filter(k => k.owner === x.id && k.active).reduce((n, k) => n + k.level, 0));
  return { contrib, total: contrib.reduce((a, b) => a + b, 0), barb: ckBarbarianStrength(s) };
}

export function ckSmartPre(s: GameState, p: number, legal: Action[], rnd: Rnd): Action | null {
  const ck = s.ck!; const me = s.players[p];
  const of = <K extends Action['type']>(t: K) => legal.filter((a): a is A<K> => a.type === t);

  // 0. progress cards (free actions)
  const pc = CKP.noCards ? null : ckSmartProgress(s, p, legal, rnd); if (pc) return pc;

  const nCities = s.buildings.filter(b => b && b.owner === p && b.kind === 'city').length;
  const myKnights = ck.knights.filter(k => k.owner === p);
  const near = ck.barbarian >= CK_BARBARIAN_TRACK - 1;       // attack is one ship step away
  const soon = ck.barbarian >= CKP.activateAt;
  const gr = me.hand.grain;

  // 1. activate my knights (highest level first) before the barbarians land; activation costs the same whenever it is done
  if (soon && nCities > 0 && !CKP.noKnights) {
    const act = of('activateKnight').sort((a, b) => lvlAt(ck, b.vertex) - lvlAt(ck, a.vertex));
    if (act.length) return act[0];
  }

  // 1b. not even a fair share of the defence yet and the ship is on its way: knights come before cities
  const pic = barbPicture(s, p);
  const pot = myKnights.reduce((n, k) => n + k.level, 0);
  const fair = Math.max(1, Math.ceil(pic.barb / s.players.length)) + CKP.fairExtra;
  if (ck.barbarian >= CKP.recruitAt && pot < fair && nCities > 0 && !CKP.noKnights) {
    const pro = of('promoteKnight').sort((a, b) => lvlAt(ck, b.vertex) - lvlAt(ck, a.vertex));
    if (pro.length) return pro[0];
    const rec = of('recruitKnight');
    if (rec.length) return pickBy2(rec, a => recruitScore(s, p, a.vertex) + rnd() * 0.01);
  }

  // 1c. knights are wanted but a resource is missing (grain to activate, ore+wool to recruit): swap surplus cards for it
  if (CKP.knightTrade && nCities > 0 && !CKP.noKnights && ck.barbarian >= CKP.recruitAt) {
    const idle = myKnights.some(k => !k.active);
    const need: Resource[] = [];
    if (soon && idle && gr < 1) need.push('grain');
    if (pot < fair && !of('recruitKnight').length && !of('promoteKnight').length) { if (me.hand.ore < 1) need.push('ore'); if (me.hand.wool < 1) need.push('wool'); }
    const trades = of('bankTrade');
    for (const r of need) {
      const opts = trades.filter(x => x.get === r && (RESOURCES as string[]).includes(x.give) && !need.includes(x.give as Resource))
        .map(x => ({ x, spare: me.hand[x.give as Resource] - ratioOf(s, p, x.give) }))
        .filter(o => o.spare >= 0);
      if (opts.length) return opts.reduce((b, o) => (o.spare > b.spare ? o : b)).x;
    }
  }

  // 2. improvements: the planned track first, others only while cheap
  const imps = of('improveCity');
  if (imps.length && !CKP.noImp) {
    const plan = trackPlan(s, p);
    const primary = plan[0];
    const ranked = imps.filter(a => plan.includes(a.track)).sort((a, b) => plan.indexOf(a.track) - plan.indexOf(b.track));
    for (const a of ranked) {
      const lvl = ck.improvements[p][a.track];
      if (a.track === primary || lvl + 1 <= CKP.nonPrimaryMaxLevel || (primary !== undefined && ck.improvements[p][primary] >= 4)) return a;
    }
  }

  // 3. let the base logic build cities/settlements first (they compete for ore/grain/wool)
  if (of('buildCity').length || of('placeSettlement').length) return null;

  // 4. chase the robber off my own hex with an active knight
  const robHex = s.robber >= 0 ? s.board.hexes[s.robber] : null;
  if (robHex && robHex.vertices.some(v => s.buildings[v]?.owner === p)) {
    const chases = of('chaseRobber');
    if (chases.length) {
      const score = (a: A<'chaseRobber'>) => {
        let sc = rnd() * 0.01;
        for (const v of s.board.hexes[a.hex].vertices) { const b = s.buildings[v]; if (!b) continue; const m = (b.kind === 'city' ? 2 : 1) * pipOf(s.board.hexes[a.hex].number); sc += b.owner === p ? -m : m * (1 + 0.1 * publicVP(s, b.owner)); }
        return sc;
      };
      return chases.reduce((b, x) => (score(x) > score(b) ? x : b));
    }
  }

  // 5. build up knights toward a fair share of the strength the barbarians will bring
  const rivalTop = Math.max(0, ...s.players.filter(x => x.id !== p).map(x => ck.knights.filter(k => k.owner === x.id).reduce((n, k) => n + k.level, 0)));
  const want = Math.min(CKP.knightCap, Math.max(2, Math.ceil((pic.barb + 1) / s.players.length) + CKP.wantExtra, rivalTop + CKP.topMargin));
  if (pot < want && nCities > 0 && !CKP.noKnights) {
    const pro = of('promoteKnight').sort((a, b) => lvlAt(ck, b.vertex) - lvlAt(ck, a.vertex));
    if (pro.length) return pro[0];
    const rec = of('recruitKnight');
    if (rec.length) return pickBy2(rec, a => recruitScore(s, p, a.vertex) + rnd() * 0.01);
  }

  // 6. walls protect a big hand from a 7
  const total = handTotal(s, p);
  if (!CKP.noWall && total >= ckHandLimit(s, p) - CKP.wallAtSlack && me.hand.brick >= 2 && ck.walls[p] < 2) { const w = of('buildWall'); if (w.length) return w[0]; }

  // 6b. ask the table for the one card an improvement / knight is short of (player trade, 1:1, once per turn)
  if (nCities > 0 && CKP.propose) {
    const wantRes: Array<'ore' | 'grain' | 'wool'> = [];
    if (!CKP.noKnights && pot < want && !of('recruitKnight').length && !of('promoteKnight').length) { if (me.hand.ore < 1) wantRes.push('ore'); if (me.hand.wool < 1) wantRes.push('wool'); }
    if (!CKP.noKnights && soon && myKnights.some(k => !k.active) && me.hand.grain < 1) wantRes.push('grain');
    const offer = proposeCkTrade(s, p, rnd, wantRes); if (offer) return offer;
  }

  // 7. convert surplus commodities into the track I am climbing, then big hands into ore/grain
  const trades = of('bankTrade');
  const plan = trackPlan(s, p);
  if (plan.length && nCities > 0) {
    const prim = plan[0]; const pcomm = CK_TRACK_COMMODITY[prim];
    const next = ck.improvements[p][prim] + 1;
    const short = next - me.comm[pcomm];
    if (short > 0 && short <= 1 && next <= 5) {
      const opts = trades.filter(t => t.get === pcomm && (['paper', 'cloth', 'coin'] as string[]).includes(t.give))
        .filter(t => { const tr = CK_TRACKS.find(x => CK_TRACK_COMMODITY[x] === t.give)!; const keep = ck.improvements[p][tr] < 4 ? ck.improvements[p][tr] + 1 : 0; return me.comm[t.give as Commodity] - ratioOf(s, p, t.give) >= keep; });
      if (opts.length) return opts[0];
    }
  }
  if (CKP.convert && nCities > 0) {
    const idle = myKnights.filter(k => !k.active).length;
    const reserve: Record<Resource, number> = { ore: CKP.resOre, grain: 2 + idle, wool: 1, brick: 1, lumber: 1 };
    for (const tr of plan.slice(0, CKP.convert >= 2 ? 3 : 1)) {
      const pcomm = CK_TRACK_COMMODITY[tr]; const next = ck.improvements[p][tr] + 1;
      if (next > 5 || me.comm[pcomm] >= next) continue;
      const opts = trades.filter(t => t.get === pcomm && (RESOURCES as string[]).includes(t.give))
        .map(t => ({ t, spare: me.hand[t.give as Resource] - reserve[t.give as Resource] - ratioOf(s, p, t.give) }))
        .filter(x => x.spare >= 0);
      if (opts.length) return opts.reduce((b, x) => (x.spare > b.spare ? x : b)).t;
    }
  }
  return null;
}

const ratioOf = (s: GameState, p: number, give: string) => ckBankRatio(s, p, give as never);

const lvlAt = (ck: NonNullable<GameState['ck']>, v: number) => ck.knights.find(k => k.vertex === v)?.level ?? 0;
function pickBy2<T>(list: T[], f: (x: T) => number): T { let b = list[0], bs = -Infinity; for (const x of list) { const v = f(x); if (v > bs) { bs = v; b = x; } } return b; }

/** Where to stand a new knight: never on a spot I still want to settle; prefer spots that deny opponents and sit by the robber. */
function recruitScore(s: GameState, p: number, v: number): number {
  let sc = 0;
  if (legalSettlement({ board: s.board, buildings: s.buildings, roads: s.roads }, p, v, false)) sc -= spotValue(s, p, v, true) * 0.6;
  else sc += 0.3;
  if (s.ck!.robberActive && s.board.vertices[v].hexes.includes(s.robber)) sc += 0.8;
  // standing on a good spot an opponent could reach is a small plus
  sc += spotValue(s, p, v, false) * 0.05;
  return sc;
}

// ---------- progress cards ----------
const KEEP: Partial<Record<ProgressCard, number>> = {
  medicine: 9, crane: 9, mining: 8, irrigation: 8, merchant: 8, smithing: 7, resourceMonopoly: 7, tradeMonopoly: 6, wedding: 7, guildDues: 6,
  taxation: 6, espionage: 5, roadBuilding: 5, engineering: 5, encouragement: 5, sabotage: 4, commercialHarbor: 4, invention: 4,
  intrigue: 4, treason: 4, diplomacy: 2, merchantFleet: 3,
};

/** Play the most valuable progress card with good arguments (free action), or null. */
export function ckSmartProgress(s: GameState, p: number, legal: Action[], rnd: Rnd): Action | null {
  const plays = legal.filter((a): a is A<'playProgress'> => a.type === 'playProgress');
  if (!plays.length) return null;
  const ck = s.ck!; const me = s.players[p];
  const total = handTotal(s, p); const heldCount = ck.hands[p].length;
  const plan = trackPlan(s, p); const primComm = plan.length ? CK_TRACK_COMMODITY[plan[0]] : null;
  const myProd = (hex: number) => { let m = 0; for (const v of s.board.hexes[hex].vertices) { const b = s.buildings[v]; if (b?.owner === p) m += b.kind === 'city' ? 2 : 1; } return m * pipOf(s.board.hexes[hex].number); };
  const oppProd = (hex: number) => { let m = 0; for (const v of s.board.hexes[hex].vertices) { const b = s.buildings[v]; if (b && b.owner !== p) m += (b.kind === 'city' ? 2 : 1) * (1 + 0.1 * publicVP(s, b.owner)); } return m * pipOf(s.board.hexes[hex].number); };
  const nOthers = s.players.length - 1;
  const oppHold = (f: (id: number) => number) => s.players.reduce((n, o) => n + (o.id === p ? 0 : f(o.id)), 0);

  const scored: { a: A<'playProgress'>; sc: number }[] = [];
  for (const a of plays) {
    const args = a.args ?? {}; let sc = (KEEP[a.card] ?? 3);
    switch (a.card) {
      case 'alchemy': continue; // handled pre-roll
      case 'crane': {
        const t = args.track!; const lvl = ck.improvements[p][t];
        if (!plan.includes(t) || lvl >= 5) continue;
        sc += (plan[0] === t ? 2 : -1) + lvl * 0.5 + ((lvl + 1) === 4 ? 2 : 0);
        break;
      }
      case 'engineering': if (total < ckHandLimit(s, p) - 2 && heldCount < 3) continue; break;
      case 'encouragement': { const idle = ck.knights.filter(k => k.owner === p && !k.active).length; if (!(ck.barbarian >= CKP.activateAt - 1 && idle >= 1) && heldCount < 4) continue; sc += idle; break; }
      case 'smithing': {
        const vs = args.vertices!; if (vs.length < 2 && plays.some(b => b.card === 'smithing' && b.args!.vertices!.length === 2)) continue;
        sc += vs.length * 1.5; break;
      }
      case 'medicine': {
        const v = args.vertex!; sc += 0.1 * [...s.board.vertices[v].hexes].reduce((n, h) => n + pipOf(s.board.hexes[h].number), 0); break;
      }
      case 'merchant': sc += myProd(args.hex!) * 0.3 + (me.hand.wool + me.hand.grain >= 0 ? 0 : 0); break;
      case 'merchantFleet': if (total < 6) continue; sc += cardCount(s, p, args.card as never) * 0.3; break;
      case 'resourceMonopoly': { const r = args.resource!; const n = oppHold(id => Math.min(2, s.players[id].hand[r])); if (n < 2) continue; sc += n * 1.2 - 3 + (r === 'ore' || r === 'grain' ? 1 : 0); break; }
      case 'tradeMonopoly': { const c = args.commodity!; const n = oppHold(id => Math.min(1, s.players[id].comm[c])); if (n < 2) continue; sc += n * 1.2 - 2 + (c === primComm ? 1.5 : 0); break; }
      case 'taxation': { const h = args.hex!; const v = oppProd(h) - myProd(h) * 1.6; if (v < 2) continue; sc += v * 0.4; break; }
      case 'espionage': { const t = args.target!; sc += ck.hands[t].length * 0.8 + publicVP(s, t) * 0.1; break; }
      case 'guildDues': { const t = args.target!; sc += Math.min(2, handTotal(s, t)) * 0.5 + publicVP(s, t) * 0.2; break; }
      case 'wedding': { const n = s.players.filter(o => o.id !== p && publicVP(s, o.id) > publicVP(s, p) && handTotal(s, o.id) > 0).length; if (!n) continue; sc += n * 1.5; break; }
      case 'sabotage': { const n = s.players.filter(o => o.id !== p && publicVP(s, o.id) >= publicVP(s, p) && handTotal(s, o.id) >= 4).length; if (!n) continue; sc += n; break; }
      case 'treason': { const t = args.target!; const best = Math.max(0, ...ck.knights.filter(k => k.owner === t).map(k => k.level)); sc += best * 1.2 + publicVP(s, t) * 0.2 - 2; break; }
      case 'intrigue': { const k = ck.knights.find(x => x.vertex === args.vertex!); sc += (k?.level ?? 1) * 1.2 + (k && k.active ? 1 : 0) - 3; break; }
      case 'diplomacy': { const o = s.roads[args.edge!]; if (o === null || o === p) continue; if (s.longestRoad.holder !== o && publicVP(s, o) < publicVP(s, p)) continue; sc += publicVP(s, o) * 0.3 - 3; break; }
      case 'commercialHarbor': { if (nOthers === 0) continue; sc -= 2; if (total < 3) continue; break; }
      case 'invention': sc -= 1; break;
      case 'irrigation': case 'mining': { const t = a.card === 'irrigation' ? 'grain' : 'ore'; let g = 0; for (const h of s.board.hexes) if (h.terrain === t && h.vertices.some(v => s.buildings[v]?.owner === p)) g += 2; sc += g * 0.5; break; }
      default: break;
    }
    scored.push({ a, sc: sc + rnd() * 0.05 });
  }
  if (!scored.length) return null;
  const best = scored.reduce((b, x) => (x.sc > b.sc ? x : b));
  // clutter guard: hold low-value cards unless the hand is getting full
  if (best.sc < 3 && heldCount < 3) return null;
  return best.a;
}

/** Cards the bot would discard first / keep (used for responses). */
export const smartKeep = (c: ProgressCard) => KEEP[c] ?? 3;

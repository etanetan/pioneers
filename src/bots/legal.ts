import { Action, Cards, COMMODITIES, GameState, Hand, ProgressArgs, ProgressCard, RESOURCES, Resource } from '../engine/types';
import {
  COSTS, LIMITS, anyFreeRoute, apply, cardCount, cardsList, ckBankRatio, commodityTradeRatio, count, goldDue, legalPortEdges, legalRoad, legalSettlement, legalSetupRoad, legalSetupSettlement, legalSetupShip, legalShip,
  pirateHexes, pirateVictimsAt, playerCardTotal, portsPlayer, publicVP, robberHexes, robberProtected, robberVictimsAt, roadCount, setupPlayer, shipCount, shipMoveOptions, tradeRatio,
} from '../engine/game';
import { ckRoadOpen, ckIntrigueTargets, ckInventionHexes, ckPlayableCards } from '../engine/ckprogress';
import { CK_COSTS, CK_MAX_LEVEL, CK_TRACKS, CK_TRACK_COMMODITY, ckFreeCities, ckHasCity, ckImproveCost, ckKnightCanAct, ckKnightCount, ckMetropolisAt, knightReach, merchantSpotError, recruitSpots } from '../engine/ckactions';
import { ckPillageCandidates, CK_KNIGHT_LIMITS, CK_MAX_WALLS } from '../engine/ck';
import { clothPirateAllowed } from '../engine/sf/cloth';
import { SBP_ACTIONS } from '../engine/p56';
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
  if (s.phase === 'displace') return s.ck?.displaced ? [s.ck.displaced.player] : [];
  if (s.phase === 'respond') return s.ck?.queue.length ? [s.ck.queue[0].player] : [];
  if (s.phase === 'setup') return [setupPlayer(s)];
  return [s.current];
}

/** Evenly-spread default discard (used as the legal-generator's single discard candidate). */
export function defaultDiscard(s: GameState, p: number): Action {
  let owe = s.discards[p] ?? 0;
  // resources, plus commodities in Cities & Knights (CN3087 p.7): drop from the biggest pile first
  const kinds = cardsList(s);
  const have: Record<string, number> = {}; for (const c of kinds) have[c] = cardCount(s, p, c);
  const cards: Partial<Cards> = {};
  while (owe > 0) {
    const r = kinds.reduce((best, x) => (have[x] > have[best] ? x : best), kinds[0]);
    if (have[r] <= 0) break;
    have[r]--; cards[r] = (cards[r] ?? 0) + 1; owe--;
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
  return robberVictimsAt(s, hex, p); // engine rule: counts resources + commodities in Cities & Knights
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

/** Progress-card plays the current player may make now (one or a few representative argument sets per card; each is engine-valid). */
export function ckProgressActions(s: GameState, p: number): Action[] {
  const ck = s.ck; const out: Action[] = [];
  if (!ck || p !== s.current) return out;
  const me = s.players[p]; const others = s.players.filter(x => x.id !== p);
  const mine = (h: { vertices: number[] }) => h.vertices.some(v => s.buildings[v]?.owner === p);
  const play = (card: ProgressCard, args?: ProgressArgs): Action => ({ type: 'playProgress', card, args });
  const valid = (a: Action) => apply(s, a).ok;
  for (const card of ckPlayableCards(s, p)) {
    switch (card) {
      case 'alchemy': for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) out.push(play(card, { dice: [a, b] })); break;
      case 'crane': for (const track of CK_TRACKS) { const a = play(card, { track }); if (valid(a)) out.push(a); } break;
      case 'engineering': for (let v = 0; v < s.buildings.length; v++) { const b = s.buildings[v]; if (b && b.owner === p && b.kind === 'city' && !b.wall) { const a = play(card, { vertex: v }); if (valid(a)) out.push(a); } } break;
      case 'medicine': if (me.hand.grain >= 1 && me.hand.ore >= 2) for (let v = 0; v < s.buildings.length; v++) { const b = s.buildings[v]; if (b && b.owner === p && b.kind === 'settlement') { const a = play(card, { vertex: v }); if (valid(a)) out.push(a); } } break;
      case 'invention': {
        const ok = new Set(ckInventionHexes(s)); const pip = (id: number) => 6 - Math.abs(7 - (s.board.hexes[id].number ?? 7));
        const cands: { a: Action; gain: number }[] = [];
        for (const x of s.board.hexes) {
          if (!ok.has(x.id) || !mine(x)) continue;
          for (const y of s.board.hexes) if (ok.has(y.id) && y.id !== x.id && y.number !== x.number && !mine(y)) cands.push({ a: play(card, { hexes: [x.id, y.id] }), gain: pip(y.id) - pip(x.id) });
        }
        cands.sort((u, w) => w.gain - u.gain); out.push(...cands.slice(0, 6).map(c => c.a)); break;
      }
      case 'irrigation': case 'mining': {
        const t = card === 'irrigation' ? 'grain' : 'ore';
        if (s.bank[t] > 0 && s.board.hexes.some(h => h.terrain === t && mine(h))) out.push(play(card));
        break;
      }
      case 'roadBuilding': if (roadCount(s, p) < LIMITS.road && anyFreeRoute(s, p)) out.push(play(card)); break;
      case 'smithing': {
        const ks = ck.knights.filter(k => k.owner === p && valid(play(card, { vertices: [k.vertex] })));
        for (const k of ks) out.push(play(card, { vertices: [k.vertex] }));
        if (ks.length >= 2) { const a = play(card, { vertices: [ks[0].vertex, ks[1].vertex] }); if (valid(a)) out.push(a); }
        break;
      }
      case 'commercialHarbor': {
        const targets = others.filter(o => COMMODITIES.some(c => o.comm[c] > 0));
        const left = { ...me.hand }; const offers: { to: number; give: Resource }[] = [];
        for (const o of targets) { const r = RESOURCES.reduce((b, x) => (left[x] > left[b] ? x : b), RESOURCES[0]); if (left[r] < 1) break; left[r]--; offers.push({ to: o.id, give: r }); }
        if (offers.length) out.push(play(card, { offers }));
        break;
      }
      case 'guildDues': for (const o of others) if (publicVP(s, o.id) > publicVP(s, p) && playerCardTotal(s, o.id) > 0) out.push(play(card, { target: o.id })); break;
      case 'merchant': for (const h of s.board.hexes) if (!merchantSpotError(s, p, h.id)) out.push(play(card, { hex: h.id })); break;
      case 'merchantFleet': for (const c of cardsList(s)) if (cardCount(s, p, c) >= 2) out.push(play(card, { card: c })); break;
      case 'resourceMonopoly': for (const r of RESOURCES) if (others.some(o => o.hand[r] > 0)) out.push(play(card, { resource: r })); break;
      case 'tradeMonopoly': for (const c of COMMODITIES) if (others.some(o => o.comm[c] > 0)) out.push(play(card, { commodity: c })); break;
      case 'diplomacy': for (let e = 0; e < s.roads.length; e++) if (ckRoadOpen(s, e)) out.push(play(card, { edge: e })); break;
      case 'espionage': for (const o of others) if (ck.hands[o.id].length > 0) out.push(play(card, { target: o.id })); break;
      case 'encouragement': if (ck.knights.some(k => k.owner === p && !k.active)) out.push(play(card)); break;
      case 'intrigue': for (const v of ckIntrigueTargets(s, p)) out.push(play(card, { vertex: v })); break;
      case 'taxation': if (ck.robberActive) for (const h of robberHexes(s)) out.push(play(card, { hex: h })); break;
      case 'treason': for (const o of others) if (ck.knights.some(k => k.owner === o.id)) out.push(play(card, { target: o.id })); break;
      case 'wedding': if (others.some(o => publicVP(s, o.id) > publicVP(s, p) && playerCardTotal(s, o.id) > 0)) out.push(play(card)); break;
      case 'sabotage': if (others.some(o => publicVP(s, o.id) >= publicVP(s, p) && playerCardTotal(s, o.id) >= 2)) out.push(play(card)); break;
    }
  }
  return out;
}

/** Answers to the first pending decision of phase 'respond' (C&K progress cards, CN3087 p.10-16). */
export function ckRespondActions(s: GameState, p: number): Action[] {
  const ck = s.ck; const q = ck?.queue[0]; const out: Action[] = [];
  if (!ck || !q || q.player !== p) return out;
  const r = (x: Omit<Extract<Action, { type: 'ckRespond' }>, 'type'>): Action => ({ type: 'ckRespond', ...x });
  switch (q.kind) {
    case 'pillage': { const cs = ckPillageCandidates(s, p); for (const vertex of cs) out.push(r({ vertex })); break; }
    case 'draw': for (const deck of CK_TRACKS) if (ck.decks[deck].length) out.push(r({ deck })); break;
    case 'discardCard': for (const card of new Set(ck.hands[p])) out.push(r({ card })); break;
    case 'harbor': for (const comm of COMMODITIES) if (s.players[p].comm[comm] > 0) out.push(r({ comm })); break;
    case 'treason': for (const k of ck.knights) if (k.owner === p) out.push(r({ vertex: k.vertex })); break;
    case 'treasonPlace': out.push(r({ vertex: -1 })); for (const v of recruitSpots(s, p).slice(0, 8)) out.push(r({ vertex: v })); break;
    case 'wedding': case 'guild': {
      const from = q.kind === 'wedding' ? p : q.target; const need = Math.min(2, playerCardTotal(s, from));
      const have = cardsList(s).filter(c => cardCount(s, from, c) > 0);
      const seen = new Set<string>();
      for (const a of have) for (const b of have) {
        const cards: Partial<Cards> = {}; cards[a] = (cards[a] ?? 0) + 1; if (need === 2) cards[b] = (cards[b] ?? 0) + 1;
        if (need === 2 && a === b && cardCount(s, from, a) < 2) continue;
        const key = JSON.stringify(cards); if (seen.has(key)) continue; seen.add(key); out.push(r({ cards }));
      }
      break;
    }
    case 'spy': out.push(r({ index: -1 })); for (let i = 0; i < ck.hands[q.target].length; i++) out.push(r({ index: i })); break;
  }
  return out;
}

/** Cities & Knights main-phase options: supply trades (resources + commodities), knights, improvements, walls, merchant. */
export function ckMainActions(s: GameState, p: number): Action[] {
  const ck = s.ck; const out: Action[] = []; if (!ck) return out;
  const me = s.players[p];
  const cards = cardsList(s);
  for (const give of cards) {
    const isComm = !(RESOURCES as string[]).includes(give);
    const ratio = ckBankRatio(s, p, give);
    if (cardCount(s, p, give) < ratio) continue;
    for (const get of cards) {
      if (get === give) continue;
      const left = (RESOURCES as string[]).includes(get) ? s.bank[get as Resource] : ck.supply[get as 'paper' | 'cloth' | 'coin'];
      if (left >= 1) out.push({ type: 'bankTrade', give, get });
    }
  }
  const wool1ore1 = me.hand.wool >= 1 && me.hand.ore >= 1;
  if (wool1ore1 && ckKnightCount(s, p, 1) < CK_KNIGHT_LIMITS[1]) for (const v of recruitSpots(s, p)) out.push({ type: 'recruitKnight', vertex: v });
  for (const k of ck.knights) {
    if (k.owner !== p) continue;
    if (wool1ore1 && k.level < 3 && k.promotedTurn !== s.turn && ckKnightCount(s, p, (k.level + 1) as 2 | 3) < CK_KNIGHT_LIMITS[(k.level + 1) as 2 | 3]
      && (k.level < 2 || ck.improvements[p].politics >= 3)) out.push({ type: 'promoteKnight', vertex: k.vertex });
    if (!k.active && me.hand.grain >= CK_COSTS.activate.grain!) out.push({ type: 'activateKnight', vertex: k.vertex });
    if (!ckKnightCanAct(s, k)) continue;
    const reach = knightReach(s, p, k.vertex);
    for (const to of reach.empty) out.push({ type: 'moveKnight', from: k.vertex, to });
    for (const to of reach.enemy) { const v = ck.knights.find(x => x.vertex === to)!; if (v.level < k.level) out.push({ type: 'displaceKnight', from: k.vertex, to }); }
    if (ck.robberActive && s.robber >= 0 && s.board.vertices[k.vertex].hexes.includes(s.robber)) {
      for (const h of robberHexes(s)) {
        const vs = robberVictimsAt(s, h, p);
        if (!vs.length) out.push({ type: 'chaseRobber', from: k.vertex, hex: h });
        else for (const victim of vs) out.push({ type: 'chaseRobber', from: k.vertex, hex: h, victim });
      }
    }
    if (s.sf.pirateInPlay && s.sf.pirate !== null && s.board.vertices[k.vertex].hexes.includes(s.sf.pirate)) { // Seafarers combo: chase the pirate
      for (const h of pirateHexes(s)) {
        if (h === null) continue;
        const vs = pirateVictimsAt(s, h, p, false);
        if (!vs.length) out.push({ type: 'chasePirate', from: k.vertex, hex: h });
        else for (const victim of vs) out.push({ type: 'chasePirate', from: k.vertex, hex: h, victim });
      }
    }
  }
  if (ckHasCity(s, p)) {
    for (const track of CK_TRACKS) {
      const lvl = ck.improvements[p][track];
      if (lvl >= CK_MAX_LEVEL || me.comm[CK_TRACK_COMMODITY[track]] < ckImproveCost(lvl + 1)) continue;
      const next = lvl + 1; const mv = ckMetropolisAt(s, track); const holder = mv >= 0 ? s.buildings[mv]!.owner : null;
      const take = (next === 4 && holder === null) || (next === 5 && (holder === null || (holder !== p && ck.improvements[holder][track] < 5)));
      if (take && !ckFreeCities(s, p).length) continue;
      out.push({ type: 'improveCity', track });
    }
  }
  if (me.hand.brick >= 2 && ck.walls[p] < CK_MAX_WALLS) for (let v = 0; v < s.buildings.length; v++) { const b = s.buildings[v]; if (b && b.owner === p && b.kind === 'city' && !b.wall) out.push({ type: 'buildWall', vertex: v }); }
  if ((ck.merchantPlays[p] ?? 0) > 0) for (const h of s.board.hexes) if (!merchantSpotError(s, p, h.id)) out.push({ type: 'placeMerchant', hex: h.id });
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
    case 'displace': {
      const d = s.ck?.displaced; if (!d || d.player !== p) return out;
      for (const to of knightReach(s, p, d.from).empty) out.push({ type: 'moveDisplaced', to });
      return out;
    }
    case 'gold': return goldPicks(s, p);
    case 'roll': if (p !== s.current) return out; out.push({ type: 'roll' }, ...devPlays(s, p), ...(s.ck ? ckProgressActions(s, p) : [])); return out;
    case 'respond': return ckRespondActions(s, p);
    case 'robber': return p === s.current ? robberActions(s, p) : out;
    case 'roadBuilding': {
      if (p !== s.current) return out;
      const only = s.ck?.freeOnly ?? null; // Diplomacy: a removed road is replaced by a road only, a removed ship by a ship only
      if (only !== 'ship' && roadCount(s, p) < LIMITS.road) for (const e of s.board.edges) if (legalRoad(s, p, e.id)) out.push({ type: 'placeRoad', edge: e.id });
      if (only !== 'road' && sea && shipCount(s, p) < LIMITS.ship) for (const e of s.board.edges) if (legalShip(s, p, e.id)) out.push({ type: 'placeShip', edge: e.id });
      return out;
    }
    case 'sbp': { // 5-6 players Special Building Phase: build / buy a development card / skip — no trades, no card plays
      if (p !== s.current) return out;
      return legalActions({ ...s, phase: 'main' }, p, withMoves).filter(a => SBP_ACTIONS.has(a.type));
    }
    case 'main': {
      if (p !== s.current) return out;
      if (roadCount(s, p) < LIMITS.road && afford(me.hand, COSTS.road)) for (const e of s.board.edges) if (legalRoad(s, p, e.id)) out.push({ type: 'placeRoad', edge: e.id });
      if (sea && shipCount(s, p) < LIMITS.ship && afford(me.hand, COSTS.ship)) for (const e of s.board.edges) if (legalShip(s, p, e.id)) out.push({ type: 'placeShip', edge: e.id });
      if (count(s, p, 'settlement') < LIMITS.settlement && afford(me.hand, COSTS.settlement)) for (const v of s.board.vertices) if (legalSettlement(s, p, v.id, true)) out.push({ type: 'placeSettlement', vertex: v.id });
      if (count(s, p, 'city') < LIMITS.city && afford(me.hand, COSTS.city)) {
        // C&K: a flipped city (no settlement piece left) must be upgraded before any other settlement (CN3087 p.11)
        const flipped = s.ck ? s.buildings.map((x, i) => (x && x.owner === p && x.kind === 'settlement' && x.flipped ? i : -1)).filter(i => i >= 0) : [];
        for (const v of s.board.vertices) { const b = s.buildings[v.id]; if (b && b.owner === p && b.kind === 'settlement' && (!flipped.length || flipped.includes(v.id))) out.push({ type: 'buildCity', vertex: v.id }); }
      }
      if (s.devDeck.length && afford(me.hand, COSTS.dev)) out.push({ type: 'buyDev' });
      out.push(...devPlays(s, p));
      if (sea && withMoves) out.push(...shipMoves(s, p));
      if (s.ck) out.push(...ckMainActions(s, p), ...ckProgressActions(s, p));
      else for (const give of RESOURCES) {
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

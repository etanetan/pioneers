/**
 * Cities & Knights (CN3087) slice 2b: progress cards (draws, hand limit, VP cards, all 25 cards) and the pending-decision queue.
 * See docs/rules/ck.md §10 for citations and the readings picked where the extracted text is ambiguous.
 * game.ts imports this file and this file imports game.ts: only function bodies cross the cycle (nothing runs at load).
 */
import { Action, Card, Cards, COMMODITIES, GameState, Improvement, Knight, ProgressArgs, ProgressCard, RESOURCES, Resource } from './types';
import { ckPillageCandidates, ckPillageCity, CK_CARD_DECK, CK_DECK_LISTS, CK_KNIGHT_LIMITS, CK_PROGRESS_LIMIT, CK_PROGRESS_NAMES, CK_VP_CARDS } from './ck';
import { ckAction, ckKnightCount, merchantSpotError, recruitSpots, startDisplaced, knightAt } from './ckactions';
import { LIMITS, anyFreeRoute, cardCount, cardsList, checkWin, count, playerCardTotal, publicVP, robberHexes, roadCount, shipCount, steal, updateLongestRoad } from './game';
import { shuffle } from './rng';

export const CK_TRACK_LIST: Improvement[] = ['science', 'trade', 'politics'];

/** Shuffle the three progress decks (called once from newGame). */
export function ckInitDecks(s: GameState): void {
  const ck = s.ck!;
  for (const d of CK_TRACK_LIST) {
    const cards: ProgressCard[] = [];
    for (const [c, n] of CK_DECK_LISTS[d]) for (let i = 0; i < n; i++) cards.push(c);
    ck.decks[d] = shuffle(s, cards);
  }
}

/** Progress cards a player holds beyond the limit of 4 (VP cards never count; CN3087 p.10). */
export const ckProgressOver = (s: GameState, p: number): number => Math.max(0, (s.ck?.hands[p].length ?? 0) - CK_PROGRESS_LIMIT);
export const ckVpCardCount = (s: GameState, p: number): number => s.ck?.vpCards[p].length ?? 0;

/** Red die range of a track level: level n draws on 1..n+1 (CN3087 p.8 example: level 2 draws on 1, 2, 3). */
export const ckDrawRange = (level: number): number => (level >= 1 ? Math.min(6, level + 1) : 0);

/** Draw the top card of a deck for p. VP cards are revealed at once; if p is not the current player and is over the limit they must discard. */
export function ckDrawProgress(s: GameState, p: number, deck: Improvement): void {
  const ck = s.ck!; const name = s.players[p].name;
  const card = ck.decks[deck].shift();
  if (!card) { s.log.push(`The ${deck} deck is empty.`); return; }
  if (CK_VP_CARDS.includes(card)) {
    ck.vpCards[p].push(card);
    s.log.push(`${name} draws ${CK_PROGRESS_NAMES[card]} and plays it face up (+1 VP).`);
    return;
  }
  ck.hands[p].push(card);
  s.log.push(`${name} draws a ${deck} progress card.`);
  if (p !== s.current && ckProgressOver(s, p) > 0) ck.queue.push({ kind: 'discardCard', player: p });
}

/** Event die shows a track icon: every player whose cube covers the red die draws, in turn order from the current player (CN3087 p.6). */
export function ckEventDraws(s: GameState): void {
  const ck = s.ck!; const face = ck.eventDie; const red = ck.redDie;
  if (face === null || face === 'ship' || red === null) return;
  const n = s.players.length;
  for (let i = 0; i < n; i++) {
    const id = (s.current + i) % n;
    if (red <= ckDrawRange(ck.improvements[id][face])) ckDrawProgress(s, id, face);
  }
}

const others = (s: GameState, p: number) => { const o: number[] = []; for (let i = 1; i < s.players.length; i++) o.push((p + i) % s.players.length); return o; };
const cardsOf = (s: GameState, p: number): Partial<Cards> => { const o: Partial<Cards> = {}; for (const c of cardsList(s)) { const n = cardCount(s, p, c); if (n) o[c] = n; } return o; };
const sumCards = (h: Partial<Cards>) => Object.values(h).reduce((a, b) => a + (b ?? 0), 0);
function moveCards(s: GameState, from: number, to: number, cards: Partial<Cards>) {
  for (const c of cardsList(s)) {
    const n = cards[c] ?? 0; if (!n) continue;
    if ((COMMODITIES as string[]).includes(c)) { s.players[from].comm[c as 'paper'] -= n; s.players[to].comm[c as 'paper'] += n; }
    else { s.players[from].hand[c as Resource] -= n; s.players[to].hand[c as Resource] += n; }
  }
}
const validCards = (s: GameState, h: Partial<Cards>) => Object.entries(h).every(([k, v]) => (cardsList(s) as string[]).includes(k) && Number.isInteger(v) && (v as number) >= 0);

/** Treason (CN3087 p.16): knight strengths (<= the removed knight's) that `p` still has a piece for; a mighty piece needs no Fortress. */
function treasonLevels(s: GameState, p: number, max: 1 | 2 | 3): (1 | 2 | 3)[] {
  return ([1, 2, 3] as const).filter(l => l <= max && ckKnightCount(s, p, l) < CK_KNIGHT_LIMITS[l]);
}

/** Is the knight's piece-limit and politics requirement met to promote it (free of charge)? */
function promoteError(s: GameState, p: number, k: Knight): string | null {
  const ck = s.ck!;
  if (k.level >= 3) return 'Already a mighty knight';
  if (k.promotedTurn === s.turn) return 'A knight can only be promoted once per turn';
  const next = (k.level + 1) as 2 | 3;
  if (next === 3 && ck.improvements[p].politics < 3) return 'Mighty knights need Politics level 3 (Fortress)';
  if (ckKnightCount(s, p, next) >= CK_KNIGHT_LIMITS[next]) return 'No knights of the next level left';
  return null;
}

/** Is `edge` an "open" road (CN3087 p.15)? One of its ends touches none of its owner's other roads, buildings or knights. */
export function ckRoadOpen(s: GameState, edge: number): boolean {
  // ships obey the road rules (CN3087 p.12): an "open" ship is a ship with a loose end, just like a road
  const o = s.roads[edge] ?? s.sf?.ships[edge] ?? null; if (o === null || o === undefined) return false;
  const e = s.board.edges[edge];
  return [e.a, e.b].some(v => {
    if (s.buildings[v]?.owner === o) return false;
    if (knightAt(s, v)?.owner === o) return false;
    return !s.board.vertices[v].edges.some(x => x !== edge && (s.roads[x] === o || s.sf?.ships[x] === o));
  });
}
/** Intrigue (CN3087 p.15): an opposing knight on an intersection connected to one of your routes (next to one of your roads or ships). */
export function ckIntrigueTargets(s: GameState, p: number): number[] {
  const ck = s.ck; if (!ck) return [];
  return ck.knights.filter(k => k.owner !== p && s.board.vertices[k.vertex].edges.some(e => s.roads[e] === p || s.sf?.ships[e] === p)).map(k => k.vertex);
}
/** Invention (CN3087 p.13): number discs other than 2, 6, 8, 12 may be swapped. */
export const ckInventionHexes = (s: GameState): number[] => s.board.hexes.filter(h => h.number !== null && ![2, 6, 8, 12].includes(h.number)).map(h => h.id);

function harvest(s: GameState, p: number, terrain: Resource): number {
  let got = 0;
  for (const h of s.board.hexes) {
    if (h.terrain !== terrain) continue;
    if (!h.vertices.some(v => s.buildings[v]?.owner === p)) continue;
    const n = Math.min(2, s.bank[terrain]);
    s.bank[terrain] -= n; s.players[p].hand[terrain] += n; got += n;
  }
  s.log.push(`${s.players[p].name} takes ${got} ${terrain}.`);
  return got;
}

/** Cards a player may play right now (card names only; arguments are validated by the reducer). */
export function ckPlayableCards(s: GameState, p: number): ProgressCard[] {
  const ck = s.ck; if (!ck || p !== s.current) return [];
  if (s.phase === 'roll') return ck.hands[p].includes('alchemy') ? ['alchemy'] : [];
  if (s.phase !== 'main') return [];
  return [...new Set(ck.hands[p])].filter(c => c !== 'alchemy');
}

/** `playProgress`: play a card from the current player's hand (CN3087 p.10, p.13-16). */
export function ckPlayProgress(s: GameState, a: Extract<Action, { type: 'playProgress' }>): string | null {
  const ck = s.ck; if (!ck) return 'Not a Cities & Knights game';
  const p = s.current; const me = s.players[p]; const name = me.name; const card = a.card; const args: ProgressArgs = a.args ?? {};
  if (s.phase === 'roll') { if (card !== 'alchemy') return 'Only Alchemy may be played before rolling'; }
  else if (s.phase !== 'main') return 'Cannot play a progress card now';
  else if (card === 'alchemy') return 'Alchemy may only be played before rolling the dice';
  if (CK_VP_CARDS.includes(card)) return 'Victory Point cards are played immediately when drawn';
  if (!ck.hands[p].includes(card)) return 'You do not hold that card';
  const isRes = (r: unknown): r is Resource => (RESOURCES as unknown[]).includes(r);
  const isPlayer = (t: unknown): t is number => Number.isInteger(t) && (t as number) >= 0 && (t as number) < s.players.length && t !== p;
  const label = CK_PROGRESS_NAMES[card];
  const done = () => {
    ck.hands[p].splice(ck.hands[p].indexOf(card), 1);
    ck.decks[CK_CARD_DECK[card]].push(card); // played cards go face down to the bottom of their deck (p.10)
    ck.played++;
    s.log.push(`${name} plays ${label}.`);
  };
  switch (card) {
    case 'alchemy': {
      const d = args.dice;
      if (!d || d.length !== 2 || d.some(x => !Number.isInteger(x) || x < 1 || x > 6)) return 'Pick both production dice (1-6)';
      ck.alchemy = [d[0], d[1]]; done(); return null;
    }
    case 'crane': {
      if (!args.track) return 'Pick a track';
      ck.discount = 'crane';
      const e = ckAction(s, { type: 'improveCity', track: args.track, vertex: args.vertex });
      ck.discount = null; if (e) return e;
      done(); break;
    }
    case 'engineering': {
      if (args.vertex === undefined) return 'Pick a city';
      ck.discount = 'engineering';
      const e = ckAction(s, { type: 'buildWall', vertex: args.vertex });
      ck.discount = null; if (e) return e;
      done(); break;
    }
    case 'invention': {
      const h = args.hexes; if (!h || h.length !== 2 || h[0] === h[1]) return 'Pick two different number discs';
      const ok = ckInventionHexes(s); if (!ok.includes(h[0]) || !ok.includes(h[1])) return 'Discs 2, 6, 8 and 12 cannot be swapped';
      const x = s.board.hexes[h[0]], y = s.board.hexes[h[1]];
      [x.number, y.number] = [y.number, x.number]; // the robber stays where it is
      done(); break;
    }
    case 'irrigation': done(); harvest(s, p, 'grain'); break;
    case 'mining': done(); harvest(s, p, 'ore'); break;
    case 'medicine': {
      const v = args.vertex; const b = v === undefined ? null : s.buildings[v];
      if (v === undefined || !b || b.owner !== p || b.kind !== 'settlement') return 'Pick one of your settlements';
      const flipped = s.buildings.map((x, i) => (x && x.owner === p && x.kind === 'settlement' && x.flipped ? i : -1)).filter(i => i >= 0);
      if (flipped.length && !flipped.includes(v)) return 'Upgrade the flipped city first';
      if (count(s, p, 'city') >= LIMITS.city) return 'No cities left';
      if (me.hand.grain < 1 || me.hand.ore < 2) return 'Medicine upgrades for 1 grain and 2 ore';
      me.hand.grain -= 1; me.hand.ore -= 2; s.bank.grain += 1; s.bank.ore += 2;
      s.buildings[v] = { owner: p, kind: 'city' };
      done(); s.log.push(`${name} upgrades a settlement to a city.`); break;
    }
    case 'roadBuilding': {
      done();
      const left = Math.max(LIMITS.road - roadCount(s, p), 0);
      if (left > 0 && anyFreeRoute(s, p)) { s.afterRobber = 'main'; s.phase = 'roadBuilding'; s.freeRoads = Math.min(2, left); }
      break;
    }
    case 'smithing': {
      const vs = args.vertices ?? [];
      if (vs.length > 2 || new Set(vs).size !== vs.length) return 'Promote one or two different knights';
      for (const v of vs) {
        const k = knightAt(s, v); if (!k || k.owner !== p) return 'You have no knight there';
        const e = promoteError(s, p, k); if (e) return e;
        k.level = (k.level + 1) as 2 | 3; k.promotedTurn = s.turn;
      }
      done(); break;
    }
    case 'commercialHarbor': {
      const offers = args.offers ?? [];
      const seen = new Set<number>(); const used: Partial<Record<Resource, number>> = {};
      for (const o of offers) {
        if (!o || !isPlayer(o.to) || seen.has(o.to) || !isRes(o.give)) return 'One resource offer per other player';
        seen.add(o.to); used[o.give] = (used[o.give] ?? 0) + 1;
        if (me.hand[o.give] < used[o.give]!) return 'You do not hold that many resources to offer';
      }
      done();
      for (const o of offers) {
        if (!COMMODITIES.some(c => s.players[o.to].comm[c] > 0)) { s.log.push(`${s.players[o.to].name} has no commodity: the offer is taken back.`); continue; }
        ck.queue.push({ kind: 'harbor', player: o.to, from: p, give: o.give });
      }
      break;
    }
    case 'guildDues': {
      const t = args.target; if (!isPlayer(t)) return 'Pick another player';
      if (publicVP(s, t) <= publicVP(s, p)) return 'Pick a player with more VPs than you';
      done();
      if (playerCardTotal(s, t) > 0) ck.queue.push({ kind: 'guild', player: p, target: t });
      break;
    }
    case 'merchant': {
      if (args.hex === undefined) return 'Pick a hex';
      const e = merchantSpotError(s, p, args.hex); if (e) return e;
      ck.merchant = { hex: args.hex, owner: p };
      done(); s.log.push(`${name} takes the merchant (1 VP).`); break;
    }
    case 'merchantFleet': {
      const c = args.card; if (!c || !(cardsList(s) as string[]).includes(c)) return 'Pick a resource or commodity';
      ck.fleet = { player: p, card: c as Card };
      done(); s.log.push(`${name} may trade ${c} 2:1 this turn.`); break;
    }
    case 'resourceMonopoly': {
      if (!isRes(args.resource)) return 'Pick a resource';
      done(); let got = 0;
      for (const o of others(s, p)) { const n = Math.min(2, s.players[o].hand[args.resource]); s.players[o].hand[args.resource] -= n; me.hand[args.resource] += n; got += n; }
      s.log.push(`${name} takes ${got} ${args.resource}.`); break;
    }
    case 'tradeMonopoly': {
      const c = args.commodity; if (!c || !COMMODITIES.includes(c)) return 'Pick a commodity';
      done(); let got = 0;
      for (const o of others(s, p)) { const n = Math.min(1, s.players[o].comm[c]); s.players[o].comm[c] -= n; me.comm[c] += n; got += n; }
      s.log.push(`${name} takes ${got} ${c}.`); break;
    }
    case 'diplomacy': {
      const e = args.edge; if (e === undefined || !ckRoadOpen(s, e)) return s.scenario === 'base' ? 'Pick an open road' : 'Pick an open road or ship';
      const isShip = s.roads[e] === null;
      const owner = (isShip ? s.sf.ships[e] : s.roads[e])!;
      done();
      if (isShip) { s.sf.ships[e] = null; s.sf.shipsNew = s.sf.shipsNew.filter(x => x !== e); } else s.roads[e] = null;
      updateLongestRoad(s);
      s.log.push(`${name} removes ${owner === p ? 'their own' : `${s.players[owner].name}'s`} ${isShip ? 'ship' : 'road'}.`);
      // CN3087 p.12: removing a road allows only building a new road, removing a ship only a new ship
      const kind = isShip ? 'ship' : 'road';
      if (owner === p && (isShip ? shipCount(s, p) < LIMITS.ship : roadCount(s, p) < LIMITS.road) && anyFreeRoute(s, p, kind)) {
        s.afterRobber = 'main'; s.phase = 'roadBuilding'; s.freeRoads = 1; ck.freeOnly = kind;
      }
      break;
    }
    case 'espionage': {
      const t = args.target; if (!isPlayer(t)) return 'Pick another player';
      done();
      if (ck.hands[t].length > 0) ck.queue.push({ kind: 'spy', player: p, target: t });
      break;
    }
    case 'encouragement': {
      done();
      for (const k of ck.knights) if (k.owner === p && !k.active) { k.active = true; k.activatedTurn = s.turn; }
      break;
    }
    case 'intrigue': {
      const v = args.vertex; if (v === undefined || !ckIntrigueTargets(s, p).includes(v)) return 'Pick an opposing knight next to one of your roads';
      const k = knightAt(s, v)!;
      done();
      ck.knights = ck.knights.filter(x => x !== k);
      s.log.push(`${name} displaces ${s.players[k.owner].name}'s knight.`);
      startDisplaced(s, k, v);
      break;
    }
    case 'taxation': {
      if (!ck.robberActive) return 'The robber is not active until the first barbarian attack';
      const h = args.hex; if (h === undefined || !robberHexes(s).includes(h)) return 'Must move the robber to a different land hex';
      done(); s.robber = h;
      const victims = new Set<number>();
      for (const v of s.board.hexes[h].vertices) { const b = s.buildings[v]; if (b && b.owner !== p) victims.add(b.owner); }
      for (const t of [...victims].sort((x, y) => x - y)) if (playerCardTotal(s, t) > 0) steal(s, p, t);
      break;
    }
    case 'treason': {
      const t = args.target; if (!isPlayer(t)) return 'Pick another player';
      if (!ck.knights.some(k => k.owner === t)) return 'That player has no knights';
      done(); ck.queue.push({ kind: 'treason', player: t, to: p }); break;
    }
    case 'wedding': {
      done();
      for (const o of others(s, p)) if (publicVP(s, o) > publicVP(s, p) && playerCardTotal(s, o) > 0) ck.queue.push({ kind: 'wedding', player: o, to: p });
      break;
    }
    case 'sabotage': {
      done(); s.discards = {};
      for (const o of others(s, p)) { const n = playerCardTotal(s, o); if (publicVP(s, o) >= publicVP(s, p) && n >= 2) s.discards[o] = Math.floor(n / 2); }
      if (Object.keys(s.discards).length) { ck.sabotage = true; s.afterRobber = 'main'; s.phase = 'discard'; }
      break;
    }
    default: return 'Unknown progress card';
  }
  updateLongestRoad(s); checkWin(s);
  return null;
}

/** Cards `p` could take with Guild Dues / Wedding: exactly min(2, total) of their hand (CN3087 p.14). */
export const ckTakeCount = (s: GameState, from: number): number => Math.min(2, playerCardTotal(s, from));

/** `ckRespond`: answer the first pending decision (the sender is `queue[0].player`; the server authorizes with actorFor). */
export function ckRespond(s: GameState, a: Extract<Action, { type: 'ckRespond' }>): string | null {
  const ck = s.ck; if (!ck) return 'Not a Cities & Knights game';
  if (s.phase !== 'respond' || !ck.queue.length) return 'Nothing to decide right now';
  const q = ck.queue[0]; const who = s.players[q.player];
  switch (q.kind) {
    case 'draw': {
      if (!a.deck || !CK_TRACK_LIST.includes(a.deck)) return 'Pick a deck';
      if (!ck.decks[a.deck].length) return 'That deck is empty';
      ck.queue.shift();
      ckDrawProgress(s, q.player, a.deck);
      if (q.player !== s.current && ckProgressOver(s, q.player) > 0 && !ck.queue.some(x => x.kind === 'discardCard' && x.player === q.player)) ck.queue.unshift({ kind: 'discardCard', player: q.player });
      return null;
    }
    case 'pillage': {
      const cands = ckPillageCandidates(s, q.player);
      if (!cands.length) { ck.queue.shift(); return null; } // nothing left to lose (cannot happen)
      if (a.vertex === undefined || !cands.includes(a.vertex)) return 'Pick one of your cities without a metropolis';
      ck.queue.shift();
      ckPillageCity(s, q.player, a.vertex);
      return null;
    }
    case 'discardCard': {
      const c = a.card; if (!c || !ck.hands[q.player].includes(c)) return 'Pick a card you hold';
      ck.hands[q.player].splice(ck.hands[q.player].indexOf(c), 1);
      ck.decks[CK_CARD_DECK[c]].push(c);
      s.log.push(`${who.name} discards a progress card.`);
      if (ckProgressOver(s, q.player) <= 0) ck.queue.shift();
      return null;
    }
    case 'harbor': {
      const c = a.comm; if (!c || !COMMODITIES.includes(c) || who.comm[c] < 1) return 'Pick a commodity you hold';
      const from = s.players[q.from];
      if (from.hand[q.give] < 1) { ck.queue.shift(); return null; }
      who.comm[c]--; from.comm[c]++; from.hand[q.give]--; who.hand[q.give]++;
      s.log.push(`${who.name} swaps a ${c} for ${from.name}'s ${q.give}.`);
      ck.queue.shift(); return null;
    }
    case 'wedding': {
      const cards = a.cards ?? {}; const need = ckTakeCount(s, q.player);
      if (!validCards(s, cards) || sumCards(cards) !== need) return `Give exactly ${need} card${need === 1 ? '' : 's'}`;
      if (cardsList(s).some(c => (cards[c] ?? 0) > cardCount(s, q.player, c))) return 'You do not hold those cards';
      moveCards(s, q.player, q.to, cards);
      s.log.push(`${who.name} gives ${s.players[q.to].name} ${need} card${need === 1 ? '' : 's'} (wedding gift).`);
      ck.queue.shift(); return null;
    }
    case 'treason': {
      const v = a.vertex; const k = v === undefined ? undefined : knightAt(s, v);
      if (!k || k.owner !== q.player) return 'Pick one of your knights';
      ck.knights = ck.knights.filter(x => x !== k);
      s.log.push(`${who.name} loses a knight to treason.`);
      ck.queue.shift();
      if (treasonLevels(s, q.to, k.level).length && recruitSpots(s, q.to).length) ck.queue.unshift({ kind: 'treasonPlace', player: q.to, level: k.level, active: k.active });
      return null;
    }
    case 'treasonPlace': {
      if (a.vertex === undefined || a.vertex < 0) { ck.queue.shift(); return null; }
      if (!recruitSpots(s, q.player).includes(a.vertex)) return 'A knight must stand on an empty intersection next to your road';
      const lvl = a.level ?? (treasonLevels(s, q.player, q.level).pop() as 1 | 2 | 3); // default: the strongest piece allowed
      if (!treasonLevels(s, q.player, q.level).includes(lvl)) return 'No such knight piece left, or stronger than the removed knight';
      ck.knights.push({ owner: q.player, vertex: a.vertex, level: lvl, active: q.active });
      s.log.push(`${who.name} places a deserter knight.`);
      ck.queue.shift(); return null;
    }
    case 'guild': {
      const cards = a.cards ?? {}; const need = ckTakeCount(s, q.target);
      if (!validCards(s, cards) || sumCards(cards) !== need) return `Take exactly ${need} card${need === 1 ? '' : 's'}`;
      if (cardsList(s).some(c => (cards[c] ?? 0) > cardCount(s, q.target, c))) return 'They do not hold those cards';
      moveCards(s, q.target, q.player, cards);
      s.log.push(`${who.name} collects ${need} card${need === 1 ? '' : 's'} from ${s.players[q.target].name} (Guild Dues).`);
      ck.queue.shift(); return null;
    }
    case 'spy': {
      ck.queue.shift();
      const i = a.index;
      if (i === undefined || i < 0) { s.log.push(`${who.name} takes nothing.`); return null; }
      const hand = ck.hands[q.target];
      if (i >= hand.length) { ck.queue.unshift(q); return 'Pick one of their cards'; }
      const [c] = hand.splice(i, 1); ck.hands[q.player].push(c);
      s.log.push(`${who.name} takes a progress card from ${s.players[q.target].name}.`);
      return null;
    }
  }
}

/** A decision with only one sensible answer is made for the player (single commodity type, hand too small to choose, ...). */
function autoAnswer(s: GameState, q: NonNullable<GameState['ck']>['queue'][number]): Action | null {
  switch (q.kind) {
    case 'wedding': {
      if (playerCardTotal(s, q.player) > 2) return null;
      return { type: 'ckRespond', cards: cardsOf(s, q.player) };
    }
    case 'harbor': {
      const have = COMMODITIES.filter(c => s.players[q.player].comm[c] > 0);
      if (have.length === 1) return { type: 'ckRespond', comm: have[0] };
      if (have.length === 0) return { type: 'ckRespond', comm: 'paper' }; // no commodity left: handled as a no-op below
      return null;
    }
    case 'treason': {
      const ks = s.ck!.knights.filter(k => k.owner === q.player);
      return ks.length === 1 ? { type: 'ckRespond', vertex: ks[0].vertex } : null;
    }
    case 'guild': return playerCardTotal(s, q.target) <= 2 ? { type: 'ckRespond', cards: cardsOf(s, q.target) } : null;
    case 'spy': return s.ck!.hands[q.target].length === 1 ? { type: 'ckRespond', index: 0 } : null;
    case 'discardCard': return null;
    default: return null;
  }
}

/** Keep `phase` consistent with the decision queue and resolve forced answers. Called after every successful reducer step. */
export function ckSettle(s: GameState): void {
  const ck = s.ck; if (!ck || s.phase === 'over') return;
  for (let guard = 0; guard < 64; guard++) {
    if (!ck.queue.length) { if (s.phase === 'respond') s.phase = 'main'; return; }
    if (s.phase !== 'main' && s.phase !== 'respond') return; // wait until the current robber/discard/gold/displace step is over
    s.phase = 'respond';
    const q = ck.queue[0];
    if (q.kind === 'harbor' && !COMMODITIES.some(c => s.players[q.player].comm[c] > 0)) { ck.queue.shift(); continue; }
    const a = autoAnswer(s, q) as Extract<Action, { type: 'ckRespond' }> | null;
    if (!a) return;
    if (ckRespond(s, a)) { ck.queue.shift(); continue; } // cannot happen; never wedge the game
  }
}

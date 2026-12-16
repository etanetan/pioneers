import {
  Action, Building, DevHand, DevType, GameState, Hand, Player, RESOURCES, Resource, Result,
} from './types';
import { generateBoard } from './board';
import { randInt, shuffle } from './rng';

export const COLORS = ['#d9534f', '#3b82c4', '#e8a33d', '#4aa36b'];
export const COSTS = {
  road: { brick: 1, lumber: 1 } as Partial<Hand>,
  settlement: { brick: 1, lumber: 1, wool: 1, grain: 1 } as Partial<Hand>,
  city: { ore: 3, grain: 2 } as Partial<Hand>,
  dev: { ore: 1, wool: 1, grain: 1 } as Partial<Hand>,
};
const LIMITS = { settlement: 5, city: 4, road: 15 };
const emptyHand = (): Hand => ({ brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 });
const emptyDev = (): DevHand => ({ knight: 0, victoryPoint: 0, roadBuilding: 0, yearOfPlenty: 0, monopoly: 0 });
const total = (h: Partial<Hand>) => Object.values(h).reduce((a, b) => a + (b ?? 0), 0);
const canAfford = (h: Hand, c: Partial<Hand>) => RESOURCES.every(r => h[r] >= (c[r] ?? 0));

export interface GameOptions { vpTarget?: number }
export function newGame(seed: number, names: string[], opts: GameOptions = {}): GameState {
  if (names.length < 3 || names.length > 4) throw new Error('3-4 players');
  const s: GameState = {
    seed, rng: seed >>> 0, board: null as never, players: [], buildings: [], roads: [], robber: 0,
    bank: { brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19 }, devDeck: [],
    phase: 'setup', current: 0, turn: 0, setup: { index: 0, step: 'settlement', lastVertex: null },
    dice: null, discards: {}, afterRobber: 'main', freeRoads: 0, devPlayedThisTurn: false,
    longestRoad: { holder: null, length: 0 }, largestArmy: { holder: null, size: 0 },
    winner: null, vpTarget: opts.vpTarget ?? 10, trade: null, tradeSeq: 0, log: [],
  };
  s.board = generateBoard(s);
  s.buildings = s.board.vertices.map(() => null);
  s.roads = s.board.edges.map(() => null);
  s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id;
  s.players = names.map((name, id): Player => ({ id, name, color: COLORS[id], hand: emptyHand(), dev: emptyDev(), newDev: emptyDev(), knightsPlayed: 0 }));
  const deck: DevType[] = [
    ...Array(14).fill('knight'), ...Array(5).fill('victoryPoint'),
    ...Array(2).fill('roadBuilding'), ...Array(2).fill('yearOfPlenty'), ...Array(2).fill('monopoly'),
  ];
  s.devDeck = shuffle(s, deck);
  s.log.push('Game started. Setup: place a settlement and a road.');
  return s;
}

/** Who must send this action (server uses this to authorize). */
export function actorFor(s: GameState, a: Action): number {
  if (a.type === 'discard' || a.type === 'respondTrade') return a.player;
  if (s.phase === 'setup') return setupPlayer(s);
  return s.current;
}

/** Setup order: 0..n-1 then n-1..0. */
export function setupPlayer(s: GameState): number {
  const n = s.players.length; const i = s.setup.index;
  return i < n ? i : 2 * n - 1 - i;
}

// ---------- queries ----------
export function count(s: GameState, p: number, kind: 'settlement' | 'city'): number {
  return s.buildings.filter(b => b && b.owner === p && b.kind === kind).length;
}
export function roadCount(s: GameState, p: number): number { return s.roads.filter(r => r === p).length; }

export function publicVP(s: GameState, p: number): number {
  return count(s, p, 'settlement') + 2 * count(s, p, 'city')
    + (s.longestRoad.holder === p ? 2 : 0) + (s.largestArmy.holder === p ? 2 : 0);
}
export function totalVP(s: GameState, p: number): number {
  const pl = s.players[p];
  return publicVP(s, p) + pl.dev.victoryPoint + pl.newDev.victoryPoint;
}

type Geo = Pick<GameState, 'board' | 'buildings' | 'roads'>;
export function legalSettlement(s: Geo, p: number, v: number, needRoad: boolean): boolean {
  const vx = s.board.vertices[v];
  if (!vx || s.buildings[v]) return false;
  if (vx.neighbors.some(n => s.buildings[n])) return false;
  if (needRoad && !vx.edges.some(e => s.roads[e] === p)) return false;
  return true;
}
export function legalRoad(s: Geo, p: number, e: number): boolean {
  const ed = s.board.edges[e];
  if (!ed || s.roads[e] !== null) return false;
  return [ed.a, ed.b].some(v => {
    const b = s.buildings[v];
    if (b && b.owner === p) return true;
    if (b) return false; // blocked by opponent
    return s.board.vertices[v].edges.some(x => s.roads[x] === p);
  });
}
function legalSetupRoad(s: GameState, e: number): boolean {
  const ed = s.board.edges[e];
  return !!ed && s.roads[e] === null && s.setup.lastVertex !== null && (ed.a === s.setup.lastVertex || ed.b === s.setup.lastVertex);
}

export function tradeRatio(s: Geo, p: number, r: Resource): number {
  let ratio = 4;
  for (const h of s.board.harbors) {
    const e = s.board.edges[h.edge];
    if (![e.a, e.b].some(v => s.buildings[v]?.owner === p)) continue;
    if (h.type === 'any') ratio = Math.min(ratio, 3);
    else if (h.type === r) ratio = Math.min(ratio, 2);
  }
  return ratio;
}

export function longestRoadLength(s: GameState, p: number): number {
  const used = new Set<number>();
  let best = 0;
  const dfs = (v: number, len: number) => {
    best = Math.max(best, len);
    for (const e of s.board.vertices[v].edges) {
      if (s.roads[e] !== p || used.has(e)) continue;
      const ed = s.board.edges[e]; const w = ed.a === v ? ed.b : ed.a;
      used.add(e);
      const b = s.buildings[w];
      if (b && b.owner !== p) best = Math.max(best, len + 1);
      else dfs(w, len + 1);
      used.delete(e);
    }
  };
  for (const v of s.board.vertices) {
    // a road chain can't pass through an opponent building at the start either
    dfs(v.id, 0);
  }
  return best;
}

function updateLongestRoad(s: GameState) {
  const lens = s.players.map(p => longestRoadLength(s, p.id));
  const max = Math.max(...lens);
  const h = s.longestRoad.holder;
  if (h !== null && lens[h] === max && max >= 5) { s.longestRoad.length = max; return; }
  const top = lens.map((l, i) => (l === max ? i : -1)).filter(i => i >= 0);
  if (max >= 5 && top.length === 1) {
    if (h !== top[0]) s.log.push(`${s.players[top[0]].name} takes Longest Road (${max}).`);
    s.longestRoad = { holder: top[0], length: max };
  } else {
    if (h !== null) s.log.push('Longest Road is now unclaimed.');
    s.longestRoad = { holder: null, length: max >= 5 ? max : 0 };
  }
}
function updateLargestArmy(s: GameState) {
  const p = s.players[s.current];
  if (p.knightsPlayed >= 3 && p.knightsPlayed > s.largestArmy.size && s.largestArmy.holder !== s.current) {
    s.largestArmy = { holder: s.current, size: p.knightsPlayed };
    s.log.push(`${p.name} takes Largest Army.`);
  } else if (s.largestArmy.holder === s.current) s.largestArmy.size = p.knightsPlayed;
}
function checkWin(s: GameState) {
  if (s.phase === 'setup') return;
  if (totalVP(s, s.current) >= s.vpTarget) { s.phase = 'over'; s.winner = s.current; s.log.push(`${s.players[s.current].name} wins!`); }
}

/** Reject unknown keys / non-integer counts (e.g. {knight:1}) that would otherwise slip past RESOURCES-only loops. */
const malformed = (h: Partial<Hand>) => Object.entries(h).some(([k, v]) => !RESOURCES.includes(k as Resource) || !Number.isInteger(v));
function checkTradeTerms(give: Partial<Hand>, get: Partial<Hand>): string | null {
  if (malformed(give) || malformed(get)) return 'Bad amount';
  if (total(give) < 1 || total(get) < 1) return 'Trade must give and get something';
  for (const r of RESOURCES) {
    if ((give[r] ?? 0) < 0 || (get[r] ?? 0) < 0) return 'Bad amount';
    if ((give[r] ?? 0) > 0 && (get[r] ?? 0) > 0) return 'Cannot swap same resource';
  }
  return null;
}

function pay(s: GameState, p: number, cost: Partial<Hand>) {
  for (const r of RESOURCES) { const n = cost[r] ?? 0; s.players[p].hand[r] -= n; s.bank[r] += n; }
}

// ---------- reducer ----------
export function apply(state: GameState, action: Action): Result {
  const s: GameState = structuredClone(state);
  try {
    const err = step(s, action);
    if (err) return { ok: false, error: err };
    return { ok: true, state: s };
  } catch (e) { return { ok: false, error: String(e) }; }
}

function step(s: GameState, a: Action): string | null {
  if (s.phase === 'over') return 'Game is over';
  const me = s.players[s.current];
  const name = me.name;

  if (a.type === 'discard') {
    if (s.phase !== 'discard') return 'Not discarding';
    const owe = s.discards[a.player];
    if (!owe) return 'Player does not need to discard';
    const pl = s.players[a.player];
    if (malformed(a.cards) || RESOURCES.some(r => (a.cards[r] ?? 0) < 0)) return 'Bad amount';
    if (total(a.cards) !== owe) return `Must discard exactly ${owe}`;
    if (!canAfford(pl.hand, a.cards)) return 'Not enough cards';
    for (const r of RESOURCES) { const n = a.cards[r] ?? 0; if (n < 0) return 'Bad amount'; pl.hand[r] -= n; s.bank[r] += n; }
    delete s.discards[a.player];
    s.log.push(`${pl.name} discards ${owe}.`);
    if (Object.keys(s.discards).length === 0) { s.phase = 'robber'; s.afterRobber = 'main'; }
    return null;
  }

  switch (a.type) {
    case 'placeSettlement': {
      if (s.phase === 'setup') {
        if (s.setup.step !== 'settlement') return 'Place a road';
        const p = setupPlayer(s);
        if (!legalSettlement(s, p, a.vertex, false)) return 'Illegal settlement spot';
        s.buildings[a.vertex] = { owner: p, kind: 'settlement' };
        s.setup.step = 'road'; s.setup.lastVertex = a.vertex;
        if (s.setup.index >= s.players.length) { // second settlement: collect resources
          for (const h of s.board.vertices[a.vertex].hexes) {
            const t = s.board.hexes[h].terrain;
            if (t !== 'desert' && s.bank[t] > 0) { s.players[p].hand[t]++; s.bank[t]--; }
          }
        }
        return null;
      }
      if (s.phase !== 'main') return 'Cannot build now';
      if (count(s, s.current, 'settlement') >= LIMITS.settlement) return 'No settlements left';
      if (!canAfford(me.hand, COSTS.settlement)) return 'Cannot afford settlement';
      if (!legalSettlement(s, s.current, a.vertex, true)) return 'Illegal settlement spot';
      pay(s, s.current, COSTS.settlement);
      s.buildings[a.vertex] = { owner: s.current, kind: 'settlement' };
      s.log.push(`${name} builds a settlement.`);
      updateLongestRoad(s); checkWin(s);
      return null;
    }
    case 'placeRoad': {
      if (s.phase === 'setup') {
        if (s.setup.step !== 'road') return 'Place a settlement';
        if (!legalSetupRoad(s, a.edge)) return 'Road must touch your new settlement';
        const p = setupPlayer(s);
        s.roads[a.edge] = p;
        s.setup.step = 'settlement'; s.setup.lastVertex = null; s.setup.index++;
        if (s.setup.index >= 2 * s.players.length) {
          s.phase = 'roll'; s.current = 0; s.turn = 1; s.log.push('Setup complete. Roll the dice!');
        } else s.current = setupPlayer(s);
        updateLongestRoad(s);
        return null;
      }
      if (roadCount(s, s.current) >= LIMITS.road) return 'No roads left';
      if (s.phase === 'roadBuilding') {
        if (!legalRoad(s, s.current, a.edge)) return 'Illegal road spot';
        s.roads[a.edge] = s.current; s.freeRoads--;
        if (s.freeRoads <= 0 || roadCount(s, s.current) >= LIMITS.road || !s.board.edges.some(e => legalRoad(s, s.current, e.id))) { s.phase = s.afterRobber; s.freeRoads = 0; }
        updateLongestRoad(s); checkWin(s);
        return null;
      }
      if (s.phase !== 'main') return 'Cannot build now';
      if (!canAfford(me.hand, COSTS.road)) return 'Cannot afford road';
      if (!legalRoad(s, s.current, a.edge)) return 'Illegal road spot';
      pay(s, s.current, COSTS.road);
      s.roads[a.edge] = s.current;
      updateLongestRoad(s); checkWin(s);
      return null;
    }
    case 'roll': {
      if (s.phase !== 'roll') return 'Cannot roll now';
      const d1 = randInt(s, 6) + 1, d2 = randInt(s, 6) + 1;
      s.dice = [d1, d2];
      const sum = d1 + d2;
      s.log.push(`${name} rolls ${sum}.`);
      if (sum === 7) {
        s.discards = {};
        for (const p of s.players) { const n = total(p.hand); if (n > 7) s.discards[p.id] = Math.floor(n / 2); }
        s.afterRobber = 'main';
        s.phase = Object.keys(s.discards).length ? 'discard' : 'robber';
      } else { produce(s, sum); s.phase = 'main'; }
      return null;
    }
    case 'moveRobber': {
      if (s.phase !== 'robber') return 'Cannot move robber now';
      if (a.hex === s.robber || !s.board.hexes[a.hex]) return 'Must move robber to a different hex';
      s.robber = a.hex;
      const victims = new Set<number>();
      for (const v of s.board.hexes[a.hex].vertices) {
        const b = s.buildings[v];
        if (b && b.owner !== s.current && total(s.players[b.owner].hand) > 0) victims.add(b.owner);
      }
      if (victims.size > 0) {
        let v = a.victim;
        if (v === undefined && victims.size === 1) v = [...victims][0];
        if (v === undefined || !victims.has(v)) return 'Choose a valid victim';
        const pool: Resource[] = [];
        for (const r of RESOURCES) for (let i = 0; i < s.players[v].hand[r]; i++) pool.push(r);
        const r = pool[randInt(s, pool.length)];
        s.players[v].hand[r]--; me.hand[r]++;
        s.log.push(`${name} steals a card from ${s.players[v].name}.`);
      } else if (a.victim !== undefined) return 'No such victim';
      s.phase = s.afterRobber;
      return null;
    }
    case 'buildCity': {
      if (s.phase !== 'main') return 'Cannot build now';
      const b = s.buildings[a.vertex];
      if (!b || b.owner !== s.current || b.kind !== 'settlement') return 'Need your own settlement';
      if (count(s, s.current, 'city') >= LIMITS.city) return 'No cities left';
      if (!canAfford(me.hand, COSTS.city)) return 'Cannot afford city';
      pay(s, s.current, COSTS.city);
      s.buildings[a.vertex] = { owner: s.current, kind: 'city' } as Building;
      s.log.push(`${name} builds a city.`);
      checkWin(s);
      return null;
    }
    case 'buyDev': {
      if (s.phase !== 'main') return 'Cannot buy now';
      if (!s.devDeck.length) return 'Deck empty';
      if (!canAfford(me.hand, COSTS.dev)) return 'Cannot afford';
      pay(s, s.current, COSTS.dev);
      const c = s.devDeck.pop()!;
      me.newDev[c]++;
      s.log.push(`${name} buys a development card.`);
      checkWin(s);
      return null;
    }
    case 'playKnight': case 'playRoadBuilding': case 'playYearOfPlenty': case 'playMonopoly': {
      const kind: DevType = a.type === 'playKnight' ? 'knight' : a.type === 'playRoadBuilding' ? 'roadBuilding' : a.type === 'playYearOfPlenty' ? 'yearOfPlenty' : 'monopoly';
      if (s.devPlayedThisTurn) return 'Already played a development card this turn';
      if (!(s.phase === 'roll' || s.phase === 'main')) return 'Cannot play that now'; // CN3081 p.9: any dev card may be played before the roll or in the Action phase
      if (me.dev[kind] < 1) return 'You do not have a playable card';
      me.dev[kind]--; s.devPlayedThisTurn = true;
      s.log.push(`${name} plays ${({ knight: 'Knight', roadBuilding: 'Road Building', yearOfPlenty: 'Year of Plenty', monopoly: 'Monopoly', victoryPoint: 'Victory Point' } as Record<string, string>)[kind]}.`);
      if (a.type === 'playKnight') {
        me.knightsPlayed++; updateLargestArmy(s);
        s.afterRobber = s.phase as 'roll' | 'main'; s.phase = 'robber';
      } else if (a.type === 'playRoadBuilding') {
        const left = LIMITS.road - roadCount(s, s.current);
        if (left > 0 && s.board.edges.some(e => legalRoad(s, s.current, e.id))) { s.afterRobber = s.phase as 'roll' | 'main'; s.phase = 'roadBuilding'; s.freeRoads = Math.min(2, left); }
      } else if (a.type === 'playYearOfPlenty') {
        for (const r of [a.a, a.b]) { if (!RESOURCES.includes(r)) return 'Bad resource'; }
        const need: Partial<Hand> = {}; need[a.a] = (need[a.a] ?? 0) + 1; need[a.b] = (need[a.b] ?? 0) + 1;
        if (!canAfford(s.bank, need)) { return 'Bank lacks those resources'; }
        for (const r of [a.a, a.b]) { s.bank[r]--; me.hand[r]++; }
      } else {
        if (!RESOURCES.includes(a.resource)) return 'Bad resource';
        let got = 0;
        for (const p of s.players) if (p.id !== s.current) { got += p.hand[a.resource]; p.hand[a.resource] = 0; }
        me.hand[a.resource] += got;
        s.log.push(`${name} takes ${got} ${a.resource}.`);
      }
      checkWin(s);
      return null;
    }
    case 'bankTrade': {
      if (s.phase !== 'main') return 'Cannot trade now';
      if (a.give === a.get) return 'Pick different resources';
      const ratio = tradeRatio(s, s.current, a.give);
      if (me.hand[a.give] < ratio) return `Need ${ratio} ${a.give}`;
      if (s.bank[a.get] < 1) return 'Bank is out of that resource';
      me.hand[a.give] -= ratio; s.bank[a.give] += ratio; s.bank[a.get]--; me.hand[a.get]++;
      s.log.push(`${name} trades ${ratio} ${a.give} for 1 ${a.get}.`);
      return null;
    }
    case 'playerTrade': {
      if (s.phase !== 'main') return 'Cannot trade now';
      const other = s.players[a.with];
      if (!other || a.with === s.current) return 'Pick another player';
      const badTerms = checkTradeTerms(a.give, a.get); if (badTerms) return badTerms;
      if (!canAfford(me.hand, a.give) || !canAfford(other.hand, a.get)) return 'Someone lacks the cards';
      for (const r of RESOURCES) {
        const g = a.give[r] ?? 0, t = a.get[r] ?? 0;
        me.hand[r] += t - g; other.hand[r] += g - t;
      }
      s.log.push(`${name} trades with ${other.name}.`);
      return null;
    }
    case 'proposeTrade': {
      if (s.phase !== 'main') return 'Cannot trade now';
      const bad = checkTradeTerms(a.give, a.get); if (bad) return bad;
      if (!canAfford(me.hand, a.give)) return 'You lack those cards';
      const to = (a.to && a.to.length ? a.to : s.players.map(p => p.id)).filter(i => i !== s.current && s.players[i]);
      if (!to.length) return 'Pick someone to trade with';
      s.trade = { id: ++s.tradeSeq, from: s.current, to: [...new Set(to)], give: a.give, get: a.get, responses: {} };
      s.log.push(`${name} offers a trade.`);
      return null;
    }
    case 'respondTrade': {
      const t = s.trade; if (!t) return 'No open trade';
      if (!t.to.includes(a.player)) return 'Not offered to you';
      const rp = s.players[a.player];
      if (a.response === 'accept') {
        if (!canAfford(rp.hand, t.get)) return 'You lack those cards';
        t.responses[a.player] = { kind: 'accept' };
        s.log.push(`${rp.name} accepts the offer.`);
      } else if (a.response === 'reject') {
        t.responses[a.player] = { kind: 'reject' };
        s.log.push(`${rp.name} declines the offer.`);
      } else {
        const give = a.give ?? {}, get = a.get ?? {};
        const bad = checkTradeTerms(give, get); if (bad) return bad;
        if (!canAfford(me.hand, give)) return 'Proposer lacks those cards';
        if (!canAfford(rp.hand, get)) return 'You lack those cards';
        t.responses[a.player] = { kind: 'counter', give, get };
        s.log.push(`${rp.name} counters the offer.`);
      }
      return null;
    }
    case 'confirmTrade': {
      const t = s.trade; if (!t) return 'No open trade';
      const r = t.responses[a.with];
      if (!r || r.kind === 'reject') return 'That player has not accepted';
      const give = r.kind === 'counter' ? r.give! : t.give, get = r.kind === 'counter' ? r.get! : t.get;
      const other = s.players[a.with];
      if (!canAfford(me.hand, give) || !canAfford(other.hand, get)) return 'Someone lacks the cards';
      for (const k of RESOURCES) { const g = give[k] ?? 0, w = get[k] ?? 0; me.hand[k] += w - g; other.hand[k] += g - w; }
      s.trade = null;
      s.log.push(`${name} trades with ${other.name}.`);
      return null;
    }
    case 'cancelTrade': {
      if (!s.trade) return 'No open trade';
      s.trade = null; s.log.push(`${name} cancels the offer.`);
      return null;
    }
    case 'endTurn': {
      s.trade = null;
      if (s.phase !== 'main') return 'Cannot end turn now';
      for (const k of Object.keys(me.newDev) as DevType[]) { me.dev[k] += me.newDev[k]; me.newDev[k] = 0; }
      s.current = (s.current + 1) % s.players.length;
      s.turn++; s.phase = 'roll'; s.dice = null; s.devPlayedThisTurn = false;
      checkWin(s); // CN3081 p.10: VPs gained on others' turns (e.g. Longest Route) win once it is your turn
      return null;
    }
  }
  return 'Unknown action';
}

function produce(s: GameState, sum: number) {
  const owed: Record<Resource, number[]> = { brick: [], lumber: [], wool: [], grain: [], ore: [] };
  for (const h of s.board.hexes) {
    if (h.number !== sum || h.id === s.robber || h.terrain === 'desert') continue;
    for (const v of h.vertices) {
      const b = s.buildings[v];
      if (b) for (let i = 0; i < (b.kind === 'city' ? 2 : 1); i++) owed[h.terrain as Resource].push(b.owner);
    }
  }
  for (const r of RESOURCES) {
    const list = owed[r]; if (!list.length) continue;
    if (list.length <= s.bank[r]) { for (const p of list) { s.players[p].hand[r]++; } s.bank[r] -= list.length; }
    else if (new Set(list).size === 1) { const n = s.bank[r]; s.players[list[0]].hand[r] += n; s.bank[r] = 0; }
    // else: multiple players owed and bank short -> nobody gets any
  }
}

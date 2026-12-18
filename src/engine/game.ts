import { recordStats } from './stats';
import {
  Action, Building, Card, Cards, CkState, Commodity, COMMODITIES, DevHand, DevType, EVENT_DIE, GameState, Hand, Harbor, Player, RESOURCES, Resource, Result, ScenarioId, SfState,
} from './types';
import { cardTotal, ckBarbarianAttack, ckHandLimit, ckProduce, CK_BARBARIAN_TRACK, CK_PROGRESS_LIMIT, emptyComm, initCk } from './ck';
import { ckAction, ckAqueductOwed } from './ckactions';
import { ckEventDraws, ckInitDecks, ckPlayProgress, ckRespond, ckSettle } from './ckprogress';
import { generateBoard } from './board';
import { advanceSbp, generateBoard56, isP56, pairedP2, P56_BANK, P56_COMMODITIES, P56_DEV, SBP_ACTIONS, startSbp, usesPaired, usesSbp } from './p56';
import { SCENARIOS, buildScenarioBoard, mapEdge } from './scenarios';
import { hasScenario56, scenarioDef, NEW_WORLD_56_PORTS } from './scenarios56';
import { randInt, shuffle } from './rng';
import { edgeCoastal, edgeLand, edgeSea, isLandHex, isLandTerrain, vertexCoastal, vertexLand, vertexRegion, hexNeighbors } from './geo';
import { initCloth, clothAfterBuild, clothProduce, clothShipClosed, clothEndTurn, clothVP, clothPirateAllowed } from './sf/cloth';
import { initPirates, piratesAfterRoll, piratesShipAllowed, piratesPlayKnight, piratesEndOfAction, piratesWinOk, piratesBlockedVertex, piratesRobber } from './sf/pirates';
import { initWonders, claimWonder, buildWonderLevel, wondersWin } from './sf/wonders';

export const COLORS = ['#e0403a', '#2f8fe6', '#f59e1b', '#3aa85c', '#8e5bd4', '#14b8c4'];
export const COSTS = {
  road: { brick: 1, lumber: 1 } as Partial<Hand>,
  ship: { lumber: 1, wool: 1 } as Partial<Hand>,
  settlement: { brick: 1, lumber: 1, wool: 1, grain: 1 } as Partial<Hand>,
  city: { ore: 3, grain: 2 } as Partial<Hand>,
  dev: { ore: 1, wool: 1, grain: 1 } as Partial<Hand>,
};
export const LIMITS = { settlement: 5, city: 4, road: 15, ship: 15 };
const emptyHand = (): Hand => ({ brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 });
const emptyDev = (): DevHand => ({ knight: 0, victoryPoint: 0, roadBuilding: 0, yearOfPlenty: 0, monopoly: 0 });
export const total = (h: Partial<Hand>) => Object.values(h).reduce((a, b) => a + (b ?? 0), 0);
const canAfford = (h: Hand, c: Partial<Hand>) => RESOURCES.every(r => h[r] >= (c[r] ?? 0));

export interface GameOptions { /** Daily game: roll dice from a separate seeded stream (same sequence for every player) */ fixedDice?: number; vpTarget?: number; scenario?: ScenarioId; rollForFirst?: boolean; spiral?: boolean; ck?: boolean; /** 5-6 players: use the classic Special Building Phase instead of Paired Players */ classicSbp?: boolean; /** 5-6 players: fixed official "Starting Set-up for 5-6 New Players" board (default: shuffled hexes + lettered token spiral) */ beginnerBoard?: boolean; /** 5-6 players: shuffle the 11 harbor pieces over the frame (default: official fixed harbors) */ randomHarbors?: boolean }
/** Seafarers scenarios the engine can combine with Cities & Knights (CN3087 p.12 recommends newShores + desert; fourIslands works but is discouraged there). */
export const CK_SF_SCENARIOS: ScenarioId[] = ['newShores', 'desert', 'fourIslands'];
/** Scenarios offered with Cities & Knights in the lobby (the two CN3087 p.12 recommends); fourIslands/fog stay disabled there. */
export const CK_LOBBY_SCENARIOS: ScenarioId[] = ['newShores', 'fourIslands', 'desert'];
/** Victory target for a C&K game: 13 on the base board, scenario VP + 2 for the Seafarers combo. */
export const ckVpTarget = (scenario: ScenarioId): number => (scenario === 'base' ? 13 : SCENARIOS[scenario].vp + 2);

function emptySf(edges: number, players: number): SfState {
  return {
    ships: Array(edges).fill(null), shipsNew: [], shipMoved: false, pirate: null, bonus: Array(players).fill(0),
    regions: Array.from({ length: players }, () => []), islandBonus: 0, afterGold: 'main', pirateInPlay: false, gold: {}, fog: null,
    tokens: {}, ports: [], cloth: null, pirates: null, wonders: null, noSettleRegions: [], noRobberRegions: [], numberedOnly: false,
    setupRounds: 2, payRound: 1, noStartVertices: [], startRegions: [], longestRouteInPlay: true, largestArmyInPlay: true, portPool: [], portTurn: 0,
  };
}
const SF_CFG: Record<Exclude<ScenarioId, 'base'>, Partial<SfState>> = {
  newShores: { islandBonus: 2, startRegions: [0], pirateInPlay: true },
  fourIslands: { islandBonus: 2, pirateInPlay: true },
  fogIslands: { pirateInPlay: true },
  desert: { islandBonus: 2, startRegions: [0], pirateInPlay: true },
  tribe: { numberedOnly: true, startRegions: [0], pirateInPlay: true },
  cloth: { noSettleRegions: [2, 3, 4, 5], noRobberRegions: [2, 3, 4, 5], setupRounds: 3, payRound: 2, longestRouteInPlay: false, pirateInPlay: true },
  pirates: { startRegions: [0], longestRouteInPlay: false, largestArmyInPlay: false, pirateInPlay: false },
  wonders: { islandBonus: 1, startRegions: [0], pirateInPlay: false },
  newWorld: { islandBonus: 1, pirateInPlay: true },
};
/** CN3083 p.20: 5x 2:1 ports (one per resource) + 5x 3:1 ports, drawn face down and placed in turn. */
const NEW_WORLD_PORTS: Harbor['type'][] = ['brick', 'lumber', 'wool', 'grain', 'ore', 'any', 'any', 'any', 'any', 'any'];

/**
 * 2-player base variant (docs/rules/2p.md, modelled on colonist.io ranked 1v1): 2 seats,
 * 15 VP to win by default, 9-card discard limit, Friendly Robber (players with <=2 public VP are protected).
 * Those quirks are plain base 2p only: 2-player C&K (ck.md s.13) and 2-player Seafarers (seafarers.md s.6) play the 3+ player rules.
 */
export const isTwoPlayer = (s: Pick<GameState, 'players'>): boolean => s.players.length === 2;
/** 2-player C&K / Seafarers house rules: rules as printed, so NO base 2p quirks (Friendly Robber, 9-card limit). */
const twoPlayerBase = (s: Pick<GameState, 'players'> & { ck?: unknown; scenario?: ScenarioId }): boolean => isTwoPlayer(s) && !s.ck && (s.scenario ?? 'base') === 'base';
/** Friendly Robber (2p only): a player is protected while they openly show at most 2 VP (VP dev cards don't count). */
export const robberProtected = (s: Pick<GameState, 'players'> & { ck?: unknown; scenario?: ScenarioId } & Pick<GameState, 'buildings' | 'longestRoad' | 'largestArmy' | 'sf'>, p: number): boolean =>
  twoPlayerBase(s) && publicVP(s as GameState, p) <= 2;
/** Cards a player may hold after a 7 before discarding: 9 in 2-player, 7 otherwise. */
export const discardLimit = (s: Pick<GameState, 'players'> & { ck?: unknown; scenario?: ScenarioId }): number => (twoPlayerBase(s) ? 9 : 7);

/** One die roll (1-6, or an index into `n` faces): uses the dedicated dice stream when the game has one. */
function dieRoll(s: GameState, n = 6): number {
  if (s.diceRng === undefined) return randInt(s, n);
  const h = { rng: s.diceRng }; const v = randInt(h, n); s.diceRng = h.rng; return v;
}

/** Index into a stolen-from hand: uses the dedicated steal stream when the game has one (Daily), else the main rng. */
export function stealPick(s: GameState, n: number): number {
  if (s.stealRng === undefined) return randInt(s, n);
  const h = { rng: s.stealRng }; const v = randInt(h, n); s.stealRng = h.rng; return v;
}

export function newGame(seed: number, names: string[], opts: GameOptions = {}): GameState {
  if (names.length < 2 || names.length > 6) throw new Error('2-6 players');
  const sc = opts.scenario ?? 'base';
  if (names.length > 4 && sc !== 'base' && !hasScenario56(sc)) throw new Error('5-6 players: base game, Cities & Knights and the implemented Seafarers 5-6 scenarios only');
  if (names.length > 4 && sc !== 'base' && opts.ck) throw new Error('5-6 players: Cities & Knights with Seafarers is not supported');
  const ck = !!opts.ck;
  if (ck && sc !== 'base' && !CK_SF_SCENARIOS.includes(sc)) throw new Error('Cities & Knights supports the base board and the Seafarers scenarios Heading for New Shores, Through the Desert and The Four Islands');
  const s: GameState = {
    seed, rng: seed >>> 0, scenario: sc, board: null as never, players: [], buildings: [], roads: [], robber: 0,
    bank: { brick: 19, lumber: 19, wool: 19, grain: 19, ore: 19 }, devDeck: [],
    phase: 'setup', current: 0, turn: 0, first: 0, setup: { index: 0, step: 'settlement', lastVertex: null },
    dice: null, discards: {}, afterRobber: 'main', freeRoads: 0, devPlayedThisTurn: false,
    longestRoad: { holder: null, length: 0 }, largestArmy: { holder: null, size: 0 },
    winner: null, vpTarget: opts.vpTarget ?? (names.length === 2 ? 15 : 10), trade: null, tradeSeq: 0, log: [], sf: null as never, ck: null,
  };
  let fogHexes: { terrain: any }[] = [], fogNumbers: number[] = [], pirate: number | null = null, b0 = { robber: null as number | null };
  if (sc === 'base') {
    s.board = names.length > 4 ? generateBoard56(s, { beginner: opts.beginnerBoard, randomHarbors: opts.randomHarbors }) : generateBoard(s);
    s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id;
  } else {
    const def = scenarioDef(sc, names.length);
    const b = buildScenarioBoard(def, s);
    b0 = { robber: b.robber };
    s.board = b.board; s.robber = b.robber ?? -1; pirate = b.pirate; fogHexes = b.fogHexes; fogNumbers = b.fogNumbers;
    s.vpTarget = opts.vpTarget ?? def.vp;
  }
  if (opts.fixedDice !== undefined) { s.diceRng = (opts.fixedDice ^ 0x9e3779b9) >>> 0; s.stealRng = (opts.fixedDice ^ 0x85ebca6b) >>> 0; }
  s.buildings = s.board.vertices.map(() => null);
  s.roads = s.board.edges.map(() => null);
  s.sf = emptySf(s.board.edges.length, names.length);
  if (sc !== 'base') {
    Object.assign(s.sf, SF_CFG[sc]);
    s.sf.pirate = s.sf.pirateInPlay ? pirate : null;
    if (fogHexes.length) s.sf.fog = { hexes: fogHexes, numbers: fogNumbers };
    if (sc === 'newWorld') { // ports are drawn face down and placed in turn before setup (CN3083 p.20)
      s.sf.portPool = shuffle(s, (names.length > 4 ? NEW_WORLD_56_PORTS : NEW_WORLD_PORTS).slice()); s.sf.portTurn = 0; s.phase = 'ports';
    }
  }
  if (sc === 'pirates' || sc === 'wonders') { s.sf.longestRouteInPlay = sc === 'wonders'; s.sf.largestArmyInPlay = sc === 'wonders'; }
  if (ck) {
    // CN3087 p.4-5, p.8: robber starts next to the barbarian track (inactive); 13 VP; no development cards, no Largest Army.
    s.ck = initCk(names.length);
    if (names.length > 4) s.ck.supply = { paper: P56_COMMODITIES, cloth: P56_COMMODITIES, coin: P56_COMMODITIES };
    s.robber = -1;
    s.vpTarget = opts.vpTarget ?? ckVpTarget(sc); // combo: scenario target + 2 (docs/rules/ck.md §11)
    s.sf.largestArmyInPlay = false;
    if (sc !== 'base') {
      // CN3087 p.12: robber AND pirate wait on the barbarian track; both enter play after the first attack, on the scenario's start hexes.
      s.ck.robberStart = b0.robber ?? -1; s.ck.pirateStart = pirate;
      s.ck.pirateStartPending = s.sf.pirateInPlay;
      s.sf.pirateInPlay = false; s.sf.pirate = null;
    }
  }
  s.players = names.map((name, id): Player => ({ id, name, color: COLORS[id], hand: emptyHand(), comm: emptyComm(), dev: emptyDev(), newDev: emptyDev(), knightsPlayed: 0 }));
  const deck: DevType[] = [
    ...Array(14).fill('knight'), ...Array(5).fill('victoryPoint'),
    ...Array(2).fill('roadBuilding'), ...Array(2).fill('yearOfPlenty'), ...Array(2).fill('monopoly'),
  ];
  if (names.length > 4) { // 5-6 player extension: 24 of each resource, 34 development cards
    for (const r of RESOURCES) s.bank[r] = P56_BANK;
    deck.length = 0;
    for (const [k, n] of Object.entries(P56_DEV)) deck.push(...Array(n).fill(k as DevType));
  }
  s.devDeck = ck ? [] : shuffle(s, deck);
  if (names.length > 4) s.p56 = opts.classicSbp && sc === 'base' ? 'sbp' : 'paired'; // Seafarers 5-6 is paired-players only (sf56-2025 p.2)
  if (opts.rollForFirst) rollForFirst(s);
  s.log.push(ck ? 'Cities & Knights. Setup round 1: place a settlement and a road; round 2: place a city and a road.'
    : sc === 'base' ? 'Game started. Setup: place a settlement and a road.' : sc === 'newWorld' ? `${SCENARIOS[sc].name}. Place a port in turn, then setup.` : `${SCENARIOS[sc].name}. Setup: place a settlement and a road (or a ship on the coast).`);
  if (sc === 'cloth') initCloth(s);
  if (sc === 'pirates') initPirates(s);
  if (sc === 'wonders') initWonders(s);
  if (sc === 'tribe') initTribe(s, names.length);
  if (ck) ckInitDecks(s);
  return s;
}

/** CN3081 p.5 Setup 6: everyone rolls two dice; the highest roll goes first (ties re-roll among the tied). */
function rollForFirst(s: GameState) {
  let contenders = s.players.map(p => p.id);
  for (let round = 0; round < 20 && contenders.length > 1; round++) {
    const rolls = contenders.map(id => ({ id, v: randInt(s, 6) + randInt(s, 6) + 2 }));
    const max = Math.max(...rolls.map(r => r.v));
    s.log.push(rolls.map(r => `${s.players[r.id].name} rolls ${r.v}`).join(', ') + '.');
    contenders = rolls.filter(r => r.v === max).map(r => r.id);
  }
  s.first = contenders[0]; s.current = s.first;
  s.log.push(`${s.players[s.first].name} rolled highest and places first.`);
}

/** Forgotten Tribe: 8 VP tokens + 4 face-down dev cards + 6 port tokens lie on sea edges next to the small islands (CN3083 p.12). */
function initTribe(s: GameState, players: number) {
  const fixed = scenarioDef('tribe', players).p56?.tokens;
  if (fixed) { // Seafarers 5-6: printed token spots (maps56.ts)
    for (const [r, c, k, kind] of fixed) {
      const e = mapEdge(s.board, r, c, k);
      s.sf.tokens[e] = kind === 'vp' ? { kind: 'vp' } : kind === 'dev' ? { kind: 'dev', card: s.devDeck.pop()! } : { kind: 'port', port: kind };
    }
    return;
  }
  const b = s.board; const small = new Set(b.hexes.filter(h => isLandTerrain(h.terrain) && h.region >= 1).map(h => h.id));
  const near = (e: { a: number; b: number }) => [e.a, e.b].some(v => b.vertices[v].hexes.some(h => small.has(h)));
  const noPirate = (e: { hexes: number[] }) => !(s.sf.pirate !== null && e.hexes.includes(s.sf.pirate));
  // tier 1: open-water edges leaving the small islands; tier 2 (cramped maps): also the islands' own coastal edges (never the big island's)
  const tier1 = b.edges.filter(e => e.hexes.every(h => !isLandHex(b, h)) && noPirate(e) && near(e));
  const tier2 = b.edges.filter(e => !tier1.includes(e) && edgeSea(b, e.id) && noPirate(e) && e.hexes.some(h => small.has(h))
    && !e.hexes.some(h => isLandHex(b, h) && !small.has(h)));
  const picked: number[] = []; const used = new Set<number>();
  // within a tier: first pass keeps tokens off shared corners, second pass only needs distinct edges
  for (const tier of [tier1, tier2]) {
    const order = shuffle(s, tier.map(e => e.id));
    for (const strict of [true, false]) {
      for (const e of order) {
        if (picked.length >= 18) break;
        const ed = b.edges[e]; if (picked.includes(e)) continue;
        if (strict && (used.has(ed.a) || used.has(ed.b))) continue;
        picked.push(e); used.add(ed.a); used.add(ed.b);
      }
    }
  }
  if (picked.length < 18) throw new Error('Forgotten Tribe map has too few token edges');
  const toks: (import('./types').EdgeToken)[] = [];
  for (let i = 0; i < 8; i++) toks.push({ kind: 'vp' });
  for (let i = 0; i < 4; i++) toks.push({ kind: 'dev', card: s.devDeck.pop()! });
  const ports: ('any' | Resource)[] = shuffle(s, ['brick', 'lumber', 'wool', 'grain', 'ore', 'any'] as ('any' | Resource)[]);
  for (const p of ports) toks.push({ kind: 'port', port: p });
  toks.forEach((t, i) => { s.sf.tokens[picked[i]] = t; });
}

/** Who must send this action (server uses this to authorize). */
export function actorFor(s: GameState, a: Action): number {
  if (a.type === 'discard' || a.type === 'respondTrade' || a.type === 'chooseGold') return a.player;
  if (a.type === 'moveDisplaced' && s.ck?.displaced) return s.ck.displaced.player;
  if (a.type === 'ckRespond' && s.ck?.queue.length) return s.ck.queue[0].player;
  if (s.phase === 'ports') return portsPlayer(s);
  if (s.phase === 'setup') return setupPlayer(s);
  return s.current;
}

/** New World: ports are placed in turn order starting with the first player (CN3083 p.20). */
export function portsPlayer(s: GameState): number {
  return (s.first + s.sf.portTurn) % s.players.length;
}

/**
 * New World: coastal edges (land on one side, sea or frame on the other) where the next port may go.
 * CN3083 p.20: "stay at least one edge away from all other port tokens" -> like the fixed maps, a new port's corners
 * may not be a corner of, or next to a corner of, an existing port (docs/rules/seafarers.md, ambiguity A9).
 */
export function legalPortEdges(s: GameState): number[] {
  if (s.phase !== 'ports') return [];
  const b = s.board; const used = new Set<number>();
  for (const h of b.harbors) { const e = b.edges[h.edge]; for (const v of [e.a, e.b]) { used.add(v); for (const w of b.vertices[v].neighbors) used.add(w); } }
  const takenEdges = new Set(b.harbors.map(h => h.edge));
  const out: number[] = [];
  for (const e of b.edges) if (!takenEdges.has(e.id) && edgeCoastal(b, e.id) && !used.has(e.a) && !used.has(e.b)) out.push(e.id);
  return out;
}

/** Setup order: first..first+n-1, then back, (then forward again for a 3rd round). */
export function setupPlayer(s: GameState): number {
  const n = s.players.length; const round = Math.floor(s.setup.index / n), pos = s.setup.index % n;
  return round % 2 === 0 ? (s.first + pos) % n : (s.first + n - 1 - pos) % n;
}
export const setupRound = (s: GameState) => Math.floor(s.setup.index / s.players.length);

// ---------- queries ----------
export function count(s: GameState, p: number, kind: 'settlement' | 'city'): number {
  return s.buildings.filter(b => b && b.owner === p && b.kind === kind).length;
}
export function roadCount(s: GameState, p: number): number { return s.roads.filter(r => r === p).length; }
export function shipCount(s: GameState, p: number): number { return s.sf.ships.filter(r => r === p).length; }

export function publicVP(s: GameState, p: number): number {
  return count(s, p, 'settlement') + 2 * count(s, p, 'city')
    + (s.longestRoad.holder === p ? 2 : 0) + (s.largestArmy.holder === p ? 2 : 0)
    + (s.sf.bonus[p] ?? 0) + clothVP(s, p) + (s.ck ? s.ck.defenderTokens[p] + (s.ck.merchant?.owner === p ? 1 : 0)
      + 2 * s.buildings.filter(b => b && b.owner === p && b.metropolis).length + s.ck.vpCards[p].length : 0); // C&K: Defender tokens 1 VP, merchant 1 VP, each metropolis 2 VP, each VP progress card 1 VP (CN3087 p.7-8, p.10-11)
}
export function totalVP(s: GameState, p: number): number {
  const pl = s.players[p];
  return publicVP(s, p) + pl.dev.victoryPoint + pl.newDev.victoryPoint;
}

type Geo = Pick<GameState, 'board' | 'buildings' | 'roads'> & { sf?: SfState; ck?: CkState | null };
const shipAt = (s: Geo, e: number) => s.sf?.ships[e] ?? null;
/** Knight standing on intersection v (CN3087 p.9): knights act like buildings for routes and building sites. */
const knightOwnerAt = (s: Geo, v: number): number | null => { const k = s.ck?.knights.find(x => x.vertex === v); return k ? k.owner : null; };

export function legalSettlement(s: Geo, p: number, v: number, needRoad: boolean): boolean {
  const vx = s.board.vertices[v];
  if (!vx || s.buildings[v]) return false;
  if (knightOwnerAt(s, v) !== null) return false; // knights block settlement build sites (CN3087 p.9)
  if (vx.neighbors.some(n => s.buildings[n])) return false;
  if (!vertexLand(s.board, v)) return false;
  const sf = s.sf;
  if (sf) {
    if (sf.noSettleRegions.length && vx.hexes.some(h => isLandHex(s.board, h) && sf.noSettleRegions.includes(s.board.hexes[h].region))) return false;
    if (sf.numberedOnly && !vx.hexes.some(h => s.board.hexes[h].number !== null)) return false;
    if (sf.pirates && piratesBlockedVertex(s as GameState, p, v)) return false;
  }
  if (needRoad && !vx.edges.some(e => s.roads[e] === p || shipAt(s, e) === p)) return false;
  return true;
}
/** Starting settlement: distance rule, land, and the scenario's start-region / start-vertex restrictions. */
export function legalSetupSettlement(s: GameState, p: number, v: number): boolean {
  if (!legalSettlement(s, p, v, false)) return false;
  if (s.sf.noStartVertices.includes(v)) return false;
  if (s.sf.startRegions.length && !s.sf.startRegions.includes(vertexRegion(s.board, v))) return false;
  return true;
}
const edgeFree = (s: Geo, e: number) => s.roads[e] === null && shipAt(s, e) === null;
export function legalRoad(s: Geo, p: number, e: number): boolean {
  const ed = s.board.edges[e];
  if (!ed || !edgeFree(s, e) || !edgeLand(s.board, e)) return false;
  return [ed.a, ed.b].some(v => {
    const b = s.buildings[v];
    if (b) return b.owner === p; // your own building connects; an opponent's building blocks
    const ko = knightOwnerAt(s, v);
    if (ko !== null && ko !== p) return false; // you may not build a road past another player's knight (CN3087 p.9)
    // Connection = your own settlement/city or another of your own roads. A knight (even your own) is NOT a connection:
    // it only blocks an opponent's route through its vertex; your own road may still run past your own knight.
    return s.board.vertices[v].edges.some(x => s.roads[x] === p);
  });
}
export function legalShip(s: GameState, p: number, e: number): boolean {
  const ed = s.board.edges[e];
  if (!ed || !edgeFree(s, e) || !edgeSea(s.board, e)) return false;
  if (s.sf.pirate !== null && ed.hexes.includes(s.sf.pirate)) return false;
  if (s.scenario === 'pirates' && !piratesShipAllowed(s, p, e)) return false;
  return [ed.a, ed.b].some(v => {
    const b = s.buildings[v];
    if (b) return b.owner === p;
    const ko = knightOwnerAt(s, v);
    if (ko !== null && ko !== p) return false; // ships obey the road rules (CN3087 p.12): an opponent's knight blocks a ship
    // Ships connect to your own settlement/city or another of your own ships only (SF-003) — never through a knight.
    return s.board.vertices[v].edges.some(x => s.sf.ships[x] === p);
  });
}
export function legalSetupRoad(s: GameState, e: number): boolean {
  const ed = s.board.edges[e];
  return !!ed && edgeFree(s, e) && edgeLand(s.board, e) && s.setup.lastVertex !== null && (ed.a === s.setup.lastVertex || ed.b === s.setup.lastVertex);
}
/** A starting settlement on the coast may place a ship instead of a road (CN3083 p.3). */
export function legalSetupShip(s: GameState, e: number): boolean {
  const ed = s.board.edges[e];
  if (!ed || !edgeFree(s, e) || !edgeSea(s.board, e) || s.setup.lastVertex === null || (ed.a !== s.setup.lastVertex && ed.b !== s.setup.lastVertex)) return false;
  if (s.sf.pirate !== null && ed.hexes.includes(s.sf.pirate)) return false; // no ship on an edge of the pirate's hex (CN3083 p.2)
  // Pirate Islands: the booklet also says "starting settlements with roads/ships", so a start ship is allowed when the
  // scenario's own ship-line rule accepts it (piratesShipAllowed: wing ships always, a line start only toward the beachhead).
  if (s.scenario === 'pirates' && !piratesShipAllowed(s, setupPlayer(s), e)) return false;
  return true;
}

/** Ships `p` may move this turn (CN3083 p.2 "Move a Ship"), each with its legal destinations. */
export function shipMoveOptions(s: GameState, p: number): { from: number; to: number[] }[] {
  if (s.phase !== 'main' || s.sf.shipMoved) return [];
  const out: { from: number; to: number[] }[] = [];
  for (let e = 0; e < s.sf.ships.length; e++) {
    if (s.sf.ships[e] !== p) continue;
    if (!canMoveShip(s, p, e)) continue;
    const t: number[] = [];
    for (let x = 0; x < s.board.edges.length; x++) if (x !== e && shipDestOk(s, p, e, x)) t.push(x);
    if (t.length) out.push({ from: e, to: t });
  }
  return out;
}
function canMoveShip(s: GameState, p: number, e: number): boolean {
  if (s.sf.shipsNew.includes(e)) return false;
  const ed = s.board.edges[e];
  if (s.sf.pirate !== null && ed.hexes.includes(s.sf.pirate)) return false;
  if (clothShipClosed(s, p, e)) return false;
  if (s.sf.pirates && s.sf.pirates.warships.includes(e)) return false;
  // an end is "open" when it is not next to one of your ships or buildings
  const open = (v: number) => s.buildings[v]?.owner !== p && !s.board.vertices[v].edges.some(x => x !== e && s.sf.ships[x] === p);
  if (!open(ed.a) && !open(ed.b)) return false;
  // not part of a continuous line of ships connecting two of your buildings (even if interrupted by an opponent building)
  const comp = new Set<number>([e]); const stack = [e];
  while (stack.length) {
    const x = stack.pop()!; const xe = s.board.edges[x];
    for (const v of [xe.a, xe.b]) for (const y of s.board.vertices[v].edges) if (s.sf.ships[y] === p && !comp.has(y)) { comp.add(y); stack.push(y); }
  }
  const ends = new Set<number>();
  for (const x of comp) { const xe = s.board.edges[x]; for (const v of [xe.a, xe.b]) if (s.buildings[v]?.owner === p) ends.add(v); }
  return ends.size < 2;
}
/**
 * Seafarers combo (CN3087 p.12 "Move a Ship"): every knight must stay connected to a route of its colour. Deliberately simple check:
 * a knight's intersection is connected when p has a building there or one of p's roads/ships ends there.
 * Moving a ship may not leave any of p's knights unconnected. (Diplomacy / other removals are not restricted by this.)
 */
export function knightConnected(s: Geo, p: number, v: number): boolean {
  if (s.buildings[v]?.owner === p) return true;
  return s.board.vertices[v].edges.some(x => s.roads[x] === p || s.sf?.ships[x] === p);
}
function shipMoveKeepsKnights(s: GameState, p: number, from: number, to: number): boolean {
  if (!s.ck) return true;
  const mine = s.ck.knights.filter(k => k.owner === p && knightConnected(s, p, k.vertex)); // already-orphaned knights (e.g. after Diplomacy) do not freeze the fleet
  const saved = s.sf.ships[from]; s.sf.ships[from] = null; const savedTo = s.sf.ships[to]; s.sf.ships[to] = p;
  const ok = mine.every(k => knightConnected(s, p, k.vertex));
  s.sf.ships[from] = saved; s.sf.ships[to] = savedTo;
  return ok;
}
function shipDestOk(s: GameState, p: number, from: number, to: number): boolean {
  if (s.sf.ships[to] !== null || s.roads[to] !== null) return false;
  const saved = s.sf.ships[from]; s.sf.ships[from] = null;
  const ok = legalShip(s, p, to);
  s.sf.ships[from] = saved;
  return ok && shipMoveKeepsKnights(s, p, from, to);
}

export function tradeRatio(s: Geo, p: number, r: Resource): number {
  let ratio = 4;
  const apply = (type: 'any' | Resource) => { if (type === 'any') ratio = Math.min(ratio, 3); else if (type === r) ratio = Math.min(ratio, 2); };
  for (const h of s.board.harbors) {
    const e = s.board.edges[h.edge];
    if (![e.a, e.b].some(v => s.buildings[v]?.owner === p)) continue;
    apply(h.type);
  }
  if (s.sf && s.sf.ports.length) {
    const coastal = s.buildings.some((b, v) => b && b.owner === p && vertexCoastal(s.board, v));
    if (coastal) for (const pt of s.sf.ports) if (pt.player === p) apply(pt.type);
  }
  // Merchant (CN3087 p.7): its controller trades the resource of the merchant's hex at 2:1
  const m = s.ck?.merchant;
  if (m && m.owner === p && s.board.hexes[m.hex].terrain === r) ratio = Math.min(ratio, 2);
  return ratio;
}

export function longestRoadLength(s: GameState, p: number): number {
  const { vertices, edges } = s.board; const roads = s.roads, ships = s.sf.ships, bld = s.buildings;
  const ne = edges.length;
  // kind per edge: 1 = p's road, 2 = p's ship (roads win, as before), 0 = not p's
  const kind = new Uint8Array(ne); let owned = 0;
  for (let e = 0; e < ne; e++) { const k = roads[e] === p ? 1 : ships[e] === p ? 2 : 0; if (k) { kind[e] = k; owned++; } }
  if (!owned) return 0;
  // Prune 1: only vertices touching one of p's pieces can start a longer route (others give 0).
  // Prune 2: a route never exceeds the number of p's pieces in its connected cluster; stop searching once that bound is reached.
  const comp = new Int32Array(vertices.length).fill(-1); const compEdges: number[] = [];
  for (let e = 0; e < ne; e++) {
    if (!kind[e] || comp[edges[e].a] >= 0) continue;
    const id = compEdges.length; compEdges.push(0); const stack = [edges[e].a]; comp[edges[e].a] = id;
    while (stack.length) for (const x of vertices[stack.pop()!].edges) {
      if (!kind[x]) continue;
      const ed = edges[x]; const w = ed.a; const w2 = ed.b;
      if (comp[w] < 0) { comp[w] = id; stack.push(w); }
      if (comp[w2] < 0) { comp[w2] = id; stack.push(w2); }
    }
  }
  for (let e = 0; e < ne; e++) if (kind[e]) compEdges[comp[edges[e].a]]++;
  const used = new Uint8Array(ne);
  // opponents' knights end a route like their buildings do (CN3087 p.9)
  const foe = new Int8Array(vertices.length).fill(-1);
  if (s.ck) for (const k of s.ck.knights) if (k.owner !== p) foe[k.vertex] = k.owner;
  let best = 0, bound = 0;
  const dfs = (v: number, len: number, last: number) => {
    if (len > best) best = len;
    if (best >= bound) return;
    const mine = bld[v]?.owner === p;
    for (const e of vertices[v].edges) {
      const k = kind[e];
      if (!k || used[e]) continue;
      if (last && k !== last && !mine) continue; // roads and ships join only at your buildings
      const ed = edges[e]; const w = ed.a === v ? ed.b : ed.a;
      used[e] = 1;
      const b = bld[w];
      if ((b && b.owner !== p) || foe[w] >= 0) { if (len + 1 > best) best = len + 1; }
      else dfs(w, len + 1, k);
      used[e] = 0;
      if (best >= bound) return;
    }
  };
  for (let v = 0; v < vertices.length; v++) {
    if (comp[v] < 0) continue;
    bound = compEdges[comp[v]];
    if (best >= bound) continue;
    dfs(vertices[v].id, 0, 0);
  }
  return best;
}

export function updateLongestRoad(s: GameState) {
  if (!s.sf.longestRouteInPlay) return;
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
  if (!s.sf.largestArmyInPlay || s.ck) return;
  const p = s.players[s.current];
  if (p.knightsPlayed >= 3 && p.knightsPlayed > s.largestArmy.size && s.largestArmy.holder !== s.current) {
    s.largestArmy = { holder: s.current, size: p.knightsPlayed };
    s.log.push(`${p.name} takes Largest Army.`);
  } else if (s.largestArmy.holder === s.current) s.largestArmy.size = p.knightsPlayed;
}
export function checkWin(s: GameState) {
  if (s.phase === 'setup' || s.phase === 'over') return;
  const p = s.current;
  let won: boolean;
  if (s.scenario === 'wonders') won = wondersWin(s, p);
  else won = totalVP(s, p) >= s.vpTarget && (s.scenario !== 'pirates' || piratesWinOk(s, p));
  if (won) { s.phase = 'over'; s.winner = p; s.log.push(`${s.players[p].name} wins!`); }
}

/** Reject unknown keys / non-integer counts (e.g. {knight:1}) that would otherwise slip past RESOURCES-only loops. */
const malformed = (h: Partial<Hand>) => Object.entries(h).some(([k, v]) => !RESOURCES.includes(k as Resource) || !Number.isInteger(v));

// ---------- card helpers (resources, plus commodities in Cities & Knights) ----------
const isCommKey = (k: string): k is Commodity => (COMMODITIES as string[]).includes(k);
/** Card types valid in this game: resources, plus commodities in Cities & Knights. */
export const cardsList = (s: GameState): Card[] => (s.ck ? [...RESOURCES, ...COMMODITIES] : RESOURCES);
export function cardCount(s: GameState, p: number, c: Card): number {
  return isCommKey(c) ? s.players[p].comm[c] : s.players[p].hand[c];
}
/** Cards in hand: resources + commodities (CN3087 p.7). */
export function playerCardTotal(s: GameState, p: number): number {
  const pl = s.players[p];
  // A redacted client view only carries hand/comm for the viewer (other seats have handCount/commCount):
  // UI helpers such as robberVictimsAt call this with a ClientState, so fall back to the public counts.
  if (s.ck) return pl.comm ? cardTotal(pl.hand, pl.comm) : ((pl as unknown as { commCount?: number; handCount?: number }).commCount ?? (pl as unknown as { handCount?: number }).handCount ?? 0);
  return pl.hand ? total(pl.hand) : ((pl as unknown as { handCount?: number }).handCount ?? 0);
}
function hasCards(s: GameState, p: number, cost: Partial<Cards>): boolean {
  return cardsList(s).every(c => cardCount(s, p, c) >= (cost[c] ?? 0));
}
function changeCards(s: GameState, p: number, delta: Partial<Cards>): void {
  for (const c of cardsList(s)) { const n = delta[c] ?? 0; if (!n) continue; if (isCommKey(c)) s.players[p].comm[c] += n; else s.players[p].hand[c] += n; }
}
function bankOf(s: GameState, c: Card): number {
  if (!isCommKey(c)) return s.bank[c];
  return s.ck ? s.ck.supply[c] : 0;
}
/** Add (positive) or remove (negative) cards to/from the bank / commodity supply. */
function bankChange(s: GameState, c: Card, delta: number): void {
  if (isCommKey(c)) { if (s.ck) s.ck.supply[c] += delta; } else s.bank[c] += delta;
}
const malformedCards = (s: GameState, h: Partial<Cards>) => {
  const allowed = cardsList(s);
  return Object.entries(h).some(([k, v]) => !allowed.includes(k as Card) || !Number.isInteger(v) || (v as number) < 0);
};
function checkTradeTerms(give: Partial<Cards>, get: Partial<Cards>, cards: Card[] = RESOURCES): string | null {
  const bad = (h: Partial<Cards>) => Object.entries(h).some(([k, v]) => !cards.includes(k as Card) || !Number.isInteger(v) || (v as number) < 0);
  if (bad(give) || bad(get)) return 'Bad amount';
  const sum = (h: Partial<Cards>) => cards.reduce((n, c) => n + (h[c] ?? 0), 0);
  if (sum(give) < 1 || sum(get) < 1) return 'Trade must give and get something';
  for (const c of cards) {
    if ((give[c] ?? 0) > 0 && (get[c] ?? 0) > 0) return 'Cannot swap same resource';
  }
  return null;
}
/** 3:1 generic harbor applies to commodities; 2:1 resource harbors do not (CN3087 p.7). */
export function commodityTradeRatio(s: GameState, p: number): number {
  if ((s.ck?.improvements[p]?.trade ?? 0) >= 3) return 2; // Trading House (trade level 3): commodities trade 2:1 (CN3087 p.8)
  for (const h of s.board.harbors) {
    if (h.type !== 'any') continue;
    const e = s.board.edges[h.edge];
    if ([e.a, e.b].some(v => s.buildings[v]?.owner === p)) return 3;
  }
  return 4;
}

/** Supply-trade ratio for giving `give` in Cities & Knights: resource ports / commodity rate / Merchant (2:1 on its hex) / Merchant Fleet (2:1 this turn). */
export function ckBankRatio(s: GameState, p: number, give: Card): number {
  let ratio = isCommKey(give) ? commodityTradeRatio(s, p) : tradeRatio(s, p, give);
  if (s.ck?.fleet && s.ck.fleet.player === p && s.ck.fleet.card === give) ratio = Math.min(ratio, 2);
  return ratio;
}

function pay(s: GameState, p: number, cost: Partial<Hand>) {
  for (const r of RESOURCES) { const n = cost[r] ?? 0; s.players[p].hand[r] -= n; s.bank[r] += n; }
}

/** Place `n` picks of gold owed to p; enters the gold phase (returning to the current phase afterwards). */
export function oweGold(s: GameState, p: number, n: number) {
  if (n <= 0) return;
  s.sf.gold[p] = (s.sf.gold[p] ?? 0) + n;
  if (s.phase !== 'gold') { s.sf.afterGold = s.phase; s.phase = 'gold'; }
}
/** Cards player p must pick right now for gold (limited by what the bank still holds). */
export function goldDue(s: GameState, p: number): number { return Math.min(s.sf.gold[p] ?? 0, total(s.bank)); }

// ---------- reducer ----------
/** Plain-data deep copy (objects / arrays / primitives); anything exotic (Map, Set, Date...) falls back to structuredClone. */
function deepCopy<T>(x: T): T {
  if (x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) {
    const n = x.length; const out = new Array(n);
    for (let i = 0; i < n; i++) { const v = x[i]; out[i] = v === null || typeof v !== 'object' ? v : deepCopy(v); }
    return out as unknown as T;
  }
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) return structuredClone(x);
  const out: Record<string, unknown> = {};
  for (const k in x) { const v = (x as Record<string, unknown>)[k]; out[k] = v === null || typeof v !== 'object' ? v : deepCopy(v); }
  return out as T;
}

/**
 * Deep copy of a game state for the reducer. Equivalent to structuredClone(state) except that the static board topology
 * (vertices, edges, harbors, each hex's corner list) is SHARED between the copies, and only the per-hex mutable fields
 * (terrain/number/region: fog discovery) are copied. Nothing in the engine mutates the topology after generation.
 * The log is a flat string array, so slice() is enough. Roughly 30x cheaper than structuredClone of the whole state.
 */
export function cloneState(state: GameState): GameState {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(state)) { // keep the original key order (JSON output stays byte-identical)
    const v = (state as unknown as Record<string, unknown>)[k];
    if (k === 'board') { const board = state.board; out[k] = board && { ...board, hexes: board.hexes.map(h => ({ ...h })), harbors: board.harbors.slice() }; }
    else out[k] = k === 'log' ? state.log.slice() : deepCopy(v);
  }
  return out as unknown as GameState;
}

export function apply(state: GameState, action: Action): Result {
  const s: GameState = cloneState(state);
  try {
    const err = step(s, action);
    if (err) return { ok: false, error: err };
    if (s.ck) ckSettle(s);
    recordStats(state, s, action);
    return { ok: true, state: s };
  } catch (e) { return { ok: false, error: String(e) }; }
}

/** Reveal every fog hex touching the edge's corners (CN3083 p.8); land hexes pay the builder 1 resource. */
function discover(s: GameState, p: number, e: number) {
  const fog = s.sf.fog; if (!fog) return;
  const ed = s.board.edges[e];
  for (const v of [ed.a, ed.b]) for (const hid of s.board.vertices[v].hexes) {
    const h = s.board.hexes[hid];
    if (h.terrain !== 'fog' || !fog.hexes.length) continue;
    const t = fog.hexes.pop()!.terrain;
    h.terrain = t;
    if (isLandTerrain(t)) {
      h.number = fog.numbers.length ? fog.numbers.pop()! : null;
      const nb = hexNeighbors(s.board, hid).map(x => s.board.hexes[x]).filter(x => isLandTerrain(x.terrain) && x.region >= 0);
      h.region = nb.length ? Math.min(...nb.map(x => x.region)) : 9;
      s.log.push(`${s.players[p].name} discovers ${t === 'gold' ? 'a gold field' : t}${h.number ? ` (${h.number})` : ''}.`);
      if (t === 'gold') oweGold(s, p, 1);
      else if (t !== 'desert' && s.bank[t] > 0) { s.bank[t]--; s.players[p].hand[t]++; }
    } else { h.region = -1; h.number = null; s.log.push(`${s.players[p].name} discovers open sea.`); }
  }
}
/** Forgotten Tribe: first ship onto an edge with a token takes it. */
function takeToken(s: GameState, p: number, e: number) {
  const t = s.sf.tokens[e]; if (!t) return;
  delete s.sf.tokens[e];
  const me = s.players[p];
  if (t.kind === 'vp') { s.sf.bonus[p]++; s.log.push(`${me.name} takes a VP token.`); }
  else if (t.kind === 'dev') { me.newDev[t.card]++; s.log.push(`${me.name} takes a development card.`); }
  else { s.sf.ports.push({ player: p, type: t.port }); s.log.push(`${me.name} takes a ${t.port === 'any' ? '3:1' : '2:1 ' + t.port} port.`); }
}
function afterPiece(s: GameState, p: number, e: number | null) {
  if (e !== null) { discover(s, p, e); takeToken(s, p, e); }
  if (s.scenario === 'cloth') clothAfterBuild(s, p);
  updateLongestRoad(s);
}
function islandBonus(s: GameState, p: number, v: number, setup: boolean) {
  const r = vertexRegion(s.board, v); if (r < 0) return;
  if (s.sf.regions[p].includes(r)) return;
  s.sf.regions[p].push(r);
  if (!setup && s.sf.islandBonus > 0) { s.sf.bonus[p] += s.sf.islandBonus; s.log.push(`${s.players[p].name} settles a new island: +${s.sf.islandBonus} VP.`); }
  if (!setup && s.sf.islandBonus > 0) (s.sf.bonusVertices ??= []).push(v);
}

export function robberHexes(s: GameState): number[] {
  return s.board.hexes.filter(h => h.id !== s.robber && isLandTerrain(h.terrain)
    && !s.sf.noRobberRegions.includes(h.region) && (!s.sf.numberedOnly || h.number !== null)
    // Friendly Robber (2p): may not block an opponent who openly has <= 2 VP (own hexes are fine)
    && !h.vertices.some(v => { const b = s.buildings[v]; return !!b && b.owner !== s.current && robberProtected(s, b.owner); }))
    .map(h => h.id);
}
export function pirateHexes(s: GameState): (number | null)[] {
  if (!s.sf.pirateInPlay) return [];
  return s.board.hexes.filter(h => h.terrain === 'sea' && h.id !== s.sf.pirate).map(h => h.id);
}
export function robberVictimsAt(s: GameState, hex: number, p: number): number[] {
  const v = new Set<number>();
  for (const x of s.board.hexes[hex].vertices) {
    const b = s.buildings[x];
    if (b && b.owner !== p && !robberProtected(s, b.owner) && playerCardTotal(s, b.owner) > 0) v.add(b.owner);
  }
  return [...v];
}
/** Players with a ship on an edge of `hex` that have something to steal (a card, or cloth when `cloth`). */
export function pirateVictimsAt(s: GameState, hex: number, p: number, cloth = false): number[] {
  const v = new Set<number>();
  for (const e of s.board.edges) {
    if (!e.hexes.includes(hex)) continue; const o = s.sf.ships[e.id];
    if (o === null || o === p) continue;
    if (cloth ? (s.sf.cloth?.held[o] ?? 0) > 0 : playerCardTotal(s, o) > 0) v.add(o);
  }
  return [...v];
}
/** Free-building (Road Building) possible? */
export function anyFreeRoute(s: GameState, p: number, only: 'road' | 'ship' | null = s.ck?.freeOnly ?? null): boolean {
  return (only !== 'ship' && roadCount(s, p) < LIMITS.road && s.board.edges.some(e => legalRoad(s, p, e.id)))
    || (only !== 'road' && s.scenario !== 'base' && shipCount(s, p) < LIMITS.ship && s.board.edges.some(e => legalShip(s, p, e.id)));
}

export function steal(s: GameState, thief: number, victim: number) {
  const pool: Card[] = [];
  for (const c of cardsList(s)) for (let i = 0; i < cardCount(s, victim, c); i++) pool.push(c);
  const c = pool[stealPick(s, pool.length)];
  changeCards(s, victim, { [c]: -1 }); changeCards(s, thief, { [c]: 1 });
  s.log.push(`${s.players[thief].name} steals a card from ${s.players[victim].name}.`);
}

function finishSetupPiece(s: GameState) {
  s.setup.step = 'settlement'; s.setup.lastVertex = null; s.setup.index++;
  if (s.setup.index >= s.sf.setupRounds * s.players.length) {
    s.phase = 'roll'; s.current = s.first; s.turn = 1; s.sf.shipsNew = []; s.log.push('Setup complete. Roll the dice!');
    if (usesPaired(s)) { s.pp = { p1: s.first, p2: pairedP2(s.first, s.players.length), part: 1 }; s.log.push(`${s.players[s.first].name} is player 1, ${s.players[s.pp.p2].name} is player 2.`); }
  } else s.current = setupPlayer(s);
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
    if (malformedCards(s, a.cards)) return 'Bad amount';
    const cards = cardsList(s);
    if (cards.reduce((n, c) => n + (a.cards[c] ?? 0), 0) !== owe) return `Must discard exactly ${owe}`;
    if (!hasCards(s, a.player, a.cards)) return 'Not enough cards';
    for (const c of cards) { const k = a.cards[c] ?? 0; if (!k) continue; changeCards(s, a.player, { [c]: -k }); bankChange(s, c, k); }
    delete s.discards[a.player];
    s.log.push(`${pl.name} discards ${owe}.`);
    if (Object.keys(s.discards).length === 0) {
      s.afterRobber = 'main';
      // CN3087 p.7: the robber is inactive until the first barbarian attack -> a 7 only discards, no robber move
      // (discards forced by the Sabotage card never move the robber)
      s.phase = s.ck && (!s.ck.robberActive || s.ck.sabotage) ? 'main' : 'robber';
      if (s.ck) s.ck.sabotage = false;
    }
    return null;
  }
  if (a.type === 'chooseGold') {
    if (s.phase !== 'gold') return 'Not choosing gold';
    const owe = goldDue(s, a.player);
    if (!(s.sf.gold[a.player] > 0)) return 'You are not owed gold';
    const pl = s.players[a.player];
    if (malformed(a.cards) || RESOURCES.some(r => (a.cards[r] ?? 0) < 0)) return 'Bad amount';
    if (total(a.cards) !== owe) return `Pick exactly ${owe}`;
    if (!canAfford(s.bank, a.cards)) return 'Bank lacks those resources';
    for (const r of RESOURCES) { const n = a.cards[r] ?? 0; pl.hand[r] += n; s.bank[r] -= n; }
    delete s.sf.gold[a.player];
    s.log.push(`${pl.name} takes ${owe} from gold.`);
    // players owed more than the bank can give just lose the rest; settle everyone whose due is now 0
    for (const k of Object.keys(s.sf.gold)) if (goldDue(s, Number(k)) === 0) delete s.sf.gold[Number(k)];
    if (Object.keys(s.sf.gold).length === 0) s.phase = s.sf.afterGold;
    return null;
  }

  if (s.phase === 'sbp') return sbpStep(s, a);
  if (s.pp?.part === 2 && (a.type === 'playerTrade' || a.type === 'proposeTrade')) return 'Player 2 may only trade with the bank';

  switch (a.type) {
    case 'placePort': { // New World: draw the next face-down port tile and place it on a legal coastal edge
      if (s.phase !== 'ports') return 'Not placing ports';
      const p = portsPlayer(s);
      if (!legalPortEdges(s).includes(a.edge)) return 'Illegal port spot';
      const type = s.sf.portPool.shift();
      if (!type) return 'No ports left';
      s.board.harbors.push({ type, edge: a.edge });
      s.sf.portTurn++;
      s.log.push(`${s.players[p].name} places a ${type === 'any' ? '3:1' : `2:1 ${type}`} port.`);
      if (!s.sf.portPool.length) {
        s.phase = 'setup'; s.setup = { index: 0, step: 'settlement', lastVertex: null }; s.current = setupPlayer(s);
        s.log.push('All ports placed. Setup: place a settlement and a road (or a ship on the coast).');
      }
      return null;
    }
    case 'placeSettlement': {
      if (s.phase === 'setup') {
        if (s.setup.step !== 'settlement') return 'Place a road';
        const p = setupPlayer(s);
        if (!legalSetupSettlement(s, p, a.vertex)) return 'Illegal settlement spot';
        if (s.ck && setupRound(s) === 1) {
          // CN3087 p.5 Setup 6-7: round 2 places a CITY; starting resources = 1 resource card per adjacent hex
          // (the rulebook says "1 matching resource card" -> resources only, no commodities; docs/rules/ck.md).
          if (count(s, p, 'city') >= LIMITS.city) return 'No cities left';
          s.buildings[a.vertex] = { owner: p, kind: 'city' };
          s.setup.step = 'road'; s.setup.lastVertex = a.vertex;
          s.log.push(`${s.players[p].name} places a city.`);
          islandBonus(s, p, a.vertex, true); // the starting city counts as settled land: no new-island bonus for the next settlement on this island
          for (const h of s.board.vertices[a.vertex].hexes) {
            const t = s.board.hexes[h].terrain;
            if (t === 'gold') { oweGold(s, p, 1); continue; } // gold: 1 resource of choice (never a commodity)
            if (t === 'desert' || t === 'sea' || t === 'fog') continue;
            if (s.bank[t] > 0) { s.players[p].hand[t]++; s.bank[t]--; }
          }
          return null;
        }
        s.buildings[a.vertex] = { owner: p, kind: 'settlement' };
        s.setup.step = 'road'; s.setup.lastVertex = a.vertex;
        islandBonus(s, p, a.vertex, true);
        if (setupRound(s) === s.sf.payRound) { // starting resources: 1 per adjacent producing hex
          for (const h of s.board.vertices[a.vertex].hexes) {
            const t = s.board.hexes[h].terrain;
            if (t === 'gold') oweGold(s, p, 1);
            else if (t !== 'desert' && t !== 'sea' && t !== 'fog' && s.bank[t] > 0) { s.players[p].hand[t]++; s.bank[t]--; }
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
      islandBonus(s, s.current, a.vertex, false);
      afterPiece(s, s.current, null); checkWin(s);
      return null;
    }
    case 'placeRoad': {
      if (s.phase === 'setup') {
        if (s.setup.step !== 'road') return 'Place a settlement';
        if (!legalSetupRoad(s, a.edge)) return 'Road must touch your new settlement';
        const p = setupPlayer(s);
        s.roads[a.edge] = p;
        finishSetupPiece(s);
        afterPiece(s, p, a.edge);
        return null;
      }
      if (roadCount(s, s.current) >= LIMITS.road) return 'No roads left';
      if (s.phase === 'roadBuilding') {
        if (s.ck?.freeOnly === 'ship') return 'Diplomacy: you may only build a new ship';
        if (!legalRoad(s, s.current, a.edge)) return 'Illegal road spot';
        s.roads[a.edge] = s.current; s.freeRoads--;
        if (s.ck) s.ck.freeOnly = null;
        if (s.freeRoads <= 0 || !anyFreeRoute(s, s.current)) { s.phase = s.afterRobber; s.freeRoads = 0; }
        afterPiece(s, s.current, a.edge); checkWin(s);
        return null;
      }
      if (s.phase !== 'main') return 'Cannot build now';
      if (!canAfford(me.hand, COSTS.road)) return 'Cannot afford road';
      if (!legalRoad(s, s.current, a.edge)) return 'Illegal road spot';
      pay(s, s.current, COSTS.road);
      s.roads[a.edge] = s.current;
      afterPiece(s, s.current, a.edge); checkWin(s);
      return null;
    }
    case 'placeShip': {
      if (s.scenario === 'base') return 'There are no ships in this game';
      if (s.phase === 'setup') {
        if (s.setup.step !== 'road') return 'Place a settlement';
        if (!legalSetupShip(s, a.edge)) return 'Ship must touch your new coastal settlement on an empty sea edge';
        const p = setupPlayer(s);
        s.sf.ships[a.edge] = p; s.sf.shipsNew.push(a.edge);
        finishSetupPiece(s);
        afterPiece(s, p, a.edge);
        return null;
      }
      if (shipCount(s, s.current) >= LIMITS.ship) return 'No ships left';
      if (s.phase === 'roadBuilding') {
        if (s.ck?.freeOnly === 'road') return 'Diplomacy: you may only build a new road';
        if (!legalShip(s, s.current, a.edge)) return 'Illegal ship spot';
        s.sf.ships[a.edge] = s.current; s.sf.shipsNew.push(a.edge); s.freeRoads--;
        if (s.ck) s.ck.freeOnly = null;
        if (s.freeRoads <= 0 || !anyFreeRoute(s, s.current)) { s.phase = s.afterRobber; s.freeRoads = 0; }
        afterPiece(s, s.current, a.edge); checkWin(s);
        return null;
      }
      if (s.phase !== 'main') return 'Cannot build now';
      if (!canAfford(me.hand, COSTS.ship)) return 'Cannot afford ship';
      if (!legalShip(s, s.current, a.edge)) return 'Illegal ship spot';
      pay(s, s.current, COSTS.ship);
      s.sf.ships[a.edge] = s.current; s.sf.shipsNew.push(a.edge);
      afterPiece(s, s.current, a.edge); checkWin(s);
      return null;
    }
    case 'moveShip': {
      if (s.scenario === 'base') return 'There are no ships in this game';
      if (s.phase !== 'main') return 'Cannot move a ship now';
      if (s.sf.shipMoved) return 'You already moved a ship this turn';
      if (s.sf.ships[a.from] !== s.current) return 'Not your ship';
      if (!canMoveShip(s, s.current, a.from)) return 'That ship cannot be moved';
      if (!shipDestOk(s, s.current, a.from, a.to) || a.to === a.from) return 'Illegal ship destination';
      s.sf.ships[a.from] = null; s.sf.ships[a.to] = s.current; s.sf.shipMoved = true; s.sf.shipsNew.push(a.to);
      s.log.push(`${name} moves a ship.`);
      afterPiece(s, s.current, a.to); checkWin(s);
      return null;
    }
    case 'roll': {
      if (s.phase !== 'roll') return 'Cannot roll now';
      if (s.ck) { ckRoll(s); return null; }
      const d1 = dieRoll(s) + 1, d2 = dieRoll(s) + 1;
      s.dice = [d1, d2];
      const sum = d1 + d2;
      s.log.push(`${name} rolls ${sum}.`);
      if (s.scenario === 'pirates') { piratesAfterRoll(s, d1, d2); if ((s.phase as string) === 'over') return null; }
      if (sum === 7) {
        s.discards = {};
        const limit = discardLimit(s);
        for (const p of s.players) { const n = total(p.hand); if (n > limit) s.discards[p.id] = Math.floor(n / 2); }
        s.afterRobber = 'main';
        s.phase = Object.keys(s.discards).length ? 'discard' : 'robber';
        for (const k of Object.keys(s.sf.gold)) if (goldDue(s, Number(k)) === 0) delete s.sf.gold[Number(k)];
        if (Object.keys(s.sf.gold).length) { s.sf.afterGold = s.phase; s.phase = 'gold'; } // pirate-raid prizes are chosen before the 7 resolves
      } else {
        produce(s, sum);
        if (s.scenario === 'cloth') clothProduce(s, sum);
        s.phase = 'main';
        if (Object.keys(s.sf.gold).length) { s.sf.afterGold = 'main'; s.phase = 'gold'; }
        if (s.scenario === 'cloth') checkWin(s); // cloth VP from production
      }
      return null;
    }
    case 'moveRobber': {
      if (s.phase !== 'robber') return 'Cannot move robber now';
      if (s.ck && s.robber < 0) return 'The robber is not active yet';
      if (s.robber < 0) return piratesRobber(s, a.victim);
      if (!robberHexes(s).includes(a.hex)) return 'Must move robber to a different land hex';
      s.robber = a.hex;
      const victims = robberVictimsAt(s, a.hex, s.current);
      if (victims.length > 0) {
        let v = a.victim;
        if (v === undefined && victims.length === 1) v = victims[0];
        if (v === undefined || !victims.includes(v)) return 'Choose a valid victim';
        steal(s, s.current, v);
      } else if (a.victim !== undefined) return 'No such victim';
      s.phase = s.afterRobber;
      return null;
    }
    case 'movePirate': {
      if (s.phase !== 'robber') return 'Cannot move pirate now';
      if (!s.sf.pirateInPlay) return 'No pirate in this game';
      if (s.scenario === 'cloth' && !clothPirateAllowed(s, s.current)) return 'You need a route to a village to move the pirate';
      if (a.hex !== null && !pirateHexes(s).includes(a.hex)) return 'Pirate must move to a different sea hex or the frame';
      if (a.hex === null && s.sf.pirate === null) return 'Pirate is already on the frame';
      s.sf.pirate = a.hex;
      s.log.push(`${name} moves the pirate.`);
      if (a.hex !== null) {
        const cloth = !!a.cloth && s.scenario === 'cloth';
        const victims = pirateVictimsAt(s, a.hex, s.current, cloth);
        if (victims.length > 0) {
          let v = a.victim;
          if (v === undefined && victims.length === 1) v = victims[0];
          if (v === undefined || !victims.includes(v)) return 'Choose a valid victim';
          if (cloth) { s.sf.cloth!.held[v]--; s.sf.cloth!.held[s.current]++; s.log.push(`${name} steals a cloth from ${s.players[v].name}.`); }
          else steal(s, s.current, v);
        } else if (a.victim !== undefined) return 'No such victim';
      }
      s.phase = s.afterRobber;
      if (s.scenario === 'cloth') checkWin(s); // stolen cloth may reach the target
      return null;
    }
    case 'buildCity': {
      if (s.phase !== 'main') return 'Cannot build now';
      const b = s.buildings[a.vertex];
      if (!b || b.owner !== s.current || b.kind !== 'settlement') return 'Need your own settlement';
      if (s.ck) { // CN3087 p.11: a city without a settlement piece left (flipped) must be upgraded before any other settlement
        const flipped = s.buildings.map((x, i) => (x && x.owner === s.current && x.kind === 'settlement' && x.flipped ? i : -1)).filter(i => i >= 0);
        if (flipped.length && !flipped.includes(a.vertex)) return 'Upgrade the flipped city first';
      }
      if (count(s, s.current, 'city') >= LIMITS.city) return 'No cities left';
      if (!canAfford(me.hand, COSTS.city)) return 'Cannot afford city';
      pay(s, s.current, COSTS.city);
      s.buildings[a.vertex] = { owner: s.current, kind: 'city' } as Building;
      s.log.push(`${name} builds a city.`);
      checkWin(s);
      return null;
    }
    case 'buyDev': {
      if (s.ck) return 'No development cards in Cities & Knights';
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
      if (s.ck) return 'No development cards in Cities & Knights';
      const kind: DevType = a.type === 'playKnight' ? 'knight' : a.type === 'playRoadBuilding' ? 'roadBuilding' : a.type === 'playYearOfPlenty' ? 'yearOfPlenty' : 'monopoly';
      if (s.devPlayedThisTurn && !(s.scenario === 'pirates' && kind === 'knight')) return 'Already played a development card this turn';
      if (!(s.phase === 'roll' || s.phase === 'main')) return 'Cannot play that now'; // CN3081 p.9: any dev card may be played before the roll or in the Action phase
      if (me.dev[kind] < 1) return 'You do not have a playable card';
      if (a.type === 'playKnight' && s.scenario === 'pirates') {
        const e = piratesPlayKnight(s, s.current); if (e) return e;
        me.dev.knight--; s.log.push(`${name} plays a Knight: a ship becomes a warship.`);
        return null;
      }
      if (a.type === 'playKnight' && s.robber < 0) return 'No robber in this game';
      me.dev[kind]--; s.devPlayedThisTurn = true;
      s.log.push(`${name} plays ${({ knight: 'Knight', roadBuilding: 'Road Building', yearOfPlenty: 'Year of Plenty', monopoly: 'Monopoly', victoryPoint: 'Victory Point' } as Record<string, string>)[kind]}.`);
      if (a.type === 'playKnight') {
        me.knightsPlayed++; updateLargestArmy(s);
        s.afterRobber = s.phase as 'roll' | 'main'; s.phase = 'robber';
      } else if (a.type === 'playRoadBuilding') {
        const left = Math.max(LIMITS.road - roadCount(s, s.current), 0) + (s.scenario === 'base' ? 0 : Math.max(LIMITS.ship - shipCount(s, s.current), 0));
        if (left > 0 && anyFreeRoute(s, s.current)) { s.afterRobber = s.phase as 'roll' | 'main'; s.phase = 'roadBuilding'; s.freeRoads = Math.min(2, left); }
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
    case 'claimWonder': return s.scenario === 'wonders' && s.phase === 'main' ? claimWonder(s, s.current, a.wonder) : 'Not available';
    case 'buildWonderLevel': return s.scenario === 'wonders' && s.phase === 'main' ? (buildWonderLevel(s, s.current) ?? (checkWin(s), null)) : 'Not available';
    case 'bankTrade': {
      if (s.phase !== 'main') return 'Cannot trade now';
      if (a.gets) { // batch: one give type, several gets totalling k, k x ratio given (atomic)
        const cards = s.ck ? cardsList(s) : (RESOURCES as readonly string[]);
        const entries = Object.entries(a.gets).filter(([, n]) => (n ?? 0) > 0) as [Card, number][];
        const k = entries.reduce((x, [, n]) => x + n, 0);
        if (!cards.includes(a.give) || !entries.length || entries.some(([c, n]) => !cards.includes(c) || c === a.give || !Number.isInteger(n)) || k > 40) return 'Pick different resources';
        const ratio = s.ck ? ckBankRatio(s, s.current, a.give) : tradeRatio(s, s.current, a.give as Resource);
        if ((s.ck ? cardCount(s, s.current, a.give) : me.hand[a.give as Resource]) < ratio * k) return `Need ${ratio * k} ${a.give}`;
        for (const [c, n] of entries) if ((s.ck ? bankOf(s, c) : s.bank[c as Resource]) < n) return 'Bank is out of that resource';
        if (s.ck) {
          changeCards(s, s.current, { [a.give]: -ratio * k } as Partial<Cards>); bankChange(s, a.give, ratio * k);
          for (const [c, n] of entries) { changeCards(s, s.current, { [c]: n } as Partial<Cards>); bankChange(s, c, -n); }
        } else {
          me.hand[a.give as Resource] -= ratio * k; s.bank[a.give as Resource] += ratio * k;
          for (const [c, n] of entries) { me.hand[c as Resource] += n; s.bank[c as Resource] -= n; }
        }
        s.log.push(`${name} trades ${ratio * k} ${a.give} for ${entries.map(([c, n]) => `${n} ${c}`).join(', ')}.`);
        return null;
      }
      if (a.give === a.get) return 'Pick different resources';
      if (s.ck) {
        // CN3087 p.7: with the supply you may trade resources for commodities; 4:1/3:1 may trade commodities for
        // resources or other commodities. 2:1 resource harbors stay resource-only.
        const cards = cardsList(s);
        if (!cards.includes(a.give) || !cards.includes(a.get)) return 'Pick different resources';
        const ratio = ckBankRatio(s, s.current, a.give);
        if (cardCount(s, s.current, a.give) < ratio) return `Need ${ratio} ${a.give}`;
        if (bankOf(s, a.get) < 1) return 'Bank is out of that resource';
        changeCards(s, s.current, { [a.give]: -ratio, [a.get]: 1 } as Partial<Cards>);
        bankChange(s, a.give, ratio); bankChange(s, a.get, -1);
        s.log.push(`${name} trades ${ratio} ${a.give} for 1 ${a.get}.`);
        return null;
      }
      const ratio = tradeRatio(s, s.current, a.give as Resource);
      const give = a.give as Resource, get = a.get as Resource;
      if (me.hand[give] < ratio) return `Need ${ratio} ${give}`;
      if (s.bank[get] < 1) return 'Bank is out of that resource';
      me.hand[give] -= ratio; s.bank[give] += ratio; s.bank[get]--; me.hand[get]++;
      s.log.push(`${name} trades ${ratio} ${a.give} for 1 ${a.get}.`);
      return null;
    }
    case 'playerTrade': {
      if (s.phase !== 'main') return 'Cannot trade now';
      const other = s.players[a.with];
      if (!other || a.with === s.current) return 'Pick another player';
      const cards = cardsList(s);
      const badTerms = checkTradeTerms(a.give, a.get, cards); if (badTerms) return badTerms;
      if (!hasCards(s, s.current, a.give) || !hasCards(s, a.with, a.get)) return 'Someone lacks the cards';
      for (const c of cards) {
        const g = a.give[c] ?? 0, t = a.get[c] ?? 0;
        changeCards(s, s.current, { [c]: t - g }); changeCards(s, a.with, { [c]: g - t });
      }
      s.log.push(`${name} trades with ${other.name}.`);
      return null;
    }
    case 'proposeTrade': {
      if (s.phase !== 'main') return 'Cannot trade now';
      const bad = checkTradeTerms(a.give, a.get, cardsList(s)); if (bad) return bad;
      if (!hasCards(s, s.current, a.give)) return 'You lack those cards';
      const to = (a.to && a.to.length ? a.to : s.players.map(p => p.id)).filter(i => i !== s.current && s.players[i]);
      if (!to.length) return 'Pick someone to trade with';
      s.trade = { id: ++s.tradeSeq, from: s.current, to: [...new Set(to)], give: a.give, get: a.get, responses: {} };
      s.log.push(`${name} offers a trade.`);
      // Auto-decline on the target's behalf when they do not hold the cards the offer asks for: they could
      // never accept, so the offer should not wait on them (they may still counter with a different swap).
      for (const i of s.trade.to) {
        if (hasCards(s, i, a.get)) continue;
        s.trade.responses[i] = { kind: 'reject', auto: true };
        s.log.push(`${s.players[i].name} declines the offer.`); // identical to a manual decline: never reveal that the target lacks the cards
      }
      return null;
    }
    case 'respondTrade': {
      const t = s.trade; if (!t) return 'No open trade';
      if (!t.to.includes(a.player)) return 'Not offered to you';
      const rp = s.players[a.player];
      if (a.response === 'accept') {
        if (!hasCards(s, a.player, t.get)) {
          // Stale accept (e.g. the hand changed after the offer): auto-decline instead of erroring.
          if (!t.responses[a.player]?.auto) {
            t.responses[a.player] = { kind: 'reject', auto: true };
            s.log.push(`${rp.name} declines the offer.`);
          }
          return null;
        }
        t.responses[a.player] = { kind: 'accept' };
        s.log.push(`${rp.name} accepts the offer.`);
      } else if (a.response === 'reject') {
        if (t.responses[a.player]?.auto) return null; // already auto-declined — don't log it twice
        t.responses[a.player] = { kind: 'reject' };
        s.log.push(`${rp.name} declines the offer.`);
      } else {
        const give = a.give ?? {}, get = a.get ?? {};
        const bad = checkTradeTerms(give, get, cardsList(s)); if (bad) return bad;
        if (!hasCards(s, s.current, give)) return 'Proposer lacks those cards';
        if (!hasCards(s, a.player, get)) return 'You lack those cards';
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
      if (!hasCards(s, s.current, give) || !hasCards(s, a.with, get)) return 'Someone lacks the cards';
      for (const c of cardsList(s)) { const g = give[c] ?? 0, w = get[c] ?? 0; changeCards(s, s.current, { [c]: w - g }); changeCards(s, a.with, { [c]: g - w }); }
      s.trade = null;
      s.log.push(`${name} trades with ${other.name}.`);
      return null;
    }
    case 'cancelTrade': {
      if (!s.trade) return 'No open trade';
      s.trade = null; s.log.push(`${name} cancels the offer.`);
      return null;
    }
    case 'recruitKnight': case 'promoteKnight': case 'activateKnight': case 'moveKnight': case 'displaceKnight': case 'moveDisplaced':
    case 'chaseRobber': case 'chasePirate': case 'improveCity': case 'buildWall': case 'placeMerchant': {
      const e = ckAction(s, a);
      if (e) return e;
      updateLongestRoad(s); checkWin(s);
      return null;
    }
    case 'playProgress': return ckPlayProgress(s, a);
    case 'ckRespond': return ckRespond(s, a);
    case 'endTurn': {
      s.trade = null;
      if (s.phase !== 'main') return 'Cannot end turn now';
      if (s.ck && s.ck.hands[s.current].length > CK_PROGRESS_LIMIT) { // CN3087 p.10: play or discard down to 4 progress cards before the turn ends
        s.ck.queue.push({ kind: 'discardCard', player: s.current });
        return null;
      }
      if (s.ck) s.ck.fleet = null;
      if (s.scenario === 'pirates') { piratesEndOfAction(s, s.current); checkWin(s); if ((s.phase as string) === 'over') return null; }
      for (const k of Object.keys(me.newDev) as DevType[]) { me.dev[k] += me.newDev[k]; me.newDev[k] = 0; }
      if (s.scenario === 'cloth') { clothEndTurn(s); if ((s.phase as string) === 'over') return null; }
      const ender = s.current;
      s.sf.shipsNew = []; s.sf.shipMoved = false; s.devPlayedThisTurn = false;
      if (s.pp && s.pp.part === 1) { // Paired Players: player 1 is done -> player 2's part (bank trade, build, 1 dev card; no roll)
        s.pp.part = 2; s.current = s.pp.p2; s.phase = 'main';
        s.log.push(`${s.players[s.current].name} (player 2) may build or trade with the bank.`);
        checkWin(s); // player 2 may already be at the target through VPs gained passively during player 1's part
        return null;
      }
      if (s.pp) { // player 2 is done: both markers and the dice pass to the left
        const p1 = (s.pp.p1 + 1) % s.players.length;
        s.pp = { p1, p2: pairedP2(p1, s.players.length), part: 1 };
        s.current = p1; s.turn++;
        s.phase = 'roll'; s.dice = null;
        checkWin(s);
        return null;
      }
      s.current = (s.current + 1) % s.players.length;
      if (!usesSbp(s)) s.turn++; // classic SBP: the SBP is the last part of this turn (C&K 5-6 p.3), `advanceSbp` bumps the counter when it ends
      s.phase = 'roll'; s.dice = null;
      if (usesSbp(s)) { startSbp(s, ender); return null; } // 5-6 players: Special Building Phase before the next turn
      checkWin(s); // CN3081 p.10: VPs gained on others' turns (e.g. Longest Route) win once it is your turn
      return null;
    }
  }
  return 'Unknown action';
}

/** 5-6 players, Special Building Phase: the player whose SBP turn it is may only build, buy a development card or skip (`endTurn`). */
function sbpStep(s: GameState, a: Action): string | null {
  if (!SBP_ACTIONS.has(a.type)) return 'Not allowed during the Special Building Phase';
  if (a.type === 'endTurn') { advanceSbp(s); checkWin(s); return null; }
  s.phase = 'main'; // reuse the normal build validation / effects (current = the SBP builder)
  const err = step(s, a);
  if (err) { s.phase = 'sbp'; return err; }
  if (s.phase === 'main') s.phase = 'sbp';
  else if (s.phase === 'gold' && s.sf.afterGold === 'main') s.sf.afterGold = 'sbp';
  return null;
}

/** Cities & Knights Roll Dice phase (CN3087 p.6): roll 2 production dice + event die, resolve the event die
 *  (barbarian ship / progress draws) BEFORE the production dice; production or 7 follows. */
function ckRoll(s: GameState) {
  const ck = s.ck!;
  const name = s.players[s.current].name;
  // Alchemy (CN3087 p.13): the player sets the production dice; the event die is still rolled
  const r0 = dieRoll(s) + 1, y0 = dieRoll(s) + 1; // always drawn, so an Alchemy play never shifts a fixed dice stream
  const red = ck.alchemy ? ck.alchemy[0] : r0, yellow = ck.alchemy ? ck.alchemy[1] : y0;
  ck.alchemy = null;
  const face = EVENT_DIE[dieRoll(s, EVENT_DIE.length)];
  s.dice = [red, yellow]; ck.redDie = red; ck.eventDie = face;
  s.log.push(`${name} rolls ${red + yellow} (red ${red}, yellow ${yellow}); event die: ${face}.`);
  // 1. event die first
  if (face === 'ship') {
    ck.barbarian++;
    s.log.push(`The barbarian ship advances to space ${ck.barbarian} of ${CK_BARBARIAN_TRACK}.`);
    if (ck.barbarian >= CK_BARBARIAN_TRACK) ckBarbarianAttack(s);
  }
  else ckEventDraws(s); // science/trade/politics icon: progress cards for players whose cube covers the red die (CN3087 p.6)
  // 2. production dice
  const sum = red + yellow;
  if (sum === 7) {
    s.discards = {};
    for (const p of s.players) {
      const n = cardTotal(p.hand, p.comm);
      if (n > ckHandLimit(s, p.id)) s.discards[p.id] = Math.floor(n / 2);
    }
    s.afterRobber = 'main';
    if (Object.keys(s.discards).length) s.phase = 'discard';
    else s.phase = ck.robberActive ? 'robber' : 'main'; // robber inactive until the first barbarian attack
  } else {
    const before = s.players.map(p => cardTotal(p.hand, p.comm));
    ckProduce(s, sum);
    s.phase = 'main';
    // gold fields (combo): picks owed from this roll count as "received" for the Aqueduct
    const goldOwed = new Set(Object.keys(s.sf.gold).map(Number));
    // Aqueduct (science level 3, CN3087 p.8): a player who received no cards in the Production phase takes 1 resource of their
    // choice (not on a 7). Reuses the gold pick: the player chooses the resource in phase 'gold'.
    s.sf.aq = {};
    for (const p of s.players) if (ckAqueductOwed(s, p.id, cardTotal(p.hand, p.comm) > before[p.id] || goldOwed.has(p.id))) { oweGold(s, p.id, 1); s.sf.aq[p.id] = 1; }
    for (const k of Object.keys(s.sf.gold)) if (goldDue(s, Number(k)) === 0) delete s.sf.gold[Number(k)];
    if (Object.keys(s.sf.gold).length && (s.phase as string) !== 'gold') { s.sf.afterGold = 'main'; s.phase = 'gold'; }
  }
  checkWin(s);
}

function produce(s: GameState, sum: number) {
  const owed: Record<Resource, number[]> = { brick: [], lumber: [], wool: [], grain: [], ore: [] };
  for (const h of s.board.hexes) {
    if (h.number !== sum || h.terrain === 'desert' || h.terrain === 'sea' || h.terrain === 'fog') continue;
    for (const v of h.vertices) {
      const b = s.buildings[v];
      if (!b) continue;
      if (h.id === s.robber && !robberProtected(s, b.owner)) continue; // Friendly Robber (2p): protected players are not blocked
      const n = b.kind === 'city' ? 2 : 1;
      if (h.terrain === 'gold') s.sf.gold[b.owner] = (s.sf.gold[b.owner] ?? 0) + n;
      else for (let i = 0; i < n; i++) owed[h.terrain as Resource].push(b.owner);
    }
  }
  const got: Record<number, Partial<Record<Resource, number>>> = {};
  const credit = (p: number, r: Resource, n: number) => {
    if (n <= 0) return;
    s.players[p].hand[r] += n; const g = (got[p] = got[p] ?? {}); g[r] = (g[r] ?? 0) + n;
  };
  for (const r of RESOURCES) {
    const list = owed[r]; if (!list.length) continue;
    if (list.length <= s.bank[r]) { for (const p of list) credit(p, r, 1); s.bank[r] -= list.length; }
    else if (new Set(list).size === 1) { const n = s.bank[r]; credit(list[0], r, n); s.bank[r] = 0; }
    // else: multiple players owed and bank short -> nobody gets any
  }
  // Production results visible to everyone in the log (not just as hand-count changes)
  const parts = Object.keys(got).map(Number).sort((a, b) => a - b)
    .map(p => `${s.players[p].name} gets ${RESOURCES.filter(r => got[p][r]).map(r => `${got[p][r]} ${r}`).join(', ')}`);
  if (parts.length) s.log.push(`Production: ${parts.join('; ')}.`);
  for (const k of Object.keys(s.sf.gold)) if (goldDue(s, Number(k)) === 0) delete s.sf.gold[Number(k)];
}

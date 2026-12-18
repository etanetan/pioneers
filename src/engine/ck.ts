/**
 * Cities & Knights (CN3087) — slice 1: setup, event die, barbarian track/attack, commodity production.
 * Pure helpers called from the reducer in game.ts. See docs/rules/ck.md for rule citations and decisions.
 */
import { CkState, CommHand, Commodity, GameState, Hand, Improvement, ProgressCard, Resource } from './types';

/** CN3087 p.13-16: the three progress decks (18 cards each) with the number of copies of each card. */
export const CK_DECK_LISTS: Record<Improvement, [ProgressCard, number][]> = {
  science: [['alchemy', 2], ['crane', 2], ['engineering', 1], ['invention', 2], ['irrigation', 2], ['medicine', 2], ['mining', 2], ['printing', 1], ['roadBuilding', 2], ['smithing', 2]],
  trade: [['commercialHarbor', 2], ['guildDues', 2], ['merchant', 6], ['merchantFleet', 2], ['resourceMonopoly', 4], ['tradeMonopoly', 2]],
  politics: [['diplomacy', 2], ['espionage', 3], ['encouragement', 2], ['intrigue', 2], ['taxation', 2], ['treason', 2], ['wedding', 2], ['sabotage', 2], ['constitution', 1]],
};
/** Which deck a card belongs to (discards go to the bottom of that deck). */
export const CK_CARD_DECK: Record<ProgressCard, Improvement> = Object.fromEntries(
  (Object.entries(CK_DECK_LISTS) as [Improvement, [ProgressCard, number][]][]).flatMap(([d, l]) => l.map(([c]) => [c, d])),
) as Record<ProgressCard, Improvement>;
/** Victory Point progress cards: played immediately, face up, 1 VP each (CN3087 p.10). */
export const CK_VP_CARDS: ProgressCard[] = ['printing', 'constitution'];
/** Hand limit for non-VP progress cards (CN3087 p.6, p.10). */
export const CK_PROGRESS_LIMIT = 4;
export const CK_PROGRESS_NAMES: Record<ProgressCard, string> = {
  alchemy: 'Alchemy', crane: 'Crane', engineering: 'Engineering', invention: 'Invention', irrigation: 'Irrigation', medicine: 'Medicine', mining: 'Mining',
  printing: 'Printing', roadBuilding: 'Road Building', smithing: 'Smithing', commercialHarbor: 'Commercial Harbor', guildDues: 'Guild Dues', merchant: 'Merchant',
  merchantFleet: 'Merchant Fleet', resourceMonopoly: 'Resource Monopoly', tradeMonopoly: 'Trade Monopoly', diplomacy: 'Diplomacy', espionage: 'Espionage',
  encouragement: 'Encouragement', intrigue: 'Intrigue', taxation: 'Taxation', treason: 'Treason', wedding: 'Wedding', sabotage: 'Sabotage', constitution: 'Constitution',
};

/** Barbarian track: ship starts at 0, reaches the last space (attack) on the 7th advance. Track drawing is not in the extracted text; 7 is the standard track. */
export const CK_BARBARIAN_TRACK = 7;
/** CN3087 p.3: 12 paper, 12 cloth, 12 coin in the supply. */
export const CK_START_COMMODITIES = 12;
/** CN3087 p.8: a maximum of 3 city walls per player, each +2 hand size on a 7. */
export const CK_MAX_WALLS = 3;
/** CN3087 p.9: 2 basic (L1), 2 strong (L2), 2 mighty (L3) knights per player. */
export const CK_KNIGHT_LIMITS: Record<1 | 2 | 3, number> = { 1: 2, 2: 2, 3: 2 };
/** CN3087 p.7 chart: what a city collects instead of 2 of the resource. */
export const CK_CITY_PRODUCTION: Record<string, { res: Partial<Record<Resource, number>>; comm: Partial<Record<Commodity, number>> }> = {
  lumber: { res: { lumber: 1 }, comm: { paper: 1 } },   // forest: 1 wood + 1 paper
  wool: { res: { wool: 1 }, comm: { cloth: 1 } },       // pasture: 1 wool + 1 cloth
  ore: { res: { ore: 1 }, comm: { coin: 1 } },          // mountain: 1 ore + 1 coin
  grain: { res: { grain: 2 }, comm: {} },               // field: 2 wheat
  brick: { res: { brick: 2 }, comm: {} },               // hill: 2 brick
};

export const emptyComm = (): CommHand => ({ paper: 0, cloth: 0, coin: 0 });
const isComm = (c: string): c is Commodity => c === 'paper' || c === 'cloth' || c === 'coin';

export function initCk(players: number): CkState {
  return {
    supply: { paper: CK_START_COMMODITIES, cloth: CK_START_COMMODITIES, coin: CK_START_COMMODITIES },
    barbarian: 0,
    attacks: 0,
    robberActive: false,
    eventDie: null,
    redDie: null,
    knights: [],
    improvements: Array.from({ length: players }, () => ({ trade: 0, politics: 0, science: 0 })),
    walls: Array(players).fill(0),
    defenderTokens: Array(players).fill(0),
    decks: { science: [], trade: [], politics: [] },
    hands: Array.from({ length: players }, () => []),
    vpCards: Array.from({ length: players }, () => []),
    queue: [],
    alchemy: null,
    fleet: null,
    discount: null,
    sabotage: false,
    played: 0,
    merchant: null,
    merchantPlays: Array(players).fill(0),
    displaced: null,
    pirateStart: null,
    pirateStartPending: false,
    robberStart: -1,
    freeOnly: null,
  };
}

/** Total cards in a player's hand: resources + commodities (CN3087 p.7). */
export function cardTotal(hand: Hand, comm: CommHand): number {
  let n = 0;
  for (const v of Object.values(hand)) n += v;
  for (const v of Object.values(comm)) n += v;
  return n;
}

/** Hand size before a 7 forces discards: 7, +2 per city wall (CN3087 p.7-8). */
export function ckHandLimit(s: GameState, p: number): number {
  return 7 + 2 * (s.ck ? s.ck.walls[p] ?? 0 : 0);
}

/** CN3087 p.11: barbarians' strength = number of cities (including ones with a metropolis) on the board. */
export function ckBarbarianStrength(s: GameState): number {
  return s.buildings.filter(b => b && b.kind === 'city').length;
}

/** CN3087 p.11: defenders' strength = sum of the strength (level) of all ACTIVE knights. */
export function ckDefenderStrength(s: GameState, p: number): number {
  if (!s.ck) return 0;
  return s.ck.knights.filter(k => k.owner === p && k.active).reduce((n, k) => n + k.level, 0);
}
export function ckTotalDefenderStrength(s: GameState): number {
  if (!s.ck) return 0;
  return s.ck.knights.filter(k => k.active).reduce((n, k) => n + k.level, 0);
}

/** Cities of `p` the barbarians may pillage: every city without a metropolis (CN3087 p.11). */
export function ckPillageCandidates(s: GameState, p: number): number[] {
  return s.buildings.map((b, i) => (b && b.owner === p && b.kind === 'city' && !b.metropolis ? i : -1)).filter(i => i >= 0);
}

/** The automatic choice (timeout / bots without a preference): a city without a wall first, else the first. */
export function ckPillageDefault(s: GameState, p: number): number | undefined {
  const c = ckPillageCandidates(s, p);
  return c.find(i => !s.buildings[i]!.wall) ?? c[0];
}

/** Reduce p's city at vertex v to a settlement (CN3087 p.11); its wall is lost with it. Caller validates v. */
export function ckPillageCity(s: GameState, p: number, v: number): void {
  if (!s.ck) return;
  // a wall under a pillaged city goes back to the player's supply. Count-only states (no wall flag) fall back to the count.
  const anyFlag = s.buildings.some(b => b && b.owner === p && b.kind === 'city' && b.wall);
  const hadWall = !!s.buildings[v]!.wall || (!anyFlag && s.ck.walls[p] > 0);
  if (hadWall) s.ck.walls[p] = Math.max(0, s.ck.walls[p] - 1);
  // settlement pieces in the supply: 5 in total; flipped cities and settlements both occupy one
  const settlementsOnBoard = s.buildings.filter(b => b && b.owner === p && b.kind === 'settlement').length;
  s.buildings[v] = settlementsOnBoard < 5 ? { owner: p, kind: 'settlement' } : { owner: p, kind: 'settlement', flipped: true };
  s.log.push(`${s.players[p].name} loses a city to the barbarians: the city at ${v}${hadWall ? ' (its wall is lost too)' : ''}.`);
}

/** Auto-pillage (single eligible city / forced). Returns false if p has no pillageable city. */
export function ckPillageOneCity(s: GameState, p: number): boolean {
  const v = ckPillageDefault(s, p);
  if (v === undefined) return false;
  ckPillageCity(s, p, v);
  return true;
}

/**
 * Barbarians attack when the ship reaches the last space (CN3087 p.11). Steps in order:
 * determine strengths -> pillage or reward -> ship returns to start, all knights inactive.
 * Decision (docs/rules/ck.md): the lowest-contribution tier each loses one city if able; if nobody in the tier can
 * be pillaged (no city / metropolis only), move to the next-lowest tier; stop after the first tier that pillaged someone.
 */
export function ckBarbarianAttack(s: GameState): void {
  const ck = s.ck; if (!ck) return;
  const barb = ckBarbarianStrength(s);
  const contrib = s.players.map(p => ckDefenderStrength(s, p.id));
  const defenders = contrib.reduce((a, b) => a + b, 0);
  s.log.push(`Barbarians attack! Strength ${barb} vs defenders ${defenders}.`);
  if (barb > defenders) {
    const tiers = [...new Set(contrib)].sort((a, b) => a - b);
    for (const tier of tiers) {
      const able = s.players.filter(p => contrib[p.id] === tier && s.buildings.some(b => b && b.owner === p.id && b.kind === 'city' && !b.metropolis));
      if (!able.length) continue;
      // each pillaged player loses ONE city of their choice; with a single eligible city there is nothing to choose.
      // Choices are queued in turn order from the current player (resolved in phase 'respond' by ckRespond).
      const n = s.players.length;
      for (let i = 0; i < n; i++) {
        const id = (s.current + i) % n;
        if (!able.some(p => p.id === id)) continue;
        if (ckPillageCandidates(s, id).length > 1) { ck.queue.push({ kind: 'pillage', player: id }); s.log.push(`${s.players[id].name} must choose a city to lose.`); }
        else ckPillageOneCity(s, id);
      }
      break;
    }
  } else {
    const top = Math.max(...contrib);
    const winners = s.players.filter(p => contrib[p.id] === top).map(p => p.id);
    if (winners.length === 1) {
      ck.defenderTokens[winners[0]]++;
      s.log.push(`${s.players[winners[0]].name} is Defender of Pioneers (+1 VP).`);
    } else {
      // tied top: no VP token; each tied player draws a progress card of their choice (starting with the current player).
      // Resolved in phase 'respond' (queue order = turn order from the current player).
      const n = s.players.length;
      for (let i = 0; i < n; i++) { const id = (s.current + i) % n; if (winners.includes(id)) ck.queue.push({ kind: 'draw', player: id }); }
      s.log.push(`${winners.map(i => s.players[i].name).join(', ')} share the defence; each draws a progress card.`);
    }
  }
  ck.barbarian = 0;
  ck.attacks++;
  for (const k of ck.knights) k.active = false;
  if (!ck.robberActive) { // CN3087 p.6: the first attack moves the robber from the track to the desert
    ck.robberActive = true;
    const desert = s.board.hexes.find(h => h.terrain === 'desert');
    if (ck.robberStart >= 0) s.robber = ck.robberStart; // Seafarers combo: the scenario's own starting robber hex
    else if (desert) s.robber = desert.id;
    s.log.push('The robber is now active on the desert.');
    // Seafarers combo (CN3087 p.12): the pirate waits on the last barbarian-track space and enters play after the FIRST attack,
    // on the scenario's initial pirate hex.
    if (s.scenario !== 'base' && !s.sf.pirateInPlay && ck.pirateStartPending) {
      s.sf.pirateInPlay = true; s.sf.pirate = ck.pirateStart; ck.pirateStartPending = false;
      s.log.push('The pirate enters play.');
    }
  }
}

/**
 * Production in Cities & Knights (CN3087 p.7): settlements collect 1 resource as normal; cities collect resources and
 * commodities per terrain (forest 1 lumber + 1 paper, pasture 1 wool + 1 cloth, mountain 1 ore + 1 coin, field 2 grain,
 * hill 2 brick). Same bank-shortage rule per card type as the base game.
 */
export function ckProduce(s: GameState, sum: number): void {
  const ck = s.ck; if (!ck) return;
  type Bucket = { kind: 'res'; key: Resource } | { kind: 'comm'; key: Commodity };
  const owed = new Map<string, number[]>();
  const owe = (key: string, p: number) => { const l = owed.get(key); if (l) l.push(p); else owed.set(key, [p]); };
  for (const h of s.board.hexes) {
    if (h.number !== sum || h.id === s.robber || h.terrain === 'desert' || h.terrain === 'sea' || h.terrain === 'fog') continue;
    for (const v of h.vertices) {
      const b = s.buildings[v]; if (!b) continue;
      if (b.kind === 'settlement') {
        if (h.terrain === 'gold') { s.sf.gold[b.owner] = (s.sf.gold[b.owner] ?? 0) + 1; continue; } // gold fields: resources only, never commodities (CN3087 p.12)
        owe(h.terrain, b.owner);
      } else {
        if (h.terrain === 'gold') { s.sf.gold[b.owner] = (s.sf.gold[b.owner] ?? 0) + 2; continue; } // city on gold = 2 resources of choice, no commodity (CN3087 p.12)
        const prod = CK_CITY_PRODUCTION[h.terrain];
        if (!prod) continue;
        for (const [r, n] of Object.entries(prod.res)) for (let i = 0; i < (n ?? 0); i++) owe(r, b.owner);
        for (const [c, n] of Object.entries(prod.comm)) for (let i = 0; i < (n ?? 0); i++) owe(c, b.owner);
      }
    }
  }
  for (const [key, list] of owed) {
    if (isComm(key)) {
      if (list.length <= ck.supply[key]) { for (const p of list) s.players[p].comm[key]++; ck.supply[key] -= list.length; }
      else if (new Set(list).size === 1) { const n = ck.supply[key]; s.players[list[0]].comm[key] += n; ck.supply[key] = 0; }
      // else: several players owed and supply short -> nobody gets any (CN3081 p.6 shortage rule)
    } else {
      const r = key as Resource;
      if (list.length <= s.bank[r]) { for (const p of list) s.players[p].hand[r]++; s.bank[r] -= list.length; }
      else if (new Set(list).size === 1) { const n = s.bank[r]; s.players[list[0]].hand[r] += n; s.bank[r] = 0; }
    }
  }
  void (null as never as Bucket);
}

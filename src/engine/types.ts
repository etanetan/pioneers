import type { GameStats } from './stats';
export type Resource = 'brick' | 'lumber' | 'wool' | 'grain' | 'ore';
export const RESOURCES: Resource[] = ['brick', 'lumber', 'wool', 'grain', 'ore'];
/** 'sea' = water, 'gold' = Seafarers gold field, 'fog' = undiscovered (Fog Islands) — true terrain stays in `GameState.sf.fog` (server only). */
export type Terrain = Resource | 'desert' | 'sea' | 'gold' | 'fog';
export type DevType = 'knight' | 'victoryPoint' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly';
export const DEV_TYPES: DevType[] = ['knight', 'victoryPoint', 'roadBuilding', 'yearOfPlenty', 'monopoly'];
export type Hand = Record<Resource, number>;
/** Cities & Knights commodities: paper (forest), cloth (pasture), coin (mountain). */
export type Commodity = 'paper' | 'cloth' | 'coin';
export const COMMODITIES: Commodity[] = ['paper', 'cloth', 'coin'];
export type CommHand = Record<Commodity, number>;
export type Card = Resource | Commodity;
/** A hand of resources + commodities (trade/discard/bank actions in Cities & Knights). */
export type Cards = Hand & CommHand;
export type DevHand = Record<DevType, number>;
/** Event die faces (CN3087 p.6): barbarian ship + one icon per city-improvement track. */
export type EventFace = 'ship' | 'science' | 'trade' | 'politics';
export const EVENT_FACES: EventFace[] = ['ship', 'science', 'trade', 'politics'];
/** The physical event die (CN3087 p.6): 3 ship sides + 1 side per improvement icon; ship = 1/2, each icon = 1/6. Rolled by index. */
export const EVENT_DIE: EventFace[] = ['ship', 'ship', 'ship', 'science', 'trade', 'politics'];
export type Improvement = 'trade' | 'politics' | 'science';

/** Cities & Knights progress cards (CN3087 p.13-16): 18 per deck, three decks matching the improvement tracks. */
export type ProgressCard =
  | 'alchemy' | 'crane' | 'engineering' | 'invention' | 'irrigation' | 'medicine' | 'mining' | 'printing' | 'roadBuilding' | 'smithing'
  | 'commercialHarbor' | 'guildDues' | 'merchant' | 'merchantFleet' | 'resourceMonopoly' | 'tradeMonopoly'
  | 'diplomacy' | 'espionage' | 'encouragement' | 'intrigue' | 'taxation' | 'treason' | 'wedding' | 'sabotage' | 'constitution';
/** A pending decision for one player during phase 'respond' (CN3087 p.10-16); the first entry of `ck.queue` is resolved by `ckRespond`. */
export type CkPending =
  | { kind: 'draw'; player: number }                                    // tied top defenders: choose a deck to draw from
  | { kind: 'pillage'; player: number }                                 // barbarians won: `player` chooses which of their (non-metropolis) cities is reduced to a settlement
  | { kind: 'discardCard'; player: number }                             // over the progress-card limit: choose a card to discard
  | { kind: 'harbor'; player: number; from: number; give: Resource }    // Commercial Harbor: `player` gives `from` 1 commodity of their choice for `give`
  | { kind: 'wedding'; player: number; to: number }                     // Wedding: `player` gives `to` 2 cards of their choice
  | { kind: 'treason'; player: number; to: number }                     // Treason: `player` removes one of their knights
  | { kind: 'treasonPlace'; player: number; level: 1 | 2 | 3; active: boolean } // Treason (CN3087 p.16): `player` may place a free knight of that strength or lower, with the removed knight's status
  | { kind: 'guild'; player: number; target: number }                   // Guild Dues: `player` (having seen target's hand) takes 2 cards
  | { kind: 'spy'; player: number; target: number };                    // Espionage: `player` may take 1 of target's progress cards

/** `region`: island id for Seafarers (0 = main/first island, -1 = sea/fog). `village`: Cloth for Catan village hex. */
export interface Hex { id: number; q: number; r: number; terrain: Terrain; number: number | null; vertices: number[]; region: number; village?: boolean }
export interface Vertex { id: number; x: number; y: number; hexes: number[]; neighbors: number[]; edges: number[] }
export interface Edge { id: number; a: number; b: number; hexes: number[] }
export interface Harbor { type: 'any' | Resource; edge: number }
export interface Board { hexes: Hex[]; vertices: Vertex[]; edges: Edge[]; harbors: Harbor[]; spiral?: number[] }

export type ScenarioId = 'base' | 'newShores' | 'fourIslands' | 'fogIslands' | 'desert' | 'tribe' | 'cloth' | 'pirates' | 'wonders' | 'newWorld';
export const SF_SCENARIOS: ScenarioId[] = ['newShores', 'fourIslands', 'fogIslands', 'desert', 'tribe', 'cloth', 'pirates', 'wonders', 'newWorld'];

/** `flipped`: a city with no settlement piece left in the supply, turned on its side and treated as a settlement (CN3087 p.11).
 *  `metropolis`: track of the metropolis standing on this city (CN3087 p.8). */
export interface Building { owner: number; kind: 'settlement' | 'city'; flipped?: boolean; metropolis?: Improvement; /** city wall under this city (CN3087 p.8) */ wall?: boolean }
export interface Player {
  id: number; name: string; color: string;
  hand: Hand; comm: CommHand; dev: DevHand; newDev: DevHand; knightsPlayed: number;
}
/** A knight on the board (CN3087 p.9): level 1 basic / 2 strong / 3 mighty; strength = level. Inactive = laid down. */
export interface Knight {
  owner: number; vertex: number; level: 1 | 2 | 3; active: boolean;
  /** turn number on which the knight was activated: it may not act (move/displace/chase) that turn (CN3087 p.9) */
  activatedTurn?: number;
  /** turn number on which the knight was promoted: a knight may only be promoted once per turn (CN3087 p.9) */
  promotedTurn?: number;
}
/** A knight pushed off its intersection (CN3087 p.10): its owner must now move it along their routes, or it is removed. */
export interface DisplacedKnight { player: number; from: number; level: 1 | 2 | 3; active: boolean; activatedTurn?: number; promotedTurn?: number }
/** Cities & Knights state. Always null unless the game was started with `{ck: true}`. */
export interface CkState {
  /** commodity supply (12 of each, CN3087 p.3) */
  supply: CommHand;
  /** barbarian ship position: 0 = starting space; 7 = last space (attack) */
  barbarian: number;
  /** barbarian attacks resolved so far */
  attacks: number;
  /** the robber sits by the barbarian track (inactive) until the first attack puts it on the desert (CN3087 p.6) */
  robberActive: boolean;
  eventDie: EventFace | null;
  /** the red production die (1-6): compared with a city improvement's range to draw a progress card (CN3087 p.6) */
  redDie: number | null;
  knights: Knight[];
  /** city improvement level 0-5 per track (later slices) */
  improvements: { trade: number; politics: number; science: number }[];
  /** city walls per player (max 3, each +2 hand size on a 7; later slices build them) */
  walls: number[];
  /** Defender of Pioneers VP tokens per player (1 VP each, CN3087 p.11) */
  defenderTokens: number[];
  /** progress card draw piles (index 0 = top; played/discarded cards go to the bottom). Hidden from clients. */
  decks: Record<Improvement, ProgressCard[]>;
  /** progress cards in each player's hand (hidden; clients see their own + `handCounts`) */
  hands: ProgressCard[][];
  /** Victory Point progress cards played face up (1 VP each, unstealable) */
  vpCards: ProgressCard[][];
  /** pending decisions, resolved in order during phase 'respond' */
  queue: CkPending[];
  /** Alchemy: production dice chosen before the roll (consumed by the next roll) */
  alchemy: [number, number] | null;
  /** Merchant Fleet: the card type the current player may trade 2:1 with the supply for the rest of this turn */
  fleet: { player: number; card: Card } | null;
  /** transient: cost reduction applied while a progress card calls improveCity (crane) / buildWall (engineering) */
  discount: 'crane' | 'engineering' | null;
  /** Sabotage: the discards under way come from a progress card (a 7 would otherwise move the robber afterwards) */
  sabotage: boolean;
  /** progress cards played so far (stats / tests) */
  played: number;
  /** view-only: progress-card counts per player and what the viewer is currently looking at (Guild Dues / Espionage) */
  handCounts?: number[];
  peek?: { target: number; hand: Hand; comm: CommHand; progress: ProgressCard[] } | null;
  /** the merchant piece (CN3087 p.7): hex it stands on and who controls it (1 VP, 2:1 trade for that hex's resource) */
  merchant: { hex: number; owner: number } | null;
  /** Merchant plays owed per player (granted by the Merchant progress card, slice 2b); `placeMerchant` consumes one */
  merchantPlays: number[];
  /** a displaced knight waiting for its owner to move it (phase 'displace') */
  displaced: DisplacedKnight | null;
  /** Seafarers combo (CN3087 p.12): where the pirate goes when it enters play after the first barbarian attack (the scenario's initial placement) */
  pirateStart: number | null;
  /** Seafarers combo: the pirate is still waiting on the barbarian track (enters play after the first attack) */
  pirateStartPending: boolean;
  /** Seafarers combo: the scenario's starting robber hex, used when the first attack activates the robber (-1 = first desert) */
  robberStart: number;
  /** Diplomacy (CN3087 p.15 + p.12): after removing your own road/ship only a new piece of the same kind may be built */
  freeOnly: 'road' | 'ship' | null;
}
/** `auto` = the engine declined for this player because they do not hold the cards the offer asks for. */
export interface TradeResponse { kind: 'accept' | 'reject' | 'counter'; auto?: boolean; give?: Partial<Cards>; get?: Partial<Cards> }
/** give/get are from the proposer's perspective (proposer gives `give`, receives `get`). */
export interface TradeOffer { id: number; from: number; to: number[]; give: Partial<Cards>; get: Partial<Cards>; responses: Record<number, TradeResponse> }
export type Phase = 'ports' | 'setup' | 'roll' | 'discard' | 'gold' | 'robber' | 'main' | 'roadBuilding' | 'displace' | 'respond' | 'sbp' | 'over';

/** Forgotten Tribe: token lying on an edge, taken by the first ship/road placed there. */
export type EdgeToken = { kind: 'vp' } | { kind: 'dev'; card: DevType } | { kind: 'port'; port: Harbor['type'] };
export type WonderId = 'bridge' | 'wall' | 'theater' | 'castle' | 'monument';

/** Seafarers-only state. Always present (empty for the base game) so reducers can read it without null checks. */
export interface SfState {
  /** per-edge ships (player id or null). Same length as board.edges. */
  ships: (number | null)[];
  /** edge ids of ships built (or moved) this turn — they may not be moved */
  shipsNew: number[];
  /** a ship has been moved this turn (max 1) */
  shipMoved: boolean;
  /** hex id of the pirate (null = pirate on the frame / not in play) */
  pirate: number | null;
  /** bonus VP from tokens, per player (island bonus tokens, Forgotten Tribe VP tokens, ...) */
  bonus: number[];
  /** a player may only be offered the island bonus once per region; setup placements never earn it */
  regions: number[][];
  /** VP awarded for the first settlement in each new region (0 = none) */
  islandBonus: number;
  /** vertices whose settlement earned the new-island bonus (kept for the permanent '+2' board marker) */
  bonusVertices?: number[];
  /** phase to return to once all gold picks are made */
  afterGold: Phase;
  /** picks in `gold` that came from the C&K Aqueduct (UI label only) */
  aq?: Record<number, number>;
  /** pirate piece exists in this scenario */
  pirateInPlay: boolean;
  /** gold picks still owed: player -> number of cards */
  gold: Record<number, number>;
  /** undiscovered stacks (Fog Islands): popped from the end. Never sent to clients. */
  fog: { hexes: { terrain: Terrain }[]; numbers: number[] } | null;
  /** Forgotten Tribe edge tokens: edge id -> token */
  tokens: Record<number, EdgeToken>;
  /** ports a player has captured (Forgotten Tribe). Usable once the player has a coastal building. */
  ports: { player: number; type: Harbor['type'] }[];
  /** Cloth for Catan */
  cloth: null | {
    villages: { hex: number; cloth: number; traders: number[] }[];
    supply: number;
    held: number[]; // cloth tokens per player
  };
  /** Pirate Islands */
  pirates: null | {
    track: number[];            // hex ids the pirate fleet cycles through
    pos: number;                // index into track
    fortresses: { vertex: number; player: number; lairs: number; captured: boolean }[]; // one per player colour
    beachheads: { vertex: number; player: number }[];
    warships: number[];         // edge ids of ships that are warships
    lastDice: [number, number] | null;
    /** result of the most recent fortress attack (end of Action phase) */
    lastAttack: { player: number; die: number; warships: number; result: 'win' | 'lose2' | 'lose1' } | null;
  };
  /** Wonders of Catan */
  wonders: null | {
    tiles: { id: WonderId; owner: number | null; level: number }[];
    bridgeMarkers: number[]; // vertex ids
    wallMarkers: number[];
    xMarkers: number[];
  };
  /** regions where settlements are forbidden / robber forbidden */
  noSettleRegions: number[];
  noRobberRegions: number[];
  /** only hexes with a number disc may host settlements / the robber (Forgotten Tribe) */
  numberedOnly: boolean;
  /** setup rounds: 2 normally, 3 for Cloth for Catan; resources are paid for settlements placed in round `payRound` (0-based) */
  setupRounds: number;
  payRound: number;
  /** vertices that cannot be used for starting settlements */
  noStartVertices: number[];
  /** regions in which starting settlements must be placed (empty = anywhere on land) */
  startRegions: number[];
  /** a `Longest Route` tile exists in this scenario */
  longestRouteInPlay: boolean;
  /** the Largest Army tile exists in this scenario */
  largestArmyInPlay: boolean;
  /** New World: face-down port tiles still to be placed (popped from the front, one per turn) and how many are placed */
  portPool: Harbor['type'][];
  portTurn: number;
}

export interface GameState {
  seed: number; rng: number;
  /** Optional separate dice stream (Daily game): when set, dice rolls never touch `rng`, so everyone sees the same rolls. */
  diceRng?: number;
  /** Daily game: separate stream for robber/pirate steals, so the Nth steal of a game draws the same random number for everyone. */
  stealRng?: number;
  scenario: ScenarioId;
  board: Board;
  players: Player[];
  buildings: (Building | null)[];
  roads: (number | null)[];
  /** hex id; -1 = no robber in this scenario (Pirate Islands) */
  robber: number;
  bank: Hand;
  devDeck: DevType[];
  phase: Phase;
  current: number;
  turn: number;
  /** player who places first / takes the first turn */
  first: number;
  setup: { index: number; step: 'settlement' | 'road'; lastVertex: number | null };
  dice: [number, number] | null;
  discards: Record<number, number>; // player -> cards still owed
  afterRobber: 'roll' | 'main';
  freeRoads: number;
  devPlayedThisTurn: boolean;
  longestRoad: { holder: number | null; length: number };
  largestArmy: { holder: number | null; size: number };
  winner: number | null;
  vpTarget: number;
  trade: TradeOffer | null;
  tradeSeq: number;
  log: string[];
  sf: SfState;
  /** Cities & Knights state; null for base game and Seafarers-only games. */
  ck: CkState | null;
  /** 5-6 players: Special Building Phase in progress (phase 'sbp'). `turn` = whose turn just ended; `order` = players still to build, first = `current`. */
  sbp?: { turn: number; order: number[] } | null;
  /** 5-6 players turn structure: 'paired' = official Paired Players (2021+ rule, default), 'sbp' = classic Special Building Phase (older editions).
   *  Absent in games saved before Paired Players existed: those 5-6 player games keep the Special Building Phase. */
  p56?: 'paired' | 'sbp';
  /** Paired Players markers (docs/rules/p56.md). `p1` rolls and does the full turn, `p2` (the third player to the left of p1) acts afterwards with
   *  `part: 2` (bank trade only, no roll). While `part === 2`, `current` is `p2`; otherwise `current === p1`. Null/absent unless p56 === 'paired'. */
  pp?: { p1: number; p2: number; part: 1 | 2 } | null;
  /** end-of-game statistics (absent in games saved before they existed; created lazily by apply()) */
  stats?: GameStats;
}

export type Action =
  | { type: 'placeSettlement'; vertex: number }
  | { type: 'placeRoad'; edge: number }
  | { type: 'placeShip'; edge: number }
  /** New World variant: place the next random port tile on a coastal edge (phase 'ports') */
  | { type: 'placePort'; edge: number }
  | { type: 'moveShip'; from: number; to: number }
  | { type: 'roll' }
  | { type: 'discard'; player: number; cards: Partial<Cards> }
  | { type: 'chooseGold'; player: number; cards: Partial<Hand> }
  | { type: 'moveRobber'; hex: number; victim?: number }
  /** hex = null puts the pirate back on the frame. `cloth`: Cloth for Catan, steal a cloth token instead of a card. */
  | { type: 'movePirate'; hex: number | null; victim?: number; cloth?: boolean }
  | { type: 'buildCity'; vertex: number }
  | { type: 'buyDev' }
  | { type: 'playKnight' }
  | { type: 'playRoadBuilding' }
  | { type: 'playYearOfPlenty'; a: Resource; b: Resource }
  | { type: 'playMonopoly'; resource: Resource }
  | { type: 'bankTrade'; give: Card; get: Card; gets?: Partial<Record<Card, number>> }
  | { type: 'playerTrade'; with: number; give: Partial<Cards>; get: Partial<Cards> }
  | { type: 'proposeTrade'; give: Partial<Cards>; get: Partial<Cards>; to?: number[] }
  | { type: 'respondTrade'; player: number; response: 'accept' | 'reject' | 'counter'; give?: Partial<Cards>; get?: Partial<Cards> }
  | { type: 'confirmTrade'; with: number }
  | { type: 'cancelTrade' }
  // Wonders of Catan
  | { type: 'claimWonder'; wonder: WonderId }
  | { type: 'buildWonderLevel' }
  // Cities & Knights (knights are identified by their intersection)
  | { type: 'recruitKnight'; vertex: number }
  | { type: 'promoteKnight'; vertex: number }
  | { type: 'activateKnight'; vertex: number }
  | { type: 'moveKnight'; from: number; to: number }
  | { type: 'displaceKnight'; from: number; to: number }
  /** the displaced knight's owner picks where it goes (only when it has somewhere to go; otherwise it is removed automatically) */
  | { type: 'moveDisplaced'; to: number }
  | { type: 'chaseRobber'; from: number; hex: number; victim?: number }
  /** Seafarers combo (CN3087 p.12): a knight touching the pirate's hex chases it to another sea hex */
  | { type: 'chasePirate'; from: number; hex: number; victim?: number }
  /** `vertex`: which of your cities receives the metropolis if this level wins one (default: your first free city) */
  | { type: 'improveCity'; track: Improvement; vertex?: number }
  | { type: 'buildWall'; vertex: number }
  | { type: 'placeMerchant'; hex: number }
  /** play a progress card (CN3087 p.10-16); `args` depends on the card (see ckprogress.ts) */
  | { type: 'playProgress'; card: ProgressCard; args?: ProgressArgs }
  /** answer the first pending decision of phase 'respond' */
  | { type: 'ckRespond'; level?: 1 | 2 | 3; deck?: Improvement; comm?: Commodity; cards?: Partial<Cards>; vertex?: number; index?: number; card?: ProgressCard }
  | { type: 'endTurn' };

/** Arguments of `playProgress` (only the fields a card needs). */
export interface ProgressArgs {
  dice?: [number, number];          // alchemy
  track?: Improvement;              // crane
  vertex?: number;                  // engineering (city), medicine (settlement), intrigue (knight)
  vertices?: number[];              // smithing (1-2 knights)
  hexes?: [number, number];         // invention
  hex?: number;                     // merchant, taxation
  resource?: Resource;              // resource monopoly
  commodity?: Commodity;            // trade monopoly
  card?: Card;                      // merchant fleet
  edge?: number;                    // diplomacy
  target?: number;                  // guild dues, espionage, treason
  offers?: { to: number; give: Resource }[]; // commercial harbor
}

export type Result = { ok: true; state: GameState } | { ok: false; error: string };

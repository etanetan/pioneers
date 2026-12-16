export type Resource = 'brick' | 'lumber' | 'wool' | 'grain' | 'ore';
export const RESOURCES: Resource[] = ['brick', 'lumber', 'wool', 'grain', 'ore'];
/** 'sea' = water, 'gold' = Seafarers gold field, 'fog' = undiscovered (Fog Islands) — true terrain stays in `GameState.sf.fog` (server only). */
export type Terrain = Resource | 'desert' | 'sea' | 'gold' | 'fog';
export type DevType = 'knight' | 'victoryPoint' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly';
export const DEV_TYPES: DevType[] = ['knight', 'victoryPoint', 'roadBuilding', 'yearOfPlenty', 'monopoly'];
export type Hand = Record<Resource, number>;
export type DevHand = Record<DevType, number>;

/** `region`: island id for Seafarers (0 = main/first island, -1 = sea/fog). `village`: Cloth for Catan village hex. */
export interface Hex { id: number; q: number; r: number; terrain: Terrain; number: number | null; vertices: number[]; region: number; village?: boolean }
export interface Vertex { id: number; x: number; y: number; hexes: number[]; neighbors: number[]; edges: number[] }
export interface Edge { id: number; a: number; b: number; hexes: number[] }
export interface Harbor { type: 'any' | Resource; edge: number }
export interface Board { hexes: Hex[]; vertices: Vertex[]; edges: Edge[]; harbors: Harbor[]; spiral?: number[] }

export type ScenarioId = 'base' | 'newShores' | 'fourIslands' | 'fogIslands' | 'desert' | 'tribe' | 'cloth' | 'pirates' | 'wonders' | 'newWorld';
export const SF_SCENARIOS: ScenarioId[] = ['newShores', 'fourIslands', 'fogIslands', 'desert', 'tribe', 'cloth', 'pirates', 'wonders', 'newWorld'];

export interface Building { owner: number; kind: 'settlement' | 'city' }
export interface Player {
  id: number; name: string; color: string;
  hand: Hand; dev: DevHand; newDev: DevHand; knightsPlayed: number;
}
export interface TradeResponse { kind: 'accept' | 'reject' | 'counter'; give?: Partial<Hand>; get?: Partial<Hand> }
/** give/get are from the proposer's perspective (proposer gives `give`, receives `get`). */
export interface TradeOffer { id: number; from: number; to: number[]; give: Partial<Hand>; get: Partial<Hand>; responses: Record<number, TradeResponse> }
export type Phase = 'ports' | 'setup' | 'roll' | 'discard' | 'gold' | 'robber' | 'main' | 'roadBuilding' | 'over';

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
  /** phase to return to once all gold picks are made */
  afterGold: Phase;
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
}

export type Action =
  | { type: 'placeSettlement'; vertex: number }
  | { type: 'placeRoad'; edge: number }
  | { type: 'placeShip'; edge: number }
  /** New World variant: place the next random port tile on a coastal edge (phase 'ports') */
  | { type: 'placePort'; edge: number }
  | { type: 'moveShip'; from: number; to: number }
  | { type: 'roll' }
  | { type: 'discard'; player: number; cards: Partial<Hand> }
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
  | { type: 'bankTrade'; give: Resource; get: Resource }
  | { type: 'playerTrade'; with: number; give: Partial<Hand>; get: Partial<Hand> }
  | { type: 'proposeTrade'; give: Partial<Hand>; get: Partial<Hand>; to?: number[] }
  | { type: 'respondTrade'; player: number; response: 'accept' | 'reject' | 'counter'; give?: Partial<Hand>; get?: Partial<Hand> }
  | { type: 'confirmTrade'; with: number }
  | { type: 'cancelTrade' }
  // Wonders of Catan
  | { type: 'claimWonder'; wonder: WonderId }
  | { type: 'buildWonderLevel' }
  | { type: 'endTurn' };

export type Result = { ok: true; state: GameState } | { ok: false; error: string };

export type Resource = 'brick' | 'lumber' | 'wool' | 'grain' | 'ore';
export const RESOURCES: Resource[] = ['brick', 'lumber', 'wool', 'grain', 'ore'];
export type Terrain = Resource | 'desert';
export type DevType = 'knight' | 'victoryPoint' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly';
export const DEV_TYPES: DevType[] = ['knight', 'victoryPoint', 'roadBuilding', 'yearOfPlenty', 'monopoly'];
export type Hand = Record<Resource, number>;
export type DevHand = Record<DevType, number>;

export interface Hex { id: number; q: number; r: number; terrain: Terrain; number: number | null; vertices: number[] }
export interface Vertex { id: number; x: number; y: number; hexes: number[]; neighbors: number[]; edges: number[] }
export interface Edge { id: number; a: number; b: number }
export interface Harbor { type: 'any' | Resource; edge: number }
export interface Board { hexes: Hex[]; vertices: Vertex[]; edges: Edge[]; harbors: Harbor[] }

export interface Building { owner: number; kind: 'settlement' | 'city' }
export interface Player {
  id: number; name: string; color: string;
  hand: Hand; dev: DevHand; newDev: DevHand; knightsPlayed: number;
}
export interface TradeResponse { kind: 'accept' | 'reject' | 'counter'; give?: Partial<Hand>; get?: Partial<Hand> }
/** give/get are from the proposer's perspective (proposer gives `give`, receives `get`). */
export interface TradeOffer { id: number; from: number; to: number[]; give: Partial<Hand>; get: Partial<Hand>; responses: Record<number, TradeResponse> }
export type Phase = 'setup' | 'roll' | 'discard' | 'robber' | 'main' | 'roadBuilding' | 'over';

export interface GameState {
  seed: number; rng: number;
  board: Board;
  players: Player[];
  buildings: (Building | null)[];
  roads: (number | null)[];
  robber: number;
  bank: Hand;
  devDeck: DevType[];
  phase: Phase;
  current: number;
  turn: number;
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
}

export type Action =
  | { type: 'placeSettlement'; vertex: number }
  | { type: 'placeRoad'; edge: number }
  | { type: 'roll' }
  | { type: 'discard'; player: number; cards: Partial<Hand> }
  | { type: 'moveRobber'; hex: number; victim?: number }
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
  | { type: 'endTurn' };

export type Result = { ok: true; state: GameState } | { ok: false; error: string };

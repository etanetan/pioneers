/** Pure UI-logic helpers for the Seafarers scenario UI (unit-tested in tests/ui-logic.test.ts). */
import { RESOURCES } from '@/engine';
import type { ClientState, GameState, Hand, WonderId } from '@/engine';
import { WONDER_COST, WONDER_LEVELS, wonderOf, wonderRequirement } from '@/engine/sf/wonders';
import { piratesLine, piratesWarshipCount } from '@/engine/sf/pirates';

// ---------- tap disambiguation ----------
export interface TapCand { id: number; x: number; y: number }
export type TapResult = { kind: 'none' } | { kind: 'one'; id: number } | { kind: 'choose'; ids: number[] };

/**
 * Resolve a tap at client point (px,py) against candidate spots (their on-screen centres, CSS px).
 * Nearest candidate within `reach` wins; when the runner-up is within `margin` px of the nearest (a genuine
 * "between two ghosts" tap) the caller must ask which one (max 3 choices, nearest first).
 */
export function pickTap(px: number, py: number, cands: TapCand[], reach = 40, margin = 12): TapResult {
  const near = cands.map(c => ({ id: c.id, d: Math.hypot(c.x - px, c.y - py) })).filter(c => c.d <= reach).sort((a, b) => a.d - b.d);
  if (!near.length) return { kind: 'none' };
  const close = near.filter(c => c.d - near[0].d <= margin);
  if (close.length === 1) return { kind: 'one', id: close[0].id };
  return { kind: 'choose', ids: close.slice(0, 3).map(c => c.id) };
}

// ---------- Seafarers free placement: road or ship (setup step "road", Road Building) ----------
/** Chooser caption shown whenever both a road edge and a ship edge are legal (phone + desktop). */
export const FREE_KIND_HINT = 'Place a road or a ship — tap Road or Ship, then an edge';
/**
 * Show BOTH legal edge sets at once, each edge with exactly one kind so a tap is unambiguous.
 * An edge legal for both (a coastal edge: road or ship) goes to the kind the player selected (`chosen`);
 * the other kind keeps only its exclusive edges (land|land for roads, sea|sea for ships). Every sea-only edge
 * therefore places a ship on a direct tap even while Road is selected.
 */
export function splitFreeSpots(road: Iterable<number>, ship: Iterable<number>, chosen: 'road' | 'ship'): { roads: Set<number>; ships: Set<number> } {
  const r = new Set(road), sh = new Set(ship);
  const roads = new Set<number>(), ships = new Set<number>();
  for (const e of r) if (chosen === 'road' || !sh.has(e)) roads.add(e);
  for (const e of sh) if (chosen === 'ship' || !r.has(e)) ships.add(e);
  return { roads, ships };
}
export type FreeKind = 'road' | 'ship';
/** Which piece is active while free-placing: the selected kind if legal, else the only legal kind (auto-select), else road. */
export function freeKindOf(placeKind: FreeKind, roadOk: boolean, shipOk: boolean): FreeKind {
  if (placeKind === 'ship' && shipOk) return 'ship';
  if (!roadOk && shipOk) return 'ship';
  return 'road';
}
/** Both kinds legal -> show the prominent Road | Ship chooser; one kind legal -> no chooser, auto-select. */
export const needsKindChooser = (roadOk: boolean, shipOk: boolean) => roadOk && shipOk;

// ---------- wide-map fit ----------
/** Initial pan/zoom for a board whose viewBox aspect is `aspect` (w/h) inside a w x h container. */
export function fitTransform(aspect: number, w: number, h: number): { x: number; y: number; k: number } {
  if (!(w > 0) || !(h > 0) || !(aspect > 0)) return { x: 0, y: 0, k: 1 };
  // Home view = whole board visible ('meet' fit is done by the SVG's own viewBox): no cropping on wide scenario maps in
  // portrait. Players can still pinch / wheel / +- to zoom in, and ⤢ brings them back here.
  return { x: 0, y: 0, k: 1 };
}
export const isWideMap = (aspect: number) => aspect > 1.15;

// ---------- wonders ----------
export const WONDER_NAME: Record<string, string> = { bridge: 'Great Bridge', wall: 'Great Wall', theater: 'Grand Theater', castle: 'Grand Castle', monument: 'Grand Monument' };
export const WONDER_ICON: Record<string, string> = { bridge: '🌉', wall: '🧱', theater: '🎭', castle: '🏰', monument: '🗿' };
export const WONDER_REQ: Record<string, string> = {
  bridge: 'A settlement or city on a Great Bridge marker (B)',
  wall: 'A settlement or city on a Great Wall marker (W)',
  theater: '2 cities',
  castle: '1 city and 6+ victory points',
  monument: 'A city at a harbour and a trade route of 5+ roads/ships',
};
const afford = (h: Hand, c: Partial<Hand>) => RESOURCES.every(r => h[r] >= (c[r] ?? 0));

export interface WonderRow {
  id: WonderId; owner: number | null; level: number; levels: number;
  cost: Partial<Hand>; req: string; reqMet: boolean; reqWhy: string | null; mine: boolean;
  canClaim: boolean; canBuild: boolean; why: string | null;
}
/** One row per wonder tile with everything the panel needs (button enablement included). */
export function wonderRows(s: ClientState, me: number | null): WonderRow[] {
  const g = s as unknown as GameState; const tiles = s.sf.wonders?.tiles ?? [];
  const myTurn = me !== null && s.current === me && s.phase === 'main';
  const hand = me !== null ? s.players[me].hand : undefined;
  const have = me !== null ? wonderOf(g, me) : null;
  return tiles.map(t => {
    const reqWhy = me !== null ? wonderRequirement(g, me, t.id) : 'Spectating';
    const reqMet = reqWhy === null; const mine = t.owner !== null && t.owner === me;
    let why: string | null = null; let canClaim = false, canBuild = false;
    if (t.owner === null) {
      if (!myTurn) why = 'Only on your turn'; else if (have) why = 'You already claimed a wonder'; else if (!reqMet) why = reqWhy; else canClaim = true;
    } else if (mine) {
      if (!myTurn) why = 'Only on your turn'; else if (t.level >= WONDER_LEVELS) why = 'Complete'; else if (!hand || !afford(hand, WONDER_COST[t.id])) why = 'Not enough cards for the next level'; else canBuild = true;
    }
    return { id: t.id, owner: t.owner, level: t.level, levels: WONDER_LEVELS, cost: WONDER_COST[t.id], req: WONDER_REQ[t.id], reqMet, reqWhy, mine, canClaim, canBuild, why };
  });
}

// ---------- pirates ----------
export interface LineStatus { ships: number; warships: number; reached: boolean; captured: boolean; lairs: number; hasFort: boolean; broken: boolean; text: string }
/** Per-player status of the ship line to the pirate fortress (Pirate Islands). */
export function lineStatus(s: ClientState, p: number): LineStatus | null {
  const P = s.sf.pirates; if (!P) return null;
  const g = s as unknown as GameState; const fort = P.fortresses.find(f => f.player === p);
  if (!fort) return { ships: 0, warships: 0, reached: false, captured: false, lairs: 0, hasFort: false, broken: false, text: 'no fortress' };
  const line = piratesLine(g, p); const w = piratesWarshipCount(g, p);
  const ships = line ? line.edges.length : 0;
  const reached = !!line && ships > 0 && line.verts[line.verts.length - 1] === fort.vertex && !fort.captured;
  const text = fort.captured ? 'fortress captured ✓' : reached ? `line reaches the fortress · ${w} warship${w === 1 ? '' : 's'}` : `line ${ships} ship${ships === 1 ? '' : 's'} · ${w} warship${w === 1 ? '' : 's'}`;
  return { ships, warships: w, reached, captured: fort.captured, lairs: fort.lairs, hasFort: true, broken: line === null, text };
}
/** The compulsory-attack warning shown before ending the turn (null = nothing to warn about). */
export function endTurnWarning(s: ClientState, me: number | null): string | null {
  if (me === null || s.current !== me || s.phase !== 'main') return null;
  const st = lineStatus(s, me); if (!st?.reached) return null;
  return `Ending your turn attacks the fortress: you have ${st.warships} warship${st.warships === 1 ? '' : 's'}`;
}
export function attackText(s: ClientState): string | null {
  const a = s.sf.pirates?.lastAttack; if (!a) return null;
  const nm = s.players[a.player]?.name ?? '?';
  return `${nm} ${a.warships} ⚔ vs 🎲${a.die}: ${a.result === 'win' ? 'lair destroyed' : a.result === 'lose2' ? '2 ships lost' : '1 ship lost'}`;
}

// ---------- cloth / tribe / fog ----------
export function clothStatus(s: ClientState): { empty: number; total: number; supply: number } | null {
  const c = s.sf.cloth; if (!c) return null;
  return { empty: c.villages.filter(v => v.cloth === 0).length, total: c.villages.length, supply: c.supply };
}
export function tokenCounts(s: ClientState): { vp: number; dev: number; port: number; total: number } | null {
  if (s.scenario !== 'tribe') return null;
  const t = Object.values(s.sf.tokens); const n = (k: string) => t.filter(x => x.kind === k).length;
  return { vp: n('vp'), dev: n('dev'), port: n('port'), total: t.length };
}

// ---------- "what to do next" ----------
export function nextHint(s: ClientState, o: { me: number | null; myTurn: boolean; iOweGold: boolean; iOweDiscard: boolean; mode: string | null; selShip: number | null; sc: boolean; canKnight?: boolean; canAlchemy?: boolean }): string {
  const sc = s.scenario;
  if (s.phase === 'over') return 'Game over';
  if (s.phase === 'ports') return o.myTurn ? 'Tap a glowing ⚓ coastal edge to place the next port tile' : 'Waiting for the next port';
  if (s.phase === 'setup') {
    if (!o.myTurn) return 'Wait for your turn to place';
    if (s.setup.step === 'settlement') return sc === 'pirates' ? 'Tap a glowing spot on the main island' : sc === 'cloth' ? 'Tap a glowing spot (not on the village islands)' : 'Tap a glowing spot';
    return o.sc ? 'Tap a glowing road/ship spot — pick Road or Ship above' : 'Tap a glowing road spot';
  }
  if (s.phase === 'displace') return s.ck?.displaced?.player === o.me ? 'Tap a glowing spot on your routes' : 'Waiting for the displaced knight';
  if (s.phase === 'respond') {
    const q = s.ck?.queue[0];
    if (q?.kind === 'pillage') return q.player === o.me ? 'Tap a red-ringed city to lose (a wall on it is lost too)' : `${s.players[q.player].name} is choosing a city to lose…`;
    if (!q || q.player !== o.me) return 'Waiting for the card to resolve';
    return q.kind === 'treason' ? 'Tap one of your knights to remove it' : q.kind === 'treasonPlace' ? 'Tap a glowing spot next to your road' : 'Answer the card prompt';
  }
  if (s.phase === 'gold') return o.iOweGold ? 'Choose any resources from the bank' : 'Waiting for others to choose';
  if (s.phase === 'discard') return o.iOweDiscard ? 'Pick cards to discard, then confirm' : 'Waiting for discards';
  if (s.phase === 'robber') return o.myTurn ? (sc === 'pirates' ? 'Choose who to steal from' : s.sf.pirateInPlay ? 'Tap a land hex (robber) or a sea hex (pirate)' : 'Tap a glowing hex') : 'Waiting for the robber';
  if (s.phase === 'roadBuilding') return o.myTurn ? 'Tap glowing spots for your free pieces' : 'Waiting';
  if (s.pp && s.pp.part === 2 && s.phase === 'main' && o.myTurn && !o.mode) return 'Player 2: build, trade with the bank, or end — no roll, no player trades';
  if (s.phase === 'sbp') return o.myTurn ? 'Special Building: build or buy a dev card — no trades' : 'Special Building Phase — only the builder acts';
  if (s.phase === 'roll') return o.myTurn ? (s.ck ? (o.canAlchemy ? 'Roll the dice (Alchemy can be played first)' : 'Roll the dice') : sc === 'pirates' ? 'Roll — the pirate fleet moves with the smaller die' : (o.canKnight ? 'Roll (or play a Knight)' : 'Roll the dice')) : 'Waiting for the roll';
  if (!o.myTurn) return 'Watch the log — trade offers appear here';
  if (o.mode === 'moveShip') return o.selShip === null ? 'Tap one of your glowing ships' : 'Tap a destination for the ship';
  if (o.mode === 'ship') return 'Tap a ghost ship (two close? a chooser opens)';
  if (o.mode === 'road' || o.mode === 'settlement' || o.mode === 'city') return 'Tap a glowing spot · ✕ to cancel';
  const tips: Record<string, string> = {
    wonders: 'Claim a wonder, then build its levels (🏛️)',
    pirates: 'Extend your ship line to the fortress; Knights arm ships',
    cloth: 'Connect roads/ships to a village to take cloth',
    tribe: 'Sail onto tokens (★ VP, 🃏 card, ⚓ port)',
    fogIslands: 'Build next to fog (?) to reveal hexes',
    newShores: 'Sail to a small island for bonus VP',
    fourIslands: 'Settle a new island for bonus VP',
    newWorld: 'Settle an unexplored island for +1 VP; win at 12 VP',
    desert: 'Build, trade, or end your turn',
  };
  return tips[sc] ?? 'Build, trade, or end your turn';
}

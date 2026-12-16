/**
 * Cities & Knights (CN3087) slice 2a: knights, city improvements + metropolises, city walls, merchant.
 * Reducer cases for the new actions (called from game.ts `step`); see docs/rules/ck.md for citations and decisions.
 * game.ts imports this file and this file imports game.ts: only function bodies cross the cycle (nothing runs at load).
 */
import { Action, Commodity, GameState, Hand, Improvement, Knight, RESOURCES, Resource } from './types';
import { isLandTerrain, vertexLand } from './geo';
import { CK_KNIGHT_LIMITS, CK_MAX_WALLS } from './ck';
import { pirateHexes, pirateVictimsAt, robberHexes, robberVictimsAt, steal } from './game';

/** Costs. CN3087 prints the cost icons on the player aid (not in the extracted text); these are the standard C&K costs. */
export const CK_COSTS = {
  recruit: { wool: 1, ore: 1 } as Partial<Hand>,
  promote: { wool: 1, ore: 1 } as Partial<Hand>,
  activate: { grain: 1 } as Partial<Hand>,
  wall: { brick: 2 } as Partial<Hand>,
};
/** Commodity each improvement track is paid with (CN3087 p.8: trade = cloth, politics = coin, science = paper); level n costs n of them. */
export const CK_TRACK_COMMODITY: Record<Improvement, Commodity> = { trade: 'cloth', politics: 'coin', science: 'paper' };
export const CK_TRACKS: Improvement[] = ['trade', 'politics', 'science'];
export const CK_MAX_LEVEL = 5;
/** Cost (in the track's commodity) of moving a cube up to `level` (1-5). */
export const ckImproveCost = (level: number): number => level;

const canPay = (hand: Hand, c: Partial<Hand>) => RESOURCES.every(r => hand[r] >= (c[r] ?? 0));
function payRes(s: GameState, p: number, c: Partial<Hand>) { for (const r of RESOURCES) { const n = c[r] ?? 0; s.players[p].hand[r] -= n; s.bank[r] += n; } }

export const knightAt = (s: GameState, v: number): Knight | undefined => s.ck?.knights.find(k => k.vertex === v);
export const ckKnightCount = (s: GameState, p: number, level: 1 | 2 | 3): number => (s.ck?.knights ?? []).filter(k => k.owner === p && k.level === level).length;
export const ckHasCity = (s: GameState, p: number): boolean => s.buildings.some(b => b && b.owner === p && b.kind === 'city');
/** Cities of p without a metropolis (a metropolis needs a free city, one metropolis per city; CN3087 p.8). */
export const ckFreeCities = (s: GameState, p: number): number[] =>
  s.buildings.map((b, i) => (b && b.owner === p && b.kind === 'city' && !b.metropolis ? i : -1)).filter(i => i >= 0);
/** Metropolis on a track: its city (vertex) or -1. */
export const ckMetropolisAt = (s: GameState, track: Improvement): number => s.buildings.findIndex(b => !!b && b.metropolis === track);

/** A knight may take a knight action (move/displace/chase) when active and not activated this turn (CN3087 p.9). */
export const ckKnightCanAct = (s: GameState, k: Knight): boolean => k.active && k.activatedTurn !== s.turn;

/**
 * Where p's knight at `from` can go along p's continuous routes (CN3087 p.9-10): it may pass intersections holding p's own
 * pieces (buildings and knights) but never an opponent's piece. `empty` = valid stops (no building, no knight);
 * `enemy` = opponents' knights it could displace (route ends there). Roads only (Seafarers ships: later slice).
 */
export function knightReach(s: GameState, p: number, from: number): { empty: number[]; enemy: number[] } {
  const { vertices, edges } = s.board;
  const empty: number[] = [], enemy: number[] = [];
  // Seafarers combo (CN3087 p.12): routes are continuous runs of p's roads AND ships. Roads and ships join only at an
  // intersection holding one of p's own pieces (building or knight), as in Seafarers; a state is (vertex, kind of the edge we arrived by).
  const seen = new Set<string>(); const stops = new Set<number>([from]);
  const stack: [number, number][] = [[from, 0]]; // kind 0 = start (any edge may leave)
  seen.add(`${from}:0`);
  while (stack.length) {
    const [u, arrived] = stack.pop()!;
    const own = u === from || s.buildings[u]?.owner === p || knightAt(s, u)?.owner === p; // may switch between roads and ships here
    for (const e of vertices[u].edges) {
      const kind = s.roads[e] === p ? 1 : s.sf?.ships[e] === p ? 2 : 0;
      if (!kind || (arrived && kind !== arrived && !own)) continue;
      const w = edges[e].a === u ? edges[e].b : edges[e].a;
      const key = `${w}:${kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const b = s.buildings[w]; const k = knightAt(s, w);
      if (b) { if (b.owner === p) stack.push([w, kind]); continue; } // own building: pass through; opponent building: blocked
      if (k) { if (k.owner === p) stack.push([w, kind]); else if (!enemy.includes(w)) enemy.push(w); continue; }
      if (!stops.has(w)) { stops.add(w); empty.push(w); }
      stack.push([w, kind]);
    }
  }
  return { empty: empty.filter(v => v !== from), enemy };
}

/** Empty intersections where p may recruit a knight: next to one of p's roads or ships (ships obey road rules, CN3087 p.12), land, nothing standing there (no distance rule). */
export function recruitSpots(s: GameState, p: number): number[] {
  const out: number[] = [];
  for (const v of s.board.vertices) {
    if (s.buildings[v.id] || knightAt(s, v.id) || !vertexLand(s.board, v.id)) continue;
    if (v.edges.some(e => s.roads[e] === p || s.sf?.ships[e] === p)) out.push(v.id);
  }
  return out;
}

/** Aqueduct (science level 3): owed 1 resource when the Production phase paid nothing (bank must still have a resource). */
export function ckAqueductOwed(s: GameState, p: number, received: boolean): boolean {
  if (!s.ck || received || s.ck.improvements[p].science < 3) return false;
  return RESOURCES.some(r => s.bank[r] > 0);
}

function ownKnight(s: GameState, v: number): Knight | string {
  const k = knightAt(s, v);
  if (!k || k.owner !== s.current) return 'You have no knight there';
  return k;
}

/** Shared robber steal (a 7 or a chased-away robber): hex must be a legal robber hex, victim chosen when several. */
function moveRobberTo(s: GameState, hex: number, victim: number | undefined): string | null {
  if (!robberHexes(s).includes(hex)) return 'Must move robber to a different land hex';
  s.robber = hex;
  const victims = robberVictimsAt(s, hex, s.current);
  if (victims.length > 0) {
    let v = victim;
    if (v === undefined && victims.length === 1) v = victims[0];
    if (v === undefined || !victims.includes(v)) return 'Choose a valid victim';
    steal(s, s.current, v);
  } else if (victim !== undefined) return 'No such victim';
  return null;
}

/** A knight (already taken off the board) was displaced from `at`: its owner now moves it along their routes, or it is removed (CN3087 p.10). */
export function startDisplaced(s: GameState, v: Knight, at: number): void {
  const ck = s.ck!;
  const dests = knightReach(s, v.owner, at).empty;
  if (!dests.length) { s.log.push(`${s.players[v.owner].name}'s knight has nowhere to go and is removed.`); return; }
  ck.displaced = { player: v.owner, from: at, level: v.level, active: v.active, activatedTurn: v.activatedTurn, promotedTurn: v.promotedTurn };
  s.trade = null; s.phase = 'displace';
}

export function ckAction(s: GameState, a: Action): string | null {
  const ck = s.ck; if (!ck) return 'Not a Cities & Knights game';
  const p = s.current; const me = s.players[p]; const name = me.name;
  if (a.type === 'moveDisplaced') {
    if (s.phase !== 'displace' || !ck.displaced) return 'No displaced knight';
    const d = ck.displaced;
    if (!knightReach(s, d.player, d.from).empty.includes(a.to)) return 'The knight cannot go there';
    ck.knights.push({ owner: d.player, vertex: a.to, level: d.level, active: d.active, activatedTurn: d.activatedTurn, promotedTurn: d.promotedTurn });
    ck.displaced = null; s.phase = 'main';
    s.log.push(`${s.players[d.player].name} moves the displaced knight.`);
    return null;
  }
  if (s.phase !== 'main') return 'Cannot do that now';
  switch (a.type) {
    case 'recruitKnight': {
      if (ckKnightCount(s, p, 1) >= CK_KNIGHT_LIMITS[1]) return 'No basic knights left: promote one first';
      if (!canPay(me.hand, CK_COSTS.recruit)) return 'Cannot afford a knight';
      if (!recruitSpots(s, p).includes(a.vertex)) return 'A knight must stand on an empty intersection next to your road';
      payRes(s, p, CK_COSTS.recruit);
      ck.knights.push({ owner: p, vertex: a.vertex, level: 1, active: false }); // starts inactive (laid down)
      s.log.push(`${name} recruits a knight.`);
      return null;
    }
    case 'promoteKnight': {
      const k = ownKnight(s, a.vertex); if (typeof k === 'string') return k;
      if (k.level >= 3) return 'Already a mighty knight';
      if (k.promotedTurn === s.turn) return 'A knight can only be promoted once per turn';
      const next = (k.level + 1) as 2 | 3;
      if (next === 3 && ck.improvements[p].politics < 3) return 'Mighty knights need Politics level 3 (Fortress)';
      if (ckKnightCount(s, p, next) >= CK_KNIGHT_LIMITS[next]) return 'No knights of the next level left';
      if (!canPay(me.hand, CK_COSTS.promote)) return 'Cannot afford to promote';
      payRes(s, p, CK_COSTS.promote);
      k.level = next; k.promotedTurn = s.turn; // same piece slot: keeps its status
      s.log.push(`${name} promotes a knight.`);
      return null;
    }
    case 'activateKnight': {
      const k = ownKnight(s, a.vertex); if (typeof k === 'string') return k;
      if (k.active) return 'That knight is already active';
      if (!canPay(me.hand, CK_COSTS.activate)) return 'Cannot afford to activate (1 grain)';
      payRes(s, p, CK_COSTS.activate);
      k.active = true; k.activatedTurn = s.turn; // may not act this turn
      s.log.push(`${name} activates a knight.`);
      return null;
    }
    case 'moveKnight': {
      const k = ownKnight(s, a.from); if (typeof k === 'string') return k;
      if (!ckKnightCanAct(s, k)) return k.active ? 'A knight activated this turn cannot act until next turn' : 'That knight is not active';
      if (!knightReach(s, p, a.from).empty.includes(a.to)) return 'The knight cannot reach that intersection along your routes';
      k.vertex = a.to; k.active = false;
      s.log.push(`${name} moves a knight.`);
      return null;
    }
    case 'displaceKnight': {
      const k = ownKnight(s, a.from); if (typeof k === 'string') return k;
      if (!ckKnightCanAct(s, k)) return k.active ? 'A knight activated this turn cannot act until next turn' : 'That knight is not active';
      if (!knightReach(s, p, a.from).enemy.includes(a.to)) return 'No opposing knight you can reach there';
      const v = knightAt(s, a.to)!;
      if (v.level >= k.level) return 'Your knight must be stronger';
      ck.knights = ck.knights.filter(x => x !== v);
      k.vertex = a.to; k.active = false;
      s.log.push(`${name} displaces ${s.players[v.owner].name}'s knight.`);
      startDisplaced(s, v, a.to);
      return null;
    }
    case 'chaseRobber': {
      const k = ownKnight(s, a.from); if (typeof k === 'string') return k;
      if (!ckKnightCanAct(s, k)) return k.active ? 'A knight activated this turn cannot act until next turn' : 'That knight is not active';
      if (!ck.robberActive || s.robber < 0) return 'The robber is not active yet';
      if (!s.board.vertices[a.from].hexes.includes(s.robber)) return 'The knight must be next to the robber';
      const e = moveRobberTo(s, a.hex, a.victim); if (e) return e;
      k.active = false;
      s.log.push(`${name}'s knight chases away the robber.`);
      return null;
    }
    case 'chasePirate': {
      // Seafarers combo (CN3087 p.12): a knight on a sea intersection (or any knight touching the pirate's hex) chases the pirate like the robber.
      const k = ownKnight(s, a.from); if (typeof k === 'string') return k;
      if (!ckKnightCanAct(s, k)) return k.active ? 'A knight activated this turn cannot act until next turn' : 'That knight is not active';
      if (!s.sf.pirateInPlay || s.sf.pirate === null) return 'The pirate is not in play yet';
      if (!s.board.vertices[a.from].hexes.includes(s.sf.pirate)) return 'The knight must be next to the pirate';
      if (!pirateHexes(s).includes(a.hex)) return 'Pirate must move to a different sea hex';
      s.sf.pirate = a.hex;
      const victims = pirateVictimsAt(s, a.hex, p);
      if (victims.length > 0) {
        let v = a.victim;
        if (v === undefined && victims.length === 1) v = victims[0];
        if (v === undefined || !victims.includes(v)) return 'Choose a valid victim';
        steal(s, p, v);
      } else if (a.victim !== undefined) return 'No such victim';
      k.active = false;
      s.log.push(`${name}'s knight chases away the pirate.`);
      return null;
    }
    case 'improveCity': {
      if (!CK_TRACKS.includes(a.track)) return 'Unknown improvement track';
      if (!ckHasCity(s, p)) return 'You need a city to make improvements';
      const lvl = ck.improvements[p][a.track];
      if (lvl >= CK_MAX_LEVEL) return 'That track is complete';
      const next = lvl + 1, comm = CK_TRACK_COMMODITY[a.track], cost = Math.max(0, ckImproveCost(next) - (ck.discount === 'crane' ? 1 : 0));
      if (me.comm[comm] < cost) return `Need ${cost} ${comm}`;
      // metropolis (CN3087 p.8): first to level 4 takes it; a player reaching level 5 takes it over from a level-4 holder
      const mv = ckMetropolisAt(s, a.track);
      const holder = mv >= 0 ? s.buildings[mv]!.owner : null;
      const take = (next === 4 && holder === null) || (next === 5 && (holder === null || (holder !== p && ck.improvements[holder][a.track] < 5)));
      let site = -1;
      if (take) {
        const free = ckFreeCities(s, p);
        if (!free.length) return 'You need a city without a metropolis for this level';
        site = a.vertex ?? free[0];
        if (!free.includes(site)) return 'The metropolis must go on one of your cities without a metropolis';
      }
      me.comm[comm] -= cost; ck.supply[comm] += cost;
      ck.improvements[p][a.track] = next;
      s.log.push(`${name} improves ${a.track} to level ${next}.`);
      if (take) {
        if (mv >= 0) { delete s.buildings[mv]!.metropolis; s.log.push(`${name} takes the ${a.track} metropolis from ${s.players[holder!].name}.`); }
        else s.log.push(`${name} takes the ${a.track} metropolis (2 VP).`);
        s.buildings[site]!.metropolis = a.track;
      }
      if (next === 3) s.log.push(`${name} gains ${a.track === 'trade' ? 'the Trading House' : a.track === 'politics' ? 'the Fortress' : 'the Aqueduct'}.`);
      return null;
    }
    case 'buildWall': {
      const b = s.buildings[a.vertex];
      if (!b || b.owner !== p || b.kind !== 'city') return 'Walls go under your own cities';
      if (b.wall) return 'That city already has a wall';
      if (ck.walls[p] >= CK_MAX_WALLS) return 'You may have at most 3 city walls';
      const free = ck.discount === 'engineering';
      if (!free && !canPay(me.hand, CK_COSTS.wall)) return 'Cannot afford a city wall';
      if (!free) payRes(s, p, CK_COSTS.wall);
      b.wall = true; ck.walls[p]++;
      s.log.push(`${name} builds a city wall.`);
      return null;
    }
    case 'placeMerchant': {
      if ((ck.merchantPlays[p] ?? 0) < 1) return 'You do not have a Merchant to play';
      const e = merchantSpotError(s, p, a.hex); if (e) return e;
      ck.merchantPlays[p]--;
      ck.merchant = { hex: a.hex, owner: p };
      s.log.push(`${name} takes the merchant (1 VP).`);
      return null;
    }
  }
  return 'Unknown action';
}

/** Merchant placement (CN3087 p.7, p.12): a land hex next to one of your buildings; never a gold field. */
export function merchantSpotError(s: GameState, p: number, hex: number): string | null {
  const h = s.board.hexes[hex];
  if (!h || !isLandTerrain(h.terrain)) return 'The merchant goes on a land hex';
  if (h.terrain === 'gold') return 'The merchant may not stand on a gold field';
  if (!h.vertices.some(v => s.buildings[v]?.owner === p)) return 'The merchant must be next to one of your buildings';
  if (s.ck?.merchant?.hex === hex && s.ck.merchant.owner === p) return 'You already control the merchant there';
  return null;
}
export type { Resource };

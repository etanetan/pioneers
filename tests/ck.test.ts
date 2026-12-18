/**
 * Cities & Knights (CN3087) slice 1 tests: setup, turn phases, commodities/production, event die, barbarian track/attack.
 * Every title starts with its docs/rules/CHECKLIST.md id (CK-xxx); a row is ticked only when all its tests pass.
 * Scenery (buildings/knights/walls) is put on the board directly; the behaviour under test goes through apply() or the
 * exported rule helpers. See docs/rules/ck.md for citations and decisions.
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, Resource, Commodity, EventFace, EVENT_FACES, EVENT_DIE, Hand, CommHand,
  legalSetupSettlement, legalSetupRoad, setupPlayer, setupRound, count, publicVP,
  ckBarbarianStrength, ckDefenderStrength, ckTotalDefenderStrength, ckHandLimit,
  CK_BARBARIAN_TRACK, CK_START_COMMODITIES, randInt, vertexLand, playerCardTotal,
} from '../src/engine';

const NAMES = ['A', 'B', 'C', 'D'];
type S = GameState;
function must(s: S, a: Action): S { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; }
const err = (s: S, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };

/** Deterministic RNG state that makes the next ckRoll draw (red, yellow, event face). */
const rngCache = new Map<string, number>();
function rngFor(red: number, yellow: number, face: EventFace): number {
  const key = `${red},${yellow},${face}`;
  const hit = rngCache.get(key); if (hit !== undefined) return hit;
  const fi = EVENT_DIE.indexOf(face);
  for (let r = 0; r < 1_000_000; r++) {
    const t = { rng: r };
    if (randInt(t, 6) === red - 1 && randInt(t, 6) === yellow - 1 && randInt(t, 6) === fi) { rngCache.set(key, r); return r; }
  }
  throw new Error('no rng state for ' + key);
}
const rollAs = (s: S, red: number, yellow: number, face: EventFace): S => {
  const c = structuredClone(s); c.rng = rngFor(red, yellow, face);
  if (c.phase === 'main') c.phase = 'roll'; // successive-roll test helper: simulate the next turn's Roll Dice phase
  return must(c, { type: 'roll' });
};
const rollSum = (s: S, sum: number, face: EventFace = 'science'): S => {
  const red = Math.max(1, sum - 6), yellow = sum - red;
  return rollAs(s, red, yellow, face);
};

/** Cities & Knights game with an empty board, in player 0's Roll Dice phase (roll), full supply. */
function blank(seed = 11, n = 4, phase: 'roll' | 'main' = 'roll'): S {
  const s = newGame(seed, NAMES.slice(0, n), { ck: true });
  s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
  s.phase = phase; s.current = 0; s.turn = 1; s.dice = null;
  s.setup = { index: 2 * n, step: 'settlement', lastVertex: null };
  return s;
}
const bld = (s: S, p: number, v: number, kind: 'settlement' | 'city' = 'settlement', extra: { flipped?: boolean; metropolis?: 'trade' | 'politics' | 'science' } = {}) => {
  s.buildings[v] = { owner: p, kind, ...extra };
};
const fund = (s: S, p: number, h: Partial<Hand & CommHand>) => {
  for (const [k, n] of Object.entries(h) as [string, number][]) {
    if (k === 'paper' || k === 'cloth' || k === 'coin') { s.players[p].comm[k] += n; s.ck!.supply[k] -= n; }
    else { s.players[p].hand[k as Resource] += n; s.bank[k as Resource] -= n; }
  }
};
const setHand = (s: S, p: number, h: Partial<Hand>, c: Partial<CommHand> = {}) => {
  s.players[p].hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0, ...h };
  s.players[p].comm = { paper: 0, cloth: 0, coin: 0, ...c };
};
const hexWith = (s: S, terrain: string) => s.board.hexes.find(h => h.terrain === terrain && h.number !== null)!;
const knight = (s: S, owner: number, level: 1 | 2 | 3, active: boolean) => s.ck!.knights.push({ owner, vertex: 0, level, active });
const lvl = (s: S, p: number) => s.ck!.knights.filter(k => k.owner === p && k.active).reduce((n, k) => n + k.level, 0);
void lvl;

describe('Cities & Knights (CN3087) slice 1', () => {
  it('CK-001 setup: round 1 is settlement + road in turn order; round 2 is a city + road in reverse order, and the city pays 1 resource per adjacent hex (no commodities)', () => {
    let s = newGame(3, NAMES, { ck: true });
    const n = NAMES.length;
    const zero = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 };
    const zeroComm = { paper: 0, cloth: 0, coin: 0 };
    expect(s.phase).toBe('setup');
    const round1: number[] = [];
    for (let i = 0; i < n; i++) { // round 1: settlement + road, forward order, no starting resources
      const p = setupPlayer(s);
      expect(setupRound(s)).toBe(0);
      const v = s.board.vertices.find(v => legalSetupSettlement(s, p, v.id))!;
      const a = must(s, { type: 'placeSettlement', vertex: v.id });
      expect(a.buildings[v.id]).toEqual({ owner: p, kind: 'settlement' });
      expect(a.players[p].hand).toEqual(zero);
      expect(a.players[p].comm).toEqual(zeroComm);
      round1.push(p);
      const e = a.board.vertices[v.id].edges.find(e => legalSetupRoad(a, e))!;
      s = must(a, { type: 'placeRoad', edge: e });
      expect(s.roads[e]).toBe(p);
    }
    expect(round1).toEqual([0, 1, 2, 3]);
    const round2: number[] = [];
    for (let i = 0; i < n; i++) { // round 2: CITY + road, reverse order; city pays 1 resource per adjacent hex
      const p = setupPlayer(s);
      expect(setupRound(s)).toBe(1);
      const v = s.board.vertices.find(v => legalSetupSettlement(s, p, v.id))!;
      const a = must(s, { type: 'placeSettlement', vertex: v.id });
      expect(a.buildings[v.id]).toEqual({ owner: p, kind: 'city' });
      round2.push(p);
      const want = { ...zero } as Hand;
      for (const h of a.board.vertices[v.id].hexes) { const t = a.board.hexes[h].terrain; if (t !== 'desert' && t !== 'gold' && t !== 'sea' && t !== 'fog') want[t as Resource]++; }
      expect(a.players[p].hand).toEqual(want); // resources only: "1 matching resource card" (CN3087 p.5); no commodities
      expect(a.players[p].comm).toEqual(zeroComm);
      const e = a.board.vertices[v.id].edges.find(e => legalSetupRoad(a, e))!;
      s = must(a, { type: 'placeRoad', edge: e });
      expect(s.roads[e]).toBe(p);
    }
    expect(round2).toEqual([3, 2, 1, 0]);
    for (const p of [0, 1, 2, 3]) { expect(count(s, p, 'settlement')).toBe(1); expect(count(s, p, 'city')).toBe(1); }
    expect(s.roads.filter(r => r !== null).length).toBe(2 * n);
    expect(s.phase).toBe('roll');
    expect(s.current).toBe(0);
  });

  it('CK-002 turn structure: Roll Dice phase -> Production phase -> Action phase, then pass left', () => {
    const s0 = newGame(5, NAMES.slice(0, 3), { ck: true });
    // setup skipped: start player 0's turn in the Roll Dice phase
    const s = structuredClone(s0); s.phase = 'roll'; s.current = 0; s.turn = 1;
    expect(s.phase).toBe('roll'); // Roll Dice phase
    const hex = hexWith(s, 'lumber');
    bld(s, 0, hex.vertices[0], 'settlement');
    const r = rollSum(s, hex.number!, 'ship');
    // event die ("ship" advances the barbarian ship) and Production are resolved in the roll; phase main = Action phase
    expect(r.phase).toBe('main');
    expect(r.ck!.barbarian).toBe(1);
    expect(r.players[0].hand.lumber).toBe(1); // Production phase done
    expect(err(r, { type: 'roll' })).toBe('Cannot roll now'); // cannot roll twice
    const t = must(r, { type: 'endTurn' });
    expect(t.phase).toBe('roll'); expect(t.current).toBe(1); expect(t.turn).toBe(2);
  });

  it('CK-003 roll 2 production dice + event die; the event die resolves before the production dice', () => {
    let s = newGame(7, NAMES, { ck: true });
    s = structuredClone(s); s.buildings = s.buildings.map(() => null); s.phase = 'roll'; s.current = 0; s.turn = 1;
    const forest = hexWith(s, 'lumber');
    bld(s, 0, forest.vertices[0], 'city');
    // 7th ship icon: the barbarians attack BEFORE production; the city is pillaged to a settlement, so the same roll
    // produces 1 lumber for the settlement instead of 1 lumber + 1 paper for the city.
    s.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r = rollSum(s, forest.number!, 'ship');
    expect(r.dice).toEqual([Math.max(1, forest.number! - 6), forest.number! - Math.max(1, forest.number! - 6)]);
    expect(r.ck!.redDie).toBe(r.dice![0]);
    expect(r.ck!.eventDie).toBe('ship');
    expect(r.ck!.attacks).toBe(1);
    expect(r.buildings[forest.vertices[0]]).toEqual({ owner: 0, kind: 'settlement' });
    expect(r.players[0].hand.lumber).toBe(1);
    expect(r.players[0].comm.paper).toBe(0);
    // each production die is 1-6 and the event die is one of the four faces
    for (let seed = 0; seed < 30; seed++) {
      const b = blank(seed);
      const out = must(b, { type: 'roll' });
      expect(out.dice![0]).toBeGreaterThanOrEqual(1); expect(out.dice![0]).toBeLessThanOrEqual(6);
      expect(out.dice![1]).toBeGreaterThanOrEqual(1); expect(out.dice![1]).toBeLessThanOrEqual(6);
      expect(EVENT_FACES).toContain(out.ck!.eventDie);
      expect(out.ck!.redDie).toBe(out.dice![0]);
    }
  });

  it('CKAUD-EVENT the event die has 3 ship sides and one side per improvement icon (ship 1/2, each icon 1/6), and real rolls follow it', () => {
    expect(EVENT_DIE.length).toBe(6);
    expect(EVENT_DIE.filter(f => f === 'ship').length).toBe(3);
    for (const f of ['science', 'trade', 'politics'] as EventFace[]) expect(EVENT_DIE.filter(x => x === f).length).toBe(1);
    const tally: Record<string, number> = { ship: 0, science: 0, trade: 0, politics: 0 };
    const N = 1200;
    for (let seed = 0; seed < N; seed++) tally[must(blank(seed), { type: 'roll' }).ck!.eventDie!]++;
    expect(tally.ship / N).toBeGreaterThan(0.44); expect(tally.ship / N).toBeLessThan(0.56);
    for (const f of ['science', 'trade', 'politics']) { expect(tally[f] / N).toBeGreaterThan(0.12); expect(tally[f] / N).toBeLessThan(0.22); }
  });

  it('CK-004 first player to reach 13 VP on their own turn wins', () => {
    const s = blank(9, 4, 'main');
    expect(s.vpTarget).toBe(13);
    // spaced-out land vertices (no two adjacent) so the distance rule cannot interfere
    const land: typeof s.board.vertices = [];
    for (const v of s.board.vertices) {
      if (!vertexLand(s.board, v.id)) continue;
      if (land.some(x => x.id === v.id || x.neighbors.includes(v.id))) continue;
      land.push(v);
    }
    // p0: 4 cities (8) + 4 settlements (4) + 1 Defender token = 13
    for (let i = 0; i < 4; i++) bld(s, 0, land[i].id, 'city');
    for (let i = 4; i < 8; i++) bld(s, 0, land[i].id, 'settlement');
    s.ck!.defenderTokens[0] = 1;
    expect(publicVP(s, 0)).toBe(13);
    s.current = 3; // p0 is not the current player: does not win on someone else's turn
    const t = must(s, { type: 'endTurn' }); // turn passes to p0
    expect(t.phase).toBe('over'); expect(t.winner).toBe(0);
    // reaching 13 by building during your own Action phase wins immediately
    const u0 = blank(9, 4, 'main');
    for (let i = 0; i < 4; i++) bld(u0, 0, land[i].id, 'city');
    for (let i = 4; i < 7; i++) bld(u0, 0, land[i].id, 'settlement');
    u0.ck!.defenderTokens[0] = 1;
    expect(publicVP(u0, 0)).toBe(12);
    u0.roads[u0.board.vertices[land[7].id].edges[0]] = 0; // connected to a road so the settlement is legal
    fund(u0, 0, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    const u = must(u0, { type: 'placeSettlement', vertex: land[7].id });
    expect(u.phase).toBe('over'); expect(u.winner).toBe(0);
    expect(publicVP(u, 0)).toBe(13);
  });

  it('CK-005 development cards, Largest Army and the base sea frame are not used; Knights replace them', () => {
    const s = newGame(13, NAMES, { ck: true });
    expect(s.devDeck).toEqual([]);
    expect(s.sf.largestArmyInPlay).toBe(false);
    expect(s.sf.pirateInPlay).toBe(false);
    for (const p of s.players) expect(Object.values(p.dev).every(n => n === 0) && Object.values(p.newDev).every(n => n === 0)).toBe(true);
    const m = blank(13, 4, 'main');
    fund(m, 0, { ore: 1, wool: 1, grain: 1 });
    expect(err(m, { type: 'buyDev' })).toBe('No development cards in Cities & Knights');
    expect(err(m, { type: 'playKnight' })).toBe('No development cards in Cities & Knights');
    // Largest Army never awarded even with 3+ knights played
    m.players[0].knightsPlayed = 5;
    const t = must(m, { type: 'endTurn' });
    expect(t.largestArmy.holder).toBeNull();
    expect(publicVP(t, 0)).toBe(0);
  });

  it('CK-006 commodities: paper (forest), cloth (pasture), coin (mountain), 12 of each in the supply', () => {
    const s = newGame(17, NAMES, { ck: true });
    expect(s.ck!.supply).toEqual({ paper: CK_START_COMMODITIES, cloth: CK_START_COMMODITIES, coin: CK_START_COMMODITIES });
    expect(s.ck!.supply).toEqual({ paper: 12, cloth: 12, coin: 12 });
    for (const p of s.players) expect(p.comm).toEqual({ paper: 0, cloth: 0, coin: 0 });
    // production moves cards between the supply and the players' hands: 12 of each conserved
    const b = blank(17);
    const forest = hexWith(b, 'lumber');
    bld(b, 0, forest.vertices[0], 'city');
    const r = rollSum(b, forest.number!, 'science');
    expect(r.players[0].comm.paper).toBe(1); expect(r.ck!.supply.paper).toBe(11);
    expect(r.players[0].hand.lumber).toBe(1); expect(r.bank.lumber).toBe(18);
  });

  it('CK-007 city production: forest -> 1 wood + 1 paper; pasture -> 1 wool + 1 cloth; mountain -> 1 ore + 1 coin; field -> 2 grain; hill -> 2 brick', () => {
    const cases: [string, Partial<Hand>, Partial<CommHand>][] = [
      ['lumber', { lumber: 1 }, { paper: 1 }],
      ['wool', { wool: 1 }, { cloth: 1 }],
      ['ore', { ore: 1 }, { coin: 1 }],
      ['grain', { grain: 2 }, {}],
      ['brick', { brick: 2 }, {}],
    ];
    for (const [terrain, res, comm] of cases) {
      const s = blank(21);
      const h = hexWith(s, terrain);
      bld(s, 0, h.vertices[0], 'city');
      const r = rollSum(s, h.number!, 'science');
      const want = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0, ...res } as Hand;
      expect({ ...r.players[0].hand }).toEqual(want);
      expect({ ...r.players[0].comm }).toEqual({ paper: 0, cloth: 0, coin: 0, ...comm });
    }
    // bank shortage is per card type: two cities owed paper with only 1 paper left -> nobody gets paper, wood still paid
    const s = blank(23);
    const f = hexWith(s, 'lumber');
    bld(s, 0, f.vertices[0], 'city'); bld(s, 1, f.vertices[1], 'city');
    s.ck!.supply.paper = 1;
    const r = rollSum(s, f.number!, 'science');
    expect(r.players[0].comm.paper).toBe(0); expect(r.players[1].comm.paper).toBe(0);
    expect(r.ck!.supply.paper).toBe(1);
    expect(r.players[0].hand.lumber).toBe(1); expect(r.players[1].hand.lumber).toBe(1);
  });

  it('CK-008 settlements collect resources as normal (1 resource, never a commodity)', () => {
    for (const [terrain, res] of [['lumber', 'lumber'], ['wool', 'wool'], ['ore', 'ore'], ['grain', 'grain'], ['brick', 'brick']] as [string, Resource][]) {
      const s = blank(31);
      const h = hexWith(s, terrain);
      bld(s, 0, h.vertices[0], 'settlement');
      const r = rollSum(s, h.number!, 'science');
      const want = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 } as Hand; want[res] = 1;
      expect({ ...r.players[0].hand }).toEqual(want);
      expect({ ...r.players[0].comm }).toEqual({ paper: 0, cloth: 0, coin: 0 });
    }
  });

  it('CK-009 a 7 discards half of resources + commodities (more than 7 cards; each city wall adds 2 to the limit)', () => {
    const s = blank(41);
    setHand(s, 0, { brick: 4 }, { paper: 4 }); // 8 cards -> discard 4
    const r = rollAs(s, 3, 4, 'science');
    expect(r.phase).toBe('discard');
    expect(r.discards[0]).toBe(4);
    expect(err(r, { type: 'discard', player: 0, cards: { brick: 3 } })).toBe('Must discard exactly 4');
    const d = must(r, { type: 'discard', player: 0, cards: { brick: 2, paper: 2 } });
    expect(d.players[0].hand.brick).toBe(2); expect(d.players[0].comm.paper).toBe(2);
    expect(d.bank.brick - r.bank.brick).toBe(2); // discarded cards go back to the supply
    expect(d.ck!.supply.paper - r.ck!.supply.paper).toBe(2);
    expect(d.phase).toBe('main'); // robber is inactive before the first barbarian attack
    // hand limit = 7 + 2 per city wall
    const w = blank(43);
    w.ck!.walls[0] = 1;
    expect(ckHandLimit(w, 0)).toBe(9);
    setHand(w, 0, { brick: 5 }, { cloth: 4 }); // 9 cards -> safe with 1 wall
    const r1 = rollAs(w, 3, 4, 'science');
    expect(r1.phase).toBe('main'); expect(r1.discards).toEqual({});
    const w2 = blank(43);
    w2.ck!.walls[0] = 1;
    setHand(w2, 0, { brick: 6 }, { cloth: 4 }); // 10 cards -> discard 5
    const r2 = rollAs(w2, 3, 4, 'science');
    expect(r2.phase).toBe('discard'); expect(r2.discards[0]).toBe(5);
  });

  it('CK-010 trading: player trades may mix resources and commodities; supply trades swap commodities at 4:1 or 3:1 at a generic harbor (not at a 2:1 resource harbor)', () => {
    const s = blank(51, 4, 'main');
    setHand(s, 0, { brick: 1 }, { paper: 1 });
    setHand(s, 1, { wool: 1 }, { cloth: 2 });
    // player trade: resource for commodity and commodity for resource
    let t = must(s, { type: 'playerTrade', with: 1, give: { brick: 1 }, get: { cloth: 1 } });
    expect(t.players[0].hand.brick).toBe(0); expect(t.players[0].comm.cloth).toBe(1);
    expect(t.players[1].hand.brick).toBe(1); expect(t.players[1].comm.cloth).toBe(1);
    t = must(t, { type: 'playerTrade', with: 1, give: { paper: 1 }, get: { wool: 1 } });
    expect(t.players[0].comm.paper).toBe(0); expect(t.players[0].hand.wool).toBe(1);
    // supply 4:1 commodity -> resource
    setHand(s, 0, { ore: 0 }, { paper: 4 });
    const supBefore = { ...s.ck!.supply };
    t = must(s, { type: 'bankTrade', give: 'paper', get: 'ore' });
    expect(t.players[0].comm.paper).toBe(0); expect(t.players[0].hand.ore).toBe(1);
    expect(t.ck!.supply.paper - supBefore.paper).toBe(4); expect(t.bank.ore - s.bank.ore).toBe(-1);
    // supply 4:1 resource -> commodity
    setHand(s, 0, { brick: 4 }, {});
    const brickBefore = s.bank.brick;
    t = must(s, { type: 'bankTrade', give: 'brick', get: 'cloth' });
    expect(t.players[0].hand.brick).toBe(0); expect(t.players[0].comm.cloth).toBe(1);
    expect(t.ck!.supply.cloth - s.ck!.supply.cloth).toBe(-1); expect(t.bank.brick - brickBefore).toBe(4);
    // generic 3:1 harbor: commodities trade 3:1 for a resource or another commodity
    const anyH = s.board.harbors.find(h => h.type === 'any')!;
    const anyV = [s.board.edges[anyH.edge].a, s.board.edges[anyH.edge].b].find(v => vertexLand(s.board, v))!;
    bld(s, 0, anyV, 'settlement');
    setHand(s, 0, {}, { paper: 3 });
    t = must(s, { type: 'bankTrade', give: 'paper', get: 'grain' });
    expect(t.players[0].hand.grain).toBe(1); expect(t.players[0].comm.paper).toBe(0);
    // resource at the generic harbor is 3:1 too
    setHand(s, 0, { wool: 3 }, {});
    t = must(s, { type: 'bankTrade', give: 'wool', get: 'ore' });
    expect(t.players[0].hand.ore).toBe(1);
    // 2:1 lumber harbor: works for lumber, NOT for the paper commodity
    const s2 = blank(51, 4, 'main');
    const lumH = s2.board.harbors.find(h => h.type === 'lumber')!;
    const anyVerts = new Set(s2.board.harbors.filter(h => h.type === 'any').flatMap(h => [s2.board.edges[h.edge].a, s2.board.edges[h.edge].b]));
    const lumV = [s2.board.edges[lumH.edge].a, s2.board.edges[lumH.edge].b].find(v => vertexLand(s2.board, v) && !anyVerts.has(v))!;
    bld(s2, 0, lumV, 'settlement');
    setHand(s2, 0, { lumber: 2 }, { paper: 2 });
    expect(err(s2, { type: 'bankTrade', give: 'paper', get: 'ore' })).toBe('Need 4 paper');
    const ok = must(s2, { type: 'bankTrade', give: 'lumber', get: 'ore' });
    expect(ok.players[0].hand.ore).toBe(1); expect(ok.players[0].hand.lumber).toBe(0);
  });

  it('CK-012 the ship face on the event die moves the barbarian ship one space; reaching the last space triggers the attack', () => {
    const s = blank(61);
    const r1 = rollSum(s, 5, 'ship');
    expect(r1.ck!.barbarian).toBe(1);
    const r2 = rollSum(r1, 5, 'trade');
    expect(r2.ck!.barbarian).toBe(1); // icon faces do not advance the ship
    const r3 = rollSum(r1, 5, 'ship');
    expect(r3.ck!.barbarian).toBe(2);
    const near = blank(61);
    near.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r4 = rollSum(near, 5, 'ship');
    expect(r4.ck!.attacks).toBe(1);
    expect(r4.ck!.barbarian).toBe(0); // ship returns to the starting space after the attack
  });

  it('CK-013 the robber is inactive until the first barbarian attack: a 7 only discards; the first attack puts the robber on the desert', () => {
    const s = blank(71);
    expect(s.robber).toBe(-1);
    expect(s.ck!.robberActive).toBe(false);
    setHand(s, 0, { brick: 8 }, {});
    const seven = rollAs(s, 3, 4, 'science');
    expect(seven.phase).toBe('discard'); expect(seven.discards[0]).toBe(4);
    const after = must(seven, { type: 'discard', player: 0, cards: { brick: 4 } });
    expect(after.phase).toBe('main'); // no robber phase, no steal
    expect(after.robber).toBe(-1);
    expect(err(after, { type: 'moveRobber', hex: 0 })).toBe('Cannot move robber now');
    // first attack: robber moves from beside the track to the desert and becomes active
    const a = blank(73);
    const desert = a.board.hexes.find(h => h.terrain === 'desert')!;
    const cityHex = hexWith(a, 'lumber');
    bld(a, 0, cityHex.vertices[0], 'city');
    a.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const attacked = rollSum(a, 4, 'ship'); // barbarians win (1 city > 0 knights) -> pirate the city; robber activated
    expect(attacked.ck!.robberActive).toBe(true);
    expect(attacked.robber).toBe(desert.id);
    // now a 7 opens the robber phase and the robber steals a commodity when the victim only has commodities
    const r = blank(77);
    r.ck!.robberActive = true; r.robber = desert.id;
    const h = hexWith(r, 'grain');
    bld(r, 1, h.vertices[0], 'settlement');
    setHand(r, 1, {}, { cloth: 1 });
    setHand(r, 0, { brick: 8 }, {});
    const seven2 = rollAs(r, 3, 4, 'science');
    expect(seven2.phase).toBe('discard');
    const d2 = must(seven2, { type: 'discard', player: 0, cards: { brick: 4 } });
    expect(d2.phase).toBe('robber');
    expect(err(d2, { type: 'moveRobber', hex: desert.id, victim: 1 })).toBe('Must move robber to a different land hex');
    expect(err(d2, { type: 'moveRobber', hex: h.id, victim: 0 })).toBe('Choose a valid victim');
    const mv = must(d2, { type: 'moveRobber', hex: h.id, victim: 1 });
    expect(mv.robber).toBe(h.id);
    expect(mv.players[0].comm.cloth).toBe(1); expect(mv.players[1].comm.cloth).toBe(0);
    expect(mv.phase).toBe('main');
  });

  it('CK-014 barbarians\' strength = number of cities on the board (including cities with a metropolis)', () => {
    const s = blank(81, 4, 'main');
    const land = s.board.vertices.filter(v => vertexLand(s.board, v.id));
    bld(s, 0, land[0].id, 'city');
    bld(s, 1, land[1].id, 'city'); bld(s, 1, land[2].id, 'settlement');
    bld(s, 2, land[3].id, 'city', { metropolis: 'science' });
    bld(s, 3, land[4].id, 'settlement');
    expect(ckBarbarianStrength(s)).toBe(3);
    // a city without a settlement piece (flipped, treated as a settlement) is not a city
    s.buildings[land[0].id] = { owner: 0, kind: 'settlement', flipped: true };
    expect(ckBarbarianStrength(s)).toBe(2);
    // attack strength is compared against the defenders: 3 cities > 1 defender -> barbarians win
    const a = blank(83); const f = hexWith(a, 'lumber');
    bld(a, 0, f.vertices[0], 'city');
    knight(a, 0, 1, true);
    a.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const win = rollSum(a, 5, 'ship'); // defender 1 >= barbarians 1 -> defenders win
    expect(win.ck!.defenderTokens[0]).toBe(1);
    const b = blank(83);
    bld(b, 0, f.vertices[0], 'city'); bld(b, 1, f.vertices[1], 'city');
    knight(b, 0, 1, true);
    b.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const lost = rollSum(b, 5, 'ship'); // defenders 1 < barbarians 2 -> barbarians win
    expect(lost.ck!.defenderTokens[0]).toBe(0);
    expect(lost.buildings.filter(x => x?.kind === 'city').length).toBe(1);
  });

  it('CK-015 defenders\' strength = sum of the strength of all ACTIVE knights', () => {
    const s = blank(85, 4, 'main');
    knight(s, 0, 1, true); knight(s, 0, 3, true); knight(s, 0, 2, false); // 1 + 3 active, inactive excluded
    knight(s, 1, 2, true); knight(s, 2, 3, false);
    expect(ckDefenderStrength(s, 0)).toBe(4);
    expect(ckDefenderStrength(s, 1)).toBe(2);
    expect(ckDefenderStrength(s, 2)).toBe(0);
    expect(ckTotalDefenderStrength(s)).toBe(6);
    // inactive knights do not help defend
    const a = blank(87); const f = hexWith(a, 'wool');
    bld(a, 0, f.vertices[0], 'city'); bld(a, 1, f.vertices[1], 'city');
    knight(a, 0, 2, true); knight(a, 1, 2, false);
    a.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r = rollSum(a, 5, 'ship'); // barbarians 2 > defenders 2? no: 2 >= 2 -> defenders win
    expect(r.ck!.defenderTokens[0]).toBe(1);
  });

  it('CK-016 barbarians win when strength > defenders: lowest contributors lose a city, walls are removed, metropolises are immune, zero-knight players count lowest, and the next-lowest tier is pillaged when the lowest has nothing pillageable', () => {
    // Scenario A: zero-knight players are the lowest tier; the metropolis city is immune, the other zero-knight player loses a city
    const s = blank(91);
    const land = s.board.vertices.filter(v => vertexLand(s.board, v.id));
    bld(s, 0, land[0].id, 'city', { metropolis: 'trade' }); // 0 active knights, only city is a metropolis
    bld(s, 3, land[1].id, 'city');                          // 0 active knights, pillageable city
    bld(s, 1, land[2].id, 'city');                          // 1 active knight
    bld(s, 2, land[3].id, 'city');                          // 2 active knights
    s.ck!.walls[1] = 1;
    knight(s, 1, 1, true); knight(s, 2, 2, true);
    s.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    // cities = 4 (incl. metropolis); defenders = 3 -> barbarians win
    const a = rollSum(s, 5, 'ship');
    expect(a.buildings[land[0].id]).toEqual({ owner: 0, kind: 'city', metropolis: 'trade' }); // immune
    expect(a.buildings[land[1].id]).toEqual({ owner: 3, kind: 'settlement' }); // pillaged
    expect(a.buildings[land[2].id]).toEqual({ owner: 1, kind: 'city' }); // tier 1 untouched
    expect(a.buildings[land[3].id]).toEqual({ owner: 2, kind: 'city' });
    expect(a.ck!.walls[1]).toBe(1); // p1's wall was not involved
    // Scenario B: lowest tier has only a metropolis city -> skip to the next-lowest tier; pillaged cities lose their walls
    const b = blank(93);
    bld(b, 0, land[0].id, 'city', { metropolis: 'politics' });
    bld(b, 1, land[1].id, 'city'); bld(b, 2, land[2].id, 'city'); // both tier 1 contributors
    b.ck!.walls[1] = 2;
    knight(b, 1, 1, true); knight(b, 2, 1, true);
    b.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    // cities = 3, defenders = 2 -> barbarians win; tier 0 = {p0} unable, tier 1 = {p1, p2} each pillaged
    const r = rollSum(b, 5, 'ship');
    expect(r.buildings[land[0].id]?.kind).toBe('city');
    expect(r.buildings[land[1].id]).toEqual({ owner: 1, kind: 'settlement' });
    expect(r.buildings[land[2].id]).toEqual({ owner: 2, kind: 'settlement' });
    expect(r.ck!.walls[1]).toBe(1); // one city wall removed with the pillaged city
    expect(r.ck!.walls[2]).toBe(0);
    // Scenario C: defenders >= barbarians -> nobody is pillaged and the unique top contributor gets the VP token
    const c = blank(95);
    bld(c, 0, land[0].id, 'city'); bld(c, 1, land[1].id, 'city');
    knight(c, 0, 2, true);
    c.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const w = rollSum(c, 5, 'ship'); // barbarians 2, defenders 2 -> defenders win
    expect(w.buildings[land[0].id]?.kind).toBe('city');
    expect(w.buildings[land[1].id]?.kind).toBe('city');
    expect(w.ck!.defenderTokens[0]).toBe(1); expect(w.ck!.defenderTokens[1]).toBe(0);
  });

  it('CK-018 after an attack the barbarian ship returns to the start and all knights become inactive', () => {
    const s = blank(101);
    const land = s.board.vertices.filter(v => vertexLand(s.board, v.id));
    bld(s, 0, land[0].id, 'city'); bld(s, 1, land[1].id, 'city');
    knight(s, 0, 2, true); knight(s, 1, 1, true); knight(s, 2, 3, true);
    s.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r = rollSum(s, 5, 'ship'); // defenders 6 >= 2 -> victory, knights still laid down
    expect(r.ck!.attacks).toBe(1);
    expect(r.ck!.barbarian).toBe(0);
    expect(r.ck!.knights.every(k => !k.active)).toBe(true);
  });

  it('CK-019 a pillaged city with no settlement piece left in the supply is turned on its side: treated as a settlement and must be upgraded first', () => {
    const s = blank(111, 4, 'main');
    const land = s.board.vertices.filter(v => vertexLand(s.board, v.id));
    const cityV = land[0].id;
    bld(s, 0, cityV, 'city');
    for (let i = 1; i <= 5; i++) bld(s, 0, land[i].id, 'settlement'); // all 5 settlement pieces are on the board
    s.current = 0; s.phase = 'roll'; s.turn = 1;
    s.ck!.walls[0] = 1;
    s.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r = rollSum(s, 5, 'ship'); // 1 city > 0 knights -> pillaged; no settlement in supply -> flipped
    expect(r.buildings[cityV]).toEqual({ owner: 0, kind: 'settlement', flipped: true });
    expect(r.ck!.walls[0]).toBe(0);
    expect(count(r, 0, 'settlement')).toBe(6); // 5 settlements + the flipped city, each worth 1 VP
    expect(publicVP(r, 0)).toBe(6);
    // must upgrade the flipped city before upgrading any other settlement
    fund(r, 0, { ore: 3, grain: 2 });
    expect(err(r, { type: 'buildCity', vertex: land[1].id })).toBe('Upgrade the flipped city first');
    const up = must(r, { type: 'buildCity', vertex: cityV });
    expect(up.buildings[cityV]).toEqual({ owner: 0, kind: 'city' });
    expect(up.buildings[cityV]!.flipped).toBeUndefined();
  });

  it('CK-049 Defender of Pioneers VP tokens are worth 1 VP each; a tie for top defender awards no token', () => {
    const s = blank(121);
    const land = s.board.vertices.filter(v => vertexLand(s.board, v.id));
    bld(s, 0, land[0].id, 'city'); bld(s, 1, land[1].id, 'city');
    knight(s, 0, 2, true);
    s.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const before = publicVP(s, 0);
    const r = rollSum(s, 5, 'ship'); // defenders 2 >= barbarians 2; unique top = player 0
    expect(r.ck!.defenderTokens[0]).toBe(1);
    expect(publicVP(r, 0)).toBe(before + 1);
    // tied top contributors: no VP token; each tied player is owed a progress card of choice (current player first), decided in phase 'respond'
    const t = blank(123);
    bld(t, 0, land[0].id, 'city'); bld(t, 1, land[1].id, 'city');
    knight(t, 0, 2, true); knight(t, 1, 2, true);
    t.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const tie = rollSum(t, 5, 'ship');
    expect(tie.ck!.defenderTokens).toEqual([0, 0, 0, 0]);
    expect(tie.ck!.queue.map(q => q.kind + q.player)).toEqual(['draw0', 'draw1']);
    expect(tie.phase).toBe('respond');
  });

  it('helper sanity: playerCardTotal counts resources + commodities and conservation holds through a roll', () => {
    const s = blank(131);
    const forest = hexWith(s, 'lumber');
    bld(s, 0, forest.vertices[0], 'city');
    setHand(s, 0, { brick: 2 }, { coin: 3 });
    const sumCard = (st: S, c: string) => (c === 'paper' || c === 'cloth' || c === 'coin')
      ? st.ck!.supply[c as Commodity] + st.players.reduce((n, p) => n + p.comm[c as Commodity], 0)
      : st.bank[c as Resource] + st.players.reduce((n, p) => n + p.hand[c as Resource], 0);
    const cards = ['brick', 'lumber', 'wool', 'grain', 'ore', 'paper', 'cloth', 'coin'];
    const before = cards.map(c => sumCard(s, c));
    const r = rollSum(s, forest.number!, 'science');
    expect(playerCardTotal(r, 0)).toBe(2 + 3 + 2); // +1 lumber +1 paper
    expect(cards.map(c => sumCard(r, c))).toEqual(before); // cards only move between bank/supply and hands
    expect(sumCard(r, 'paper')).toBe(before[5]);
  });
});

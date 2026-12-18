/**
 * C&K barbarian attack: the pillaged player CHOOSES which city to lose (CN3087 p.11). The wall on it is lost with it,
 * a city with a metropolis can never be chosen, a single eligible city is lost automatically.
 */
import { describe, it, expect } from 'vitest';
import { apply, newGame, GameState, Action, EVENT_DIE, EventFace, randInt, vertexLand, actorFor, autoMove, viewFor, CK_BARBARIAN_TRACK } from '../src/engine';
import { nextBotStep, legalActions, pendingActors, botRng } from '../src/bots';

type S = GameState;
const err = (s: S, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
function must(s: S, a: Action): S { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; }

function rngFor(red: number, yellow: number, face: EventFace): number {
  const fi = EVENT_DIE.indexOf(face);
  for (let r = 0; r < 1_000_000; r++) { const t = { rng: r }; if (randInt(t, 6) === red - 1 && randInt(t, 6) === yellow - 1 && randInt(t, 6) === fi) return r; }
  throw new Error('no rng');
}
function blank(seed: number, n = 3): S {
  const s = newGame(seed, ['A', 'B', 'C', 'D'].slice(0, n), { ck: true });
  s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
  s.phase = 'roll'; s.current = 0; s.turn = 1; s.dice = null;
  s.setup = { index: 2 * n, step: 'settlement', lastVertex: null };
  return s;
}
const land = (s: S) => s.board.vertices.filter(v => vertexLand(s.board, v.id)).map(v => v.id);
/** Roll a ship so the barbarians land now (sum 5, no 7). */
const attack = (s: S): S => { const c = structuredClone(s); c.ck!.barbarian = CK_BARBARIAN_TRACK - 1; c.rng = rngFor(2, 3, 'ship'); return must(c, { type: 'roll' }); };
const city = (s: S, p: number, v: number, extra: object = {}) => { s.buildings[v] = { owner: p, kind: 'city', ...extra } as any; };

/** Player 0 has 3 cities (v0 walled, v1 plain, v2 metropolis); players 1, 2 have a knight each so 0 is the lowest. */
function threeCities(seed = 301) {
  const s = blank(seed); const L = land(s);
  city(s, 0, L[0], { wall: true }); city(s, 0, L[1]); city(s, 0, L[2], { metropolis: 'trade' });
  city(s, 1, L[10]); city(s, 2, L[14]);
  s.ck!.walls[0] = 1;
  s.ck!.knights.push({ owner: 1, vertex: 0, level: 1, active: true }, { owner: 2, vertex: 1, level: 1, active: true });
  return { s, L };
}

describe('C&K pillage: the player chooses the city', () => {
  it('queues a choice with 2+ eligible cities, blocks the game, rejects metropolis/foreign/non-city targets, then flips the chosen walled city and drops its wall', () => {
    const { s, L } = threeCities();
    const a = attack(s);
    expect(a.phase).toBe('respond');
    expect(a.ck!.queue[0]).toEqual({ kind: 'pillage', player: 0 });
    expect(a.ck!.barbarian).toBe(0); expect(a.ck!.attacks).toBe(1); // end-of-attack bookkeeping already happened
    expect(a.ck!.knights.every(k => !k.active)).toBe(true);
    expect(a.buildings[L[0]]?.kind).toBe('city'); // nothing lost yet
    expect(actorFor(a, { type: 'ckRespond', vertex: L[0] })).toBe(0);
    // the game is blocked
    expect(err(a, { type: 'endTurn' })).toBeTruthy();
    expect(err(a, { type: 'placeRoad', edge: 0 })).toBeTruthy();
    expect(err(a, { type: 'roll' })).toBeTruthy();
    // invalid targets
    expect(err(a, { type: 'ckRespond', vertex: L[2] })).toMatch(/without a metropolis/); // metropolis
    expect(err(a, { type: 'ckRespond', vertex: L[10] })).toBeTruthy();                    // someone else's city
    expect(err(a, { type: 'ckRespond', vertex: L[5] })).toBeTruthy();                     // empty vertex
    expect(err(a, { type: 'ckRespond' })).toBeTruthy();
    // choose the walled city
    const r = must(a, { type: 'ckRespond', vertex: L[0] });
    expect(r.buildings[L[0]]).toEqual({ owner: 0, kind: 'settlement' });
    expect(r.buildings[L[1]]?.kind).toBe('city');
    expect(r.buildings[L[2]]).toMatchObject({ kind: 'city', metropolis: 'trade' });
    expect(r.ck!.walls[0]).toBe(0);
    expect(r.ck!.queue).toHaveLength(0);
    expect(r.phase).toBe('main');
    expect(r.log.some(l => /A loses a city to the barbarians: the city at .* \(its wall is lost too\)/.test(l))).toBe(true);
    // choosing the plain city keeps the other city's wall
    const r2 = must(a, { type: 'ckRespond', vertex: L[1] });
    expect(r2.buildings[L[1]]).toEqual({ owner: 0, kind: 'settlement' });
    expect(r2.buildings[L[0]]).toMatchObject({ kind: 'city', wall: true });
    expect(r2.ck!.walls[0]).toBe(1);
    expect(r2.log.some(l => /loses a city to the barbarians/.test(l) && !/wall/.test(l))).toBe(true);
  });

  it('flips the city on its side when all 5 settlement pieces are on the board', () => {
    const { s, L } = threeCities(302);
    s.buildings[L[2]] = { owner: 0, kind: 'city' }; // (a metropolis would push the VP total to 13 and end the game)
    for (const i of [4, 5, 6, 7, 8]) s.buildings[L[i]] = { owner: 0, kind: 'settlement' };
    const r = must(attack(s), { type: 'ckRespond', vertex: L[1] });
    expect(r.buildings[L[1]]).toEqual({ owner: 0, kind: 'settlement', flipped: true });
  });

  it('a single eligible city (other is a metropolis) is lost automatically', () => {
    const { s, L } = threeCities(303);
    city(s, 0, L[0]); // plain
    s.buildings[L[1]] = { owner: 0, kind: 'city', metropolis: 'politics' }; s.ck!.walls[0] = 0;
    const a = attack(s);
    expect(a.ck!.queue).toHaveLength(0); expect(a.phase).toBe('main');
    expect(a.buildings[L[0]]).toEqual({ owner: 0, kind: 'settlement' });
    expect(a.buildings[L[1]]).toMatchObject({ kind: 'city', metropolis: 'politics' });
  });

  it('a player with only metropolis cities is not pillaged (no queue entry)', () => {
    const { s, L } = threeCities(304);
    s.buildings[L[0]] = { owner: 0, kind: 'city', metropolis: 'trade' }; s.buildings[L[1]] = { owner: 0, kind: 'city', metropolis: 'science' }; s.ck!.walls[0] = 0;
    const a = attack(s); // tier 0 cannot be pillaged -> next tier (players 1, 2, one city each) loses it
    expect(a.ck!.queue).toHaveLength(0);
    expect(a.buildings[L[0]]?.kind).toBe('city'); expect(a.buildings[L[1]]?.kind).toBe('city');
    expect(a.buildings[L[10]]?.kind).toBe('settlement'); expect(a.buildings[L[14]]?.kind).toBe('settlement');
  });

  it('two tied players each choose, in turn order from the current player', () => {
    const s = blank(305, 3); const L = land(s);
    city(s, 1, L[0], { wall: true }); city(s, 1, L[1]); city(s, 2, L[4]); city(s, 2, L[5], { wall: true });
    city(s, 0, L[10]); s.ck!.walls[1] = 1; s.ck!.walls[2] = 1;
    s.ck!.knights.push({ owner: 0, vertex: 0, level: 1, active: true });
    s.current = 2; // order: 2, 0, 1
    let a = attack(s);
    expect(a.ck!.queue.map(q => q.player)).toEqual([2, 1]);
    expect(err(a, { type: 'ckRespond', vertex: L[0] })).toBeTruthy(); // wrong owner's city
    a = must(a, { type: 'ckRespond', vertex: L[5] });
    expect(a.phase).toBe('respond'); expect(a.ck!.queue).toEqual([{ kind: 'pillage', player: 1 }]);
    expect(a.ck!.walls[2]).toBe(0);
    a = must(a, { type: 'ckRespond', vertex: L[1] });
    expect(a.phase).toBe('main'); expect(a.ck!.walls[1]).toBe(1);
    expect(a.buildings[L[1]]?.kind).toBe('settlement'); expect(a.buildings[L[0]]).toMatchObject({ kind: 'city', wall: true });
  });

  it('after a 7 the attack choice still resolves before the game goes on (queue waits for the robber)', () => {
    const { s, L } = threeCities(306);
    const c = structuredClone(s); c.ck!.barbarian = CK_BARBARIAN_TRACK - 1; c.rng = rngFor(3, 4, 'ship');
    let a = must(c, { type: 'roll' });
    expect(a.ck!.queue[0]).toEqual({ kind: 'pillage', player: 0 });
    expect(a.phase).toBe('robber'); // robber first, then the pending choice
    const hex = a.board.hexes.find(h => h.terrain !== 'sea' && h.id !== a.robber)!.id;
    a = must(a, { type: 'moveRobber', hex });
    expect(a.phase).toBe('respond');
    a = must(a, { type: 'ckRespond', vertex: L[1] });
    expect(a.phase).toBe('main');
  });

  it('timeout auto-move picks the city without a wall; bots get legal choices (never the metropolis) and resolve', () => {
    const { s, L } = threeCities(307);
    const a = attack(s);
    const auto = autoMove(a)!;
    expect(auto).toEqual({ type: 'ckRespond', vertex: L[1] }); // wall-less city first
    expect(pendingActors(a)).toEqual([0]);
    const legal = legalActions(a, 0).filter(x => x.type === 'ckRespond').map(x => (x as any).vertex).sort((x, y) => x - y);
    expect(legal).toEqual([L[0], L[1]].sort((x, y) => x - y));
    for (const lvl of ['random', 'greedy', 'smart'] as const) {
      const st = nextBotStep(a, { 0: lvl }, botRng(5));
      expect(st?.player).toBe(0);
      const r = apply(a, st!.action);
      expect(r.ok).toBe(true);
      if (r.ok) { expect(r.state.ck!.queue).toHaveLength(0); expect(r.state.buildings[L[2]]).toMatchObject({ metropolis: 'trade' }); }
    }
    // the smart bot keeps the walled city when the cities are otherwise equal
    const st = nextBotStep(a, { 0: 'smart' }, botRng(1))!;
    expect((st.action as any).vertex).toBe(L[1]);
  });

  it('client view: the pending choice is public (kind + player), nothing else leaks', () => {
    const { s } = threeCities(308);
    const a = attack(s);
    for (const viewer of [0, 1, null]) {
      const v = viewFor(a, viewer);
      expect(v.ck!.queue[0]).toEqual({ kind: 'pillage', player: 0 });
      expect(v.phase).toBe('respond');
      expect(v.ck!.peek).toBeNull();
    }
  });

  it('2-player C&K: a pillaged player chooses too', () => {
    const s = newGame(309, ['A', 'B'], { ck: true });
    s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
    s.phase = 'roll'; s.current = 0; s.turn = 1; s.setup = { index: 4, step: 'settlement', lastVertex: null };
    const L = land(s);
    city(s, 0, L[0]); city(s, 0, L[1], { wall: true }); city(s, 1, L[10]); s.ck!.walls[0] = 1;
    s.ck!.knights.push({ owner: 1, vertex: 0, level: 1, active: true });
    const a = attack(s); // 3 cities vs 1 defender; p0 has 0
    expect(a.ck!.queue).toEqual([{ kind: 'pillage', player: 0 }]);
    const r = must(a, { type: 'ckRespond', vertex: L[1] });
    expect(r.ck!.walls[0]).toBe(0); expect(r.buildings[L[1]]?.kind).toBe('settlement');
  });
});

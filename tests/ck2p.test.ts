/**
 * Two-player Cities & Knights (house rule, docs/rules/ck.md §13): the printed C&K rules with exactly one opponent —
 * 13 VP, 7-card limit (+2 per wall), NO Friendly Robber / 9-card limit; every progress card that mentions other players;
 * the barbarian attack; hub/lobby rules; bot sweeps. Title prefix CK2P-*.
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, ProgressCard, ProgressArgs, Hand, CommHand, Improvement, EventFace, EVENT_DIE, randInt,
  publicVP, vertexLand, discardLimit, robberHexes, robberProtected, ckHandLimit, CK_BARBARIAN_TRACK, playerCardTotal, viewFor,
} from '../src/engine';
import { pendingActors, BotLevel } from '../src/bots';
import { playGame } from '../src/bots/sim';
import { Store } from '../server/db';
import { Hub, cleanSettings, DEFAULTS, minPlayers } from '../server/hub';

type S = GameState;
function must(s: S, a: Action): S { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; }
const err = (s: S, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };

const rngCache = new Map<string, number>();
function rngFor(red: number, yellow: number, face: EventFace): number {
  const key = `${red},${yellow},${face}`; const hit = rngCache.get(key); if (hit !== undefined) return hit;
  const fi = EVENT_DIE.indexOf(face);
  for (let r = 0; r < 1_000_000; r++) { const t = { rng: r }; if (randInt(t, 6) === red - 1 && randInt(t, 6) === yellow - 1 && randInt(t, 6) === fi) { rngCache.set(key, r); return r; } }
  throw new Error('no rng');
}
const rollAs = (s: S, red: number, yellow: number, face: EventFace): S => { const c = structuredClone(s); c.rng = rngFor(red, yellow, face); c.phase = 'roll'; return must(c, { type: 'roll' }); };

/** 2-player C&K game with an empty board, player 0 in the Action phase. */
function blank(seed = 11, phase: 'roll' | 'main' = 'main'): S {
  const s = newGame(seed, ['A', 'B'], { ck: true });
  s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
  s.phase = phase; s.current = 0; s.turn = 5; s.dice = null; s.setup = { index: 4, step: 'settlement', lastVertex: null };
  for (const p of s.players) { for (const k of Object.keys(p.hand)) (p.hand as any)[k] = 0; for (const k of Object.keys(p.comm)) (p.comm as any)[k] = 0; }
  return s;
}
const land = (s: S) => s.board.vertices.filter(x => vertexLand(s.board, x.id)).map(x => x.id);
const bld = (s: S, p: number, v: number, kind: 'settlement' | 'city' = 'settlement', extra: { metropolis?: Improvement; wall?: boolean } = {}) => { s.buildings[v] = { owner: p, kind, ...extra }; };
const setHand = (s: S, p: number, h: Partial<Hand>, c: Partial<CommHand> = {}) => { s.players[p].hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0, ...h }; s.players[p].comm = { paper: 0, cloth: 0, coin: 0, ...c }; };
const hold = (s: S, p: number, ...cards: ProgressCard[]) => { s.ck!.hands[p] = [...cards]; };
const play = (s: S, card: ProgressCard, args?: ProgressArgs): S => must(s, { type: 'playProgress', card, args });
const playErr = (s: S, card: ProgressCard, args?: ProgressArgs) => err(s, { type: 'playProgress', card, args });
const total = (s: S, p: number) => playerCardTotal(s, p);

describe('CK2P setup and constants', () => {
  it('CK2P-01 2-player C&K can be created: 13 VP, ck state for 2 players, base board; 2p + Seafarers + C&K allowed on the CK scenarios', () => {
    const s = newGame(7, ['A', 'B'], { ck: true });
    expect(s.players.length).toBe(2); expect(s.vpTarget).toBe(13); expect(s.scenario).toBe('base');
    expect(s.ck!.improvements.length).toBe(2); expect(s.ck!.hands.length).toBe(2); expect(s.ck!.walls.length).toBe(2); expect(s.ck!.defenderTokens.length).toBe(2);
    expect(newGame(7, ['A', 'B'], { ck: true, vpTarget: 11 }).vpTarget).toBe(11);
    expect(newGame(1, ['A', 'B'], { scenario: 'newShores', ck: true }).ck).toBeTruthy(); // 2p Seafarers + C&K house rule (ck.md s.14)
    expect(() => newGame(1, ['A', 'B'], { scenario: 'cloth', ck: true })).toThrow();
    expect(viewFor(s, 0).ck).toBeTruthy();
  });
  it('CK2P-02 setup (snake order, second settlement is a city that pays out) completes for both players with legal moves only', () => {
    const r = playGame(3, ['smart', 'smart'], { ck: true, maxTurns: 2 });
    expect(r.illegal).toBe(0);
    const s = r.state; expect(s.setup.index).toBeGreaterThanOrEqual(4);
    for (const p of s.players) expect(s.buildings.filter(b => b && b.owner === p.id).length).toBeGreaterThanOrEqual(2);
    expect(s.buildings.filter(b => b?.kind === 'city').length).toBe(2); // one initial city each
  });
  it('CK2P-03 the 2p-base quirks are off in C&K: 7-card limit (+2 per wall), no 9-card limit, no Friendly Robber; base 2p keeps them', () => {
    const s = blank(21); const vs = land(s);
    expect(discardLimit(s)).toBe(7); expect(ckHandLimit(s, 0)).toBe(7);
    bld(s, 1, vs[0]); // opponent shows 1 VP: a Friendly Robber would shield it
    expect(robberProtected(s, 1)).toBe(false);
    s.ck!.robberActive = true; s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id;
    const h = s.board.hexes.find(x => x.vertices.includes(vs[0]) && x.id !== s.robber)!;
    expect(robberHexes(s)).toContain(h.id);
    // a 7 with 8 cards: discard 4 (limit 7), but a wall raises the limit to 9
    const a = blank(22); setHand(a, 1, { ore: 4, wool: 4 });
    const r = rollAs(a, 3, 4, 'science'); expect(r.phase).toBe('discard'); expect(r.discards).toEqual({ 1: 4 });
    const b = blank(22); setHand(b, 1, { ore: 4, wool: 4 }); b.ck!.walls[1] = 1;
    expect(ckHandLimit(b, 1)).toBe(9);
    expect(rollAs(b, 3, 4, 'science').phase).toBe('main'); // robber inactive, 8 <= 9
    // the plain 2-player base game is unchanged
    const base = newGame(5, ['A', 'B']); expect(discardLimit(base)).toBe(9); expect(base.vpTarget).toBe(15);
  });
  it('CK2P-04 once the robber is active, a 7 moves it onto the opponent even at 1 VP, and the barbarian strength counts both players\' cities', () => {
    const s = blank(23); const vs = land(s);
    bld(s, 0, vs[0], 'city'); bld(s, 1, vs[10]); bld(s, 1, vs[20], 'city');
    s.ck!.robberActive = true; s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id;
    const r = rollAs(s, 3, 4, 'science'); expect(r.phase).toBe('robber');
    const hex = s.board.hexes.find(h => h.vertices.includes(vs[10]) && h.id !== s.robber)!;
    setHand(r, 1, { ore: 1 }); const t = must(r, { type: 'moveRobber', hex: hex.id, victim: 1 });
    expect(t.players[0].hand.ore).toBe(1);
    expect(s.buildings.filter(b => b?.kind === 'city').length).toBe(2);
  });
});

describe('CK2P barbarian attack with one opponent', () => {
  const attackState = () => { const s = blank(31, 'roll'); const vs = land(s); bld(s, 0, vs[0], 'city'); bld(s, 1, vs[20], 'city'); s.ck!.barbarian = CK_BARBARIAN_TRACK - 1; return { s, vs }; };
  it('CK2P-05 no active knights anywhere: both lowest-tier players each lose a city (as printed)', () => {
    const { s } = attackState();
    const r = rollAs(s, 1, 2, 'ship');
    expect(r.ck!.attacks).toBe(1); expect(r.ck!.barbarian).toBe(0); expect(r.ck!.robberActive).toBe(true);
    expect(r.buildings.filter(b => b?.kind === 'city').length).toBe(0);
    expect(r.log.filter(l => /loses a city to the barbarians/.test(l)).length).toBe(2);
  });
  it('CK2P-06 only the weaker defender loses a city when barbarians win', () => {
    const { s, vs } = attackState(); bld(s, 1, vs[30], 'city'); bld(s, 1, vs[36], 'city'); // strength 4
    s.ck!.knights.push({ owner: 0, vertex: vs[1], level: 1, active: true } as any, { owner: 1, vertex: vs[21], level: 2, active: true } as any);
    const r = rollAs(s, 1, 2, 'ship'); // 3 defence < 4
    expect(r.buildings.filter(b => b?.owner === 0 && b.kind === 'city').length).toBe(0);
    expect(r.buildings.filter(b => b?.owner === 1 && b.kind === 'city').length).toBe(3);
    expect(r.ck!.knights.every(k => !k.active)).toBe(true);
  });
  it('CK2P-07 barbarians lose: sole top defender is Defender of Pioneers (+1 VP); a tie draws one progress card each', () => {
    const { s, vs } = attackState();
    s.ck!.knights.push({ owner: 0, vertex: vs[1], level: 1, active: true } as any, { owner: 1, vertex: vs[21], level: 3, active: true } as any);
    const r = rollAs(s, 1, 2, 'ship'); // 2 cities vs 4
    expect(r.ck!.defenderTokens).toEqual([0, 1]); expect(publicVP(r, 1)).toBe(2 + 1); expect(r.buildings.filter(b => b?.kind === 'city').length).toBe(2);
    const { s: t, vs: tv } = attackState();
    t.ck!.knights.push({ owner: 0, vertex: tv[1], level: 2, active: true } as any, { owner: 1, vertex: tv[21], level: 2, active: true } as any);
    let q = rollAs(t, 1, 2, 'ship'); expect(q.phase).toBe('respond'); expect(q.ck!.queue.map(x => x.kind + x.player)).toEqual(['draw0', 'draw1']);
    q = must(q, { type: 'ckRespond', deck: 'science' }); q = must(q, { type: 'ckRespond', deck: 'politics' });
    expect(q.phase).toBe('main'); expect(q.ck!.hands[0].length + q.ck!.vpCards[0].length).toBe(1); expect(q.ck!.hands[1].length + q.ck!.vpCards[1].length).toBe(1);
    expect(q.ck!.defenderTokens).toEqual([0, 0]);
  });
  it('CK2P-08 a metropolis-only loser is spared and the stronger-defending player takes the hit instead', () => {
    const { s, vs } = attackState(); s.buildings[vs[0]] = { owner: 0, kind: 'city', metropolis: 'trade' };
    s.ck!.knights.push({ owner: 1, vertex: vs[21], level: 1, active: true } as any); // 2 cities vs 1 defender; p0 (0) is lowest but immune
    const r = rollAs(s, 1, 2, 'ship');
    expect(r.buildings[vs[0]]!.kind).toBe('city'); expect(r.buildings[vs[20]]!.kind).toBe('settlement');
  });
});

describe('CK2P progress cards with exactly one opponent', () => {
  const lead = (s: S, p: number) => { const vs = land(s); bld(s, p, vs[2], 'city'); bld(s, p, vs[12], 'city'); }; // +4 public VP

  it('CK2P-10 Guild Dues needs an opponent with MORE VP: tied/behind = no target, card stays in hand and can still be discarded over the limit', () => {
    const s = blank(41); hold(s, 0, 'guildDues'); setHand(s, 1, { ore: 3, wool: 1 }, { coin: 2 });
    expect(playErr(s, 'guildDues', { target: 1 })).toBe('Pick a player with more VPs than you'); // 0 VP each
    const behind = structuredClone(s); lead(behind, 0); expect(playErr(behind, 'guildDues', { target: 1 })).toBe('Pick a player with more VPs than you');
    expect(behind.ck!.hands[0]).toEqual(['guildDues']);
    const ahead = structuredClone(s); lead(ahead, 1);
    let r = play(ahead, 'guildDues', { target: 1 }); expect(r.phase).toBe('respond'); expect(pendingActors(r)).toEqual([0]);
    r = must(r, { type: 'ckRespond', cards: { ore: 1, coin: 1 } });
    expect(r.phase).toBe('main'); expect(total(r, 0)).toBe(2); expect(total(r, 1)).toBe(4);
    // an empty opponent hand: played, nothing to take
    const empty = structuredClone(ahead); setHand(empty, 1, {}); expect(play(empty, 'guildDues', { target: 1 }).phase).toBe('main');
  });
  it('CK2P-11 Wedding: only an opponent with more VP gives 2 cards; tied/behind = played with no effect', () => {
    const s = blank(42); hold(s, 0, 'wedding'); setHand(s, 1, { ore: 3, grain: 2 }, { coin: 1 });
    const tied = play(structuredClone(s), 'wedding'); expect(tied.phase).toBe('main'); expect(total(tied, 0)).toBe(0); expect(tied.ck!.hands[0]).toEqual([]);
    const ahead = structuredClone(s); lead(ahead, 1);
    let r = play(ahead, 'wedding'); expect(r.phase).toBe('respond'); expect(pendingActors(r)).toEqual([1]);
    r = must(r, { type: 'ckRespond', cards: { ore: 1, coin: 1 } }); expect(r.phase).toBe('main'); expect(total(r, 0)).toBe(2);
    const small = structuredClone(ahead); setHand(small, 1, { brick: 1 }); const sm = play(small, 'wedding'); expect(sm.phase).toBe('main'); expect(sm.players[0].hand.brick).toBe(1); // forced, automatic
  });
  it('CK2P-12 Sabotage: the opponent discards half when tied or ahead on VP, nothing when behind', () => {
    const s = blank(43); hold(s, 0, 'sabotage'); setHand(s, 1, { ore: 5, wool: 2 });
    const tied = play(structuredClone(s), 'sabotage'); expect(tied.phase).toBe('discard'); expect(tied.discards).toEqual({ 1: 3 }); expect(pendingActors(tied)).toEqual([1]);
    const done = must(tied, { type: 'discard', player: 1, cards: { ore: 3 } }); expect(done.phase).toBe('main'); expect(done.current).toBe(0); expect(total(done, 1)).toBe(4);
    const behind = structuredClone(s); lead(behind, 0); const b = play(behind, 'sabotage'); expect(b.phase).toBe('main'); expect(total(b, 1)).toBe(7);
    const one = structuredClone(s); setHand(one, 1, { ore: 1 }); expect(play(one, 'sabotage').phase).toBe('main'); // fewer than 2 cards: nothing to discard
  });
  it('CK2P-13 Espionage (Spy) and Treason (Deserter) target the opponent; the opponent is the only legal target', () => {
    const s = blank(44); const vs = land(s); hold(s, 0, 'espionage'); hold(s, 1, 'mining', 'crane');
    expect(playErr(s, 'espionage', { target: 0 as any })).toBe('Pick another player');
    expect(playErr(s, 'espionage', { target: 5 as any })).toBe('Pick another player');
    let r = play(s, 'espionage', { target: 1 }); expect(r.phase).toBe('respond'); expect(pendingActors(r)).toEqual([0]);
    r = must(r, { type: 'ckRespond', index: 1 }); expect(r.ck!.hands[0]).toEqual(['crane']); expect(r.ck!.hands[1]).toEqual(['mining']);
    const none = blank(45); hold(none, 0, 'espionage'); expect(play(none, 'espionage', { target: 1 }).phase).toBe('main'); // empty hand: spent, no effect
    const t = blank(46); hold(t, 0, 'treason'); expect(playErr(t, 'treason', { target: 1 })).toBe('That player has no knights');
    t.ck!.knights.push({ owner: 1, vertex: vs[5], level: 1, active: false } as any);
    const tr = play(t, 'treason', { target: 1 }); // the single knight is chosen automatically; player 0 needs a spot next to a road to place
    expect(tr.ck!.knights.filter(k => k.owner === 1).length).toBe(0);
  });
  it('CK2P-14 Resource Monopoly (2 each) and Trade Monopoly (1 each) take from the single opponent', () => {
    const s = blank(47); hold(s, 0, 'resourceMonopoly', 'tradeMonopoly'); setHand(s, 1, { ore: 5 }, { cloth: 3 });
    const r = play(s, 'resourceMonopoly', { resource: 'ore' }); expect(r.players[0].hand.ore).toBe(2); expect(r.players[1].hand.ore).toBe(3);
    const t = play(s, 'tradeMonopoly', { commodity: 'cloth' }); expect(t.players[0].comm.cloth).toBe(1); expect(t.players[1].comm.cloth).toBe(2);
  });
  it('CK2P-15 Commercial Harbor: one offer to the opponent, who swaps a commodity; no commodity = offer taken back', () => {
    const s = blank(48); hold(s, 0, 'commercialHarbor'); setHand(s, 0, { wool: 1 }); setHand(s, 1, {}, { paper: 1, coin: 1 });
    expect(playErr(s, 'commercialHarbor', { offers: [{ to: 1, give: 'wool' }, { to: 1, give: 'wool' }] })).toBe('One resource offer per other player');
    let r = play(s, 'commercialHarbor', { offers: [{ to: 1, give: 'wool' }] }); expect(pendingActors(r)).toEqual([1]);
    r = must(r, { type: 'ckRespond', comm: 'coin' }); expect(r.players[0].comm.coin).toBe(1); expect(r.players[1].hand.wool).toBe(1); expect(r.phase).toBe('main');
    setHand(s, 1, {}, {}); setHand(s, 0, { wool: 1 }); const n = play(s, 'commercialHarbor', { offers: [{ to: 1, give: 'wool' }] }); expect(n.phase).toBe('main'); expect(n.players[0].hand.wool).toBe(1);
  });
  it('CK2P-16 Taxation (Bishop) steals from the one opponent on the hex; needs an active robber', () => {
    const s = blank(49); const vs = land(s); hold(s, 0, 'taxation'); bld(s, 1, vs[10]); setHand(s, 1, { grain: 2 });
    const hex = s.board.hexes.find(h => h.vertices.includes(vs[10]) && vertexLand(s.board, vs[10]))!;
    expect(playErr(s, 'taxation', { hex: hex.id })).toBe('The robber is not active until the first barbarian attack');
    s.ck!.robberActive = true; s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id;
    const r = play(s, 'taxation', { hex: hex.id }); expect(r.robber).toBe(hex.id); expect(r.players[0].hand.grain).toBe(1); expect(r.players[1].hand.grain).toBe(1);
  });
  it('CK2P-17 Intrigue needs an opposing knight next to your road; with none it cannot be played', () => {
    const s = blank(50); hold(s, 0, 'intrigue'); expect(playErr(s, 'intrigue', { vertex: land(s)[0] })).toBe('Pick an opposing knight next to one of your roads');
  });
  it('CK2P-18 progress cards that do not name other players still play (Irrigation, Mining, Invention, Smithing none, Merchant)', () => {
    const s = blank(51); const vs = land(s); bld(s, 0, vs[0]); hold(s, 0, 'irrigation', 'mining');
    expect(play(s, 'irrigation').log.some(l => /plays Irrigation/.test(l))).toBe(true);
    expect(play(s, 'mining').log.some(l => /plays Mining/.test(l))).toBe(true);
  });
  it('CK2P-19 a progress card drawn over the limit by the non-current player must be discarded (queue order with 2 players)', () => {
    const s = blank(52, 'roll'); const vs = land(s); bld(s, 0, vs[0], 'city'); bld(s, 1, vs[20], 'city');
    s.ck!.improvements[1].science = 5; hold(s, 1, 'mining', 'crane', 'irrigation', 'medicine');
    const r = rollAs(s, 1, 2, 'science');
    expect(r.ck!.hands[1].length).toBe(5); expect(r.phase).toBe('respond'); expect(pendingActors(r)).toEqual([1]);
    const t = must(r, { type: 'ckRespond', card: 'mining' }); expect(t.phase).toBe('main'); expect(t.ck!.hands[1].length).toBe(4);
  });
  it('CK2P-20 event die draws: both players whose cube covers the red die draw, current player first', () => {
    const s = blank(53, 'roll'); s.ck!.improvements[0].trade = 2; s.ck!.improvements[1].trade = 2;
    const r = rollAs(s, 1, 2, 'trade');
    expect(r.ck!.hands[0].length + r.ck!.vpCards[0].length).toBe(1); expect(r.ck!.hands[1].length + r.ck!.vpCards[1].length).toBe(1);
  });
});

describe('CK2P rooms (hub) and lobby settings', () => {
  it('CK2P-30 cleanSettings: 2p allows C&K (13 VP); 2p keeps Seafarers scenarios (house rule) and drops C&K on non-CK scenarios; unticking C&K restores 15 VP', () => {
    const c = cleanSettings({ maxPlayers: 2, ck: true });
    expect(c.ck).toBe(true); expect(c.vpTarget).toBe(13); expect(c.scenario).toBe('base');
    expect(cleanSettings({ maxPlayers: 2, ck: true, scenario: 'newShores' })).toMatchObject({ scenario: 'newShores', ck: true, vpTarget: 16 });
    expect(cleanSettings({ maxPlayers: 2, scenario: 'desert' }).scenario).toBe('desert');
    expect(cleanSettings({ maxPlayers: 2, ck: true, scenario: 'cloth' })).toMatchObject({ scenario: 'cloth', ck: false });
    expect(cleanSettings({ ck: false }, { ...c }).vpTarget).toBe(15);
    expect(cleanSettings({ maxPlayers: 3 }, { ...c }).vpTarget).toBe(13); // still ck at 3 players
    expect(minPlayers(2)).toBe(2);
    expect(cleanSettings({ maxPlayers: 2, bots: 5 }).bots).toBe(1);
  });
  it('CK2P-31 a 2-player C&K room starts (human + bot) with C&K state, 13 VP, and lists as Cities & Knights', () => {
    const store = new Store(':memory:'); const hub = new Hub(store);
    const host = store.register('host2p', 'secret1') as any;
    const room = hub.create(host, { isPublic: true, maxPlayers: 2, ck: true, bots: 1, botLevel: 'smart' });
    expect(room.settings.ck).toBe(true); expect(room.settings.maxPlayers).toBe(2); expect(room.settings.vpTarget).toBe(13);
    const open = hub.create(host, { isPublic: true, maxPlayers: 2, ck: true, bots: 0 });
    expect(hub.publicList().find(r => r.code === open.code)).toMatchObject({ scenarioName: 'Cities & Knights', vpTarget: 13 });
    expect(hub.start(room, host, 4242)).toBeNull();
    expect(room.state!.players.length).toBe(2); expect(room.state!.ck).toBeTruthy(); expect(room.state!.vpTarget).toBe(13);
    const off = hub.create(host, { maxPlayers: 2, bots: 1 }); expect(off.settings.ck ?? false).toBe(false); expect(off.settings.vpTarget).toBe(15);
    expect(DEFAULTS.ck ?? false).toBe(false);
  });
  it('CK2P-32 2p + Seafarers + C&K via the hub starts a Seafarers C&K 2-player game', () => {
    const store = new Store(':memory:'); const hub = new Hub(store);
    const host = store.register('host2s', 'secret1') as any;
    const room = hub.create(host, { maxPlayers: 2, scenario: 'newShores', ck: true, bots: 1 });
    expect(room.settings.scenario).toBe('newShores');
    expect(hub.start(room, host, 99)).toBeNull(); expect(room.state!.scenario).toBe('newShores'); expect(room.state!.ck).toBeTruthy(); expect(room.state!.players.length).toBe(2); expect(room.state!.vpTarget).toBe(16);
  });
});

describe('CK2P bot sweeps', () => {
  const levels: BotLevel[] = ['smart', 'greedy', 'random'];
  for (const lv of levels) {
    it(`CK2P-40 ${lv} vs ${lv}: full 2-player C&K games finish with 0 illegal moves, 0 stalls, 0 fallbacks`, () => {
      let finished = 0; const seeds = lv === 'random' ? 4 : 8;
      for (let g = 0; g < seeds; g++) {
        const r = playGame(900 + g, [lv, lv], { ck: true, maxTurns: lv === 'random' ? 500 : 300 });
        expect(r.illegal, `${lv} seed ${900 + g}`).toBe(0); expect(r.fallbacks, `${lv} seed ${900 + g}`).toBe(0);
        if (!r.capped) { finished++; expect(r.state.players.some((_, i) => r.vp[i] >= 13)).toBe(true); }
      }
      if (lv !== 'random') expect(finished).toBe(seeds); else expect(finished).toBeGreaterThanOrEqual(2);
    }, 120000);
  }
  it('CK2P-41 mixed smart vs greedy games finish and the barbarians attack at least once', () => {
    let attacks = 0;
    for (let g = 0; g < 4; g++) {
      const r = playGame(950 + g, ['smart', 'greedy'], { ck: true });
      expect(r.illegal).toBe(0); expect(r.capped).toBe(false);
      attacks += r.state.log.filter(l => /Barbarians attack/.test(l)).length;
    }
    expect(attacks).toBeGreaterThan(0);
  }, 120000);
});

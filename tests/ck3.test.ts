/**
 * Cities & Knights (CN3087) slice 2b tests: progress cards (decks, draws, hand limit, VP cards, all 25 cards), the decision queue, bots.
 * Every CK-xxx title starts with its docs/rules/CHECKLIST.md id. Scenery is put on the board directly; the behaviour under test goes
 * through apply(). See docs/rules/ck.md §10.
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, ProgressCard, ProgressArgs, Resource, Commodity, EventFace, EVENT_FACES, EVENT_DIE, Hand, CommHand, Improvement,
  actorFor, viewFor, publicVP, totalVP, randInt, vertexLand, CK_DECK_LISTS, CK_CARD_DECK, CK_VP_CARDS, CK_BARBARIAN_TRACK, CK_PROGRESS_LIMIT, playerCardTotal, autoMove,
} from '../src/engine';
import { legalActions, pendingActors, nextBotStep, BotLevel, botRng } from '../src/bots';
import { playGame } from '../src/bots/sim';

const NAMES = ['A', 'B', 'C', 'D'];
type S = GameState;
function must(s: S, a: Action): S { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; }
const err = (s: S, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };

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
  if (c.phase === 'main') c.phase = 'roll';
  return must(c, { type: 'roll' });
};
/** Cities & Knights game with an empty board, in player 0's Action phase (or Roll Dice phase). */
function blank(seed = 11, n = 4, phase: 'roll' | 'main' = 'main'): S {
  const s = newGame(seed, NAMES.slice(0, n), { ck: true });
  s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
  s.phase = phase; s.current = 0; s.turn = 5; s.dice = null;
  s.setup = { index: 2 * n, step: 'settlement', lastVertex: null };
  return s;
}
const bld = (s: S, p: number, v: number, kind: 'settlement' | 'city' = 'settlement', extra: { metropolis?: Improvement; wall?: boolean } = {}) => { s.buildings[v] = { owner: p, kind, ...extra }; };
const setHand = (s: S, p: number, h: Partial<Hand>, c: Partial<CommHand> = {}) => {
  s.players[p].hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0, ...h };
  s.players[p].comm = { paper: 0, cloth: 0, coin: 0, ...c };
};
const hold = (s: S, p: number, ...cards: ProgressCard[]) => { s.ck!.hands[p] = [...cards]; };
const play = (s: S, card: ProgressCard, args?: ProgressArgs): S => must(s, { type: 'playProgress', card, args });
const playErr = (s: S, card: ProgressCard, args?: ProgressArgs) => err(s, { type: 'playProgress', card, args });
const hexes = (s: S, terrain: string) => s.board.hexes.filter(h => h.terrain === terrain && h.number !== null);
function chain(s: S, n: number): number[] {
  const inner = (v: number) => s.board.vertices[v].hexes.length === 3 && vertexLand(s.board, v);
  const dfs = (path: number[], ok: (v: number) => boolean): number[] | null => {
    if (path.length === n + 1) return path;
    for (const w of s.board.vertices[path[path.length - 1]].neighbors) {
      if (path.includes(w) || !ok(w)) continue;
      const r = dfs([...path, w], ok); if (r) return r;
    }
    return null;
  };
  for (const ok of [inner, (v: number) => vertexLand(s.board, v)]) for (const v of s.board.vertices) if (ok(v.id)) { const r = dfs([v.id], ok); if (r) return r; }
  throw new Error('no chain');
}
const edgeOf = (s: S, a: number, b: number): number => s.board.vertices[a].edges.find(e => { const ed = s.board.edges[e]; return (ed.a === a && ed.b === b) || (ed.a === b && ed.b === a); })!;
const lay = (s: S, p: number, path: number[]) => { for (let i = 0; i + 1 < path.length; i++) s.roads[edgeOf(s, path[i], path[i + 1])] = p; };
const addKnight = (s: S, owner: number, vertex: number, level: 1 | 2 | 3, active = false) => { s.ck!.knights.push({ owner, vertex, level, active }); };
const decksTotal = (s: S) => (['science', 'trade', 'politics'] as const).reduce((n, d) => n + s.ck!.decks[d].length, 0) + s.ck!.hands.reduce((n, h) => n + h.length, 0) + s.ck!.vpCards.reduce((n, h) => n + h.length, 0);
const cardsIn = (s: S, c: string) => (['science', 'trade', 'politics'] as const).reduce((n, d) => n + s.ck!.decks[d].filter(x => x === c).length, 0) + s.ck!.hands.reduce((n, h) => n + h.filter(x => x === c).length, 0) + s.ck!.vpCards.reduce((n, h) => n + h.filter(x => x === c).length, 0);
const comm = (s: S, p: number) => Object.values(s.players[p].comm).reduce((a, b) => a + b, 0);
const total = (s: S, p: number) => playerCardTotal(s, p);

describe('Cities & Knights (CN3087) slice 2b: progress card decks and draws', () => {
  it('CK-046 decks: three shuffled stacks of 18 with the official counts (science / trade / politics); a new game holds 54 cards', () => {
    const s = newGame(7, NAMES, { ck: true });
    for (const d of ['science', 'trade', 'politics'] as const) {
      expect(s.ck!.decks[d].length).toBe(18);
      const want = Object.fromEntries(CK_DECK_LISTS[d]);
      for (const [c, n] of Object.entries(want)) expect(s.ck!.decks[d].filter(x => x === c).length).toBe(n);
      expect(s.ck!.decks[d].every(c => CK_CARD_DECK[c] === d)).toBe(true);
    }
    expect(decksTotal(s)).toBe(54);
    const t = newGame(8, NAMES, { ck: true });
    expect(t.ck!.decks.science).not.toEqual(s.ck!.decks.science); // shuffled per seed
    expect(newGame(7, NAMES, { ck: true }).ck!.decks).toEqual(s.ck!.decks); // deterministic per seed
  });

  it('CK-034 event die icon: players whose cube covers the red die draw from the matching deck, in turn order from the current player', () => {
    const s = blank(301, 4, 'roll');
    s.ck!.improvements[0].science = 1;  // range 1-2
    s.ck!.improvements[1].science = 2;  // range 1-3
    s.ck!.improvements[2].science = 0;  // none
    s.ck!.improvements[3].trade = 5;    // wrong track
    s.ck!.decks.science = ['crane', 'mining', 'smithing', ...s.ck!.decks.science.slice(3)];
    const r = rollAs(s, 2, 1, 'science'); // red 2: player 0 (1-2) and player 1 (1-3) draw; 2 and 3 do not
    expect(r.ck!.hands[0]).toEqual(['crane']); expect(r.ck!.hands[1]).toEqual(['mining']);
    expect(r.ck!.hands[2]).toEqual([]); expect(r.ck!.hands[3]).toEqual([]);
    expect(r.ck!.decks.science.length).toBe(16);
    const r3 = rollAs(s, 3, 1, 'science'); // red 3: only player 1 (range 1-3)
    expect(r3.ck!.hands[0]).toEqual([]); expect(r3.ck!.hands[1]).toEqual(['crane']);
    const r6 = rollAs({ ...s, ck: { ...s.ck!, improvements: s.ck!.improvements.map(i => ({ ...i, science: 5 })) } } as S, 6, 1, 'science'); // level 5 covers 1-6
    expect(r6.ck!.hands.map(h => h.length)).toEqual([1, 1, 1, 1]);
    // other faces: ship never draws; a trade icon draws from the trade deck for trade-track holders
    expect(rollAs(s, 1, 1, 'ship').ck!.hands.every(h => h.length === 0)).toBe(true);
    const tr = rollAs(s, 1, 2, 'trade'); expect(tr.ck!.hands[3].length).toBe(1);
    expect(CK_CARD_DECK[tr.ck!.hands[3][0]]).toBe('trade');
    expect(rollAs(s, 1, 2, 'politics').ck!.hands.every(h => h.length === 0)).toBe(true);
    // draw order starts with the current player and continues clockwise
    const o = blank(302, 4, 'roll'); o.current = 2; o.ck!.improvements.forEach(i => { i.politics = 1; });
    o.ck!.decks.politics = ['sabotage', 'wedding', 'taxation', 'treason', ...o.ck!.decks.politics.slice(4)];
    const ro = rollAs(o, 1, 2, 'politics');
    expect([ro.ck!.hands[2][0], ro.ck!.hands[3][0], ro.ck!.hands[0][0], ro.ck!.hands[1][0]]).toEqual(['sabotage', 'wedding', 'taxation', 'treason']);
  });

  it('CK-042 Victory Point cards (Constitution, Printing) are played immediately face up for 1 VP, even on another turn, and cannot be stolen', () => {
    const s = blank(311, 4, 'roll');
    s.ck!.improvements[1].politics = 1;
    s.ck!.decks.politics = ['constitution', ...s.ck!.decks.politics.filter(c => c !== 'constitution')];
    const before = publicVP(s, 1);
    const r = rollAs(s, 1, 2, 'politics');
    expect(r.ck!.vpCards[1]).toEqual(['constitution']); expect(r.ck!.hands[1]).toEqual([]);
    expect(publicVP(r, 1)).toBe(before + 1);
    expect(viewFor(r, 0).ck!.vpCards[1]).toEqual(['constitution']); // face up for everybody
    expect(r.phase).toBe('main'); // no decision needed
    // Printing from the science deck
    const p = blank(312, 4, 'roll'); p.ck!.improvements[0].science = 1;
    p.ck!.decks.science = ['printing', ...p.ck!.decks.science.filter(c => c !== 'printing')];
    const rp = rollAs(p, 1, 2, 'science');
    expect(rp.ck!.vpCards[0]).toEqual(['printing']); expect(totalVP(rp, 0)).toBe(1);
    // VP cards cannot be played from a hand, cannot be spied on, and do not count toward the 4-card limit
    const h = blank(313); hold(h, 0, 'printing');
    expect(playErr(h, 'printing')).toBe('Victory Point cards are played immediately when drawn');
    const e = blank(314); e.ck!.vpCards[1] = ['constitution', 'printing']; hold(e, 0, 'espionage'); hold(e, 1, 'mining');
    const spied = play(e, 'espionage', { target: 1 }); // single card: taken automatically
    expect(spied.ck!.hands[0]).toEqual(['mining']); expect(spied.ck!.vpCards[1]).toEqual(['constitution', 'printing']);
    const lim = blank(315); hold(lim, 0, 'mining', 'mining', 'crane', 'crane'); lim.ck!.vpCards[0] = ['printing', 'constitution'];
    expect(must(lim, { type: 'endTurn' }).current).toBe(1); // 4 non-VP cards + 2 VP cards: no discard needed
  });

  it('CK-041 hand limit 4: off-turn players discard down at once (their choice); the current player may hold more until the end of their Action phase', () => {
    const s = blank(321, 4, 'roll');
    s.ck!.improvements[1].trade = 1; s.ck!.improvements[0].trade = 1;
    s.ck!.decks.trade = ['merchant', 'merchant', ...s.ck!.decks.trade.slice(2)];
    hold(s, 1, 'crane', 'mining', 'irrigation', 'smithing'); // 4 already
    hold(s, 0, 'crane', 'mining', 'irrigation', 'smithing'); // the roller holds 4 too and draws a 5th
    const r = rollAs(s, 1, 2, 'trade');
    expect(r.ck!.hands[0].length).toBe(5); // current player: until the end of the Action phase
    expect(r.ck!.hands[1].length).toBe(5);
    expect(r.phase).toBe('respond');
    expect(r.ck!.queue).toEqual([{ kind: 'discardCard', player: 1 }]);
    expect(pendingActors(r)).toEqual([1]);
    expect(actorFor(r, { type: 'ckRespond' })).toBe(1);
    expect(err(r, { type: 'ckRespond', card: 'alchemy' })).toBe('Pick a card you hold');
    expect(err(r, { type: 'endTurn' })).toBe('Cannot end turn now');
    const d = must(r, { type: 'ckRespond', card: 'mining' });
    expect(d.ck!.hands[1]).toEqual(['crane', 'irrigation', 'smithing', 'merchant']);
    expect(d.ck!.decks.science[d.ck!.decks.science.length - 1]).toBe('mining'); // discards go to the bottom of their deck
    expect(d.phase).toBe('main'); expect(d.ck!.queue).toEqual([]);
    // the current player is asked to discard when ending the turn
    const e = must(d, { type: 'endTurn' });
    expect(e.phase).toBe('respond'); expect(e.current).toBe(0); expect(e.ck!.queue).toEqual([{ kind: 'discardCard', player: 0 }]);
    const f = must(e, { type: 'ckRespond', card: 'merchant' });
    expect(f.ck!.hands[0].length).toBe(CK_PROGRESS_LIMIT); expect(f.phase).toBe('main');
    expect(must(f, { type: 'endTurn' }).current).toBe(1);
    expect(decksTotal(f)).toBe(decksTotal(s)); // nothing lost
  });
});

describe('Cities & Knights (CN3087) slice 2b: playing progress cards', () => {
  it('CK-043 Alchemy only before rolling the dice; every other card only in the Action phase; a card may be played the turn it is drawn', () => {
    const r0 = blank(331, 4, 'roll'); hold(r0, 0, 'alchemy', 'mining');
    expect(playErr(r0, 'mining')).toBe('Only Alchemy may be played before rolling');
    const m0 = blank(332); hold(m0, 0, 'alchemy');
    expect(playErr(m0, 'alchemy', { dice: [2, 3] })).toBe('Alchemy may only be played before rolling the dice');
    expect(playErr(r0, 'alchemy', { dice: [0, 3] })).toBe('Pick both production dice (1-6)');
    expect(playErr(r0, 'alchemy', { dice: [7, 3] })).toBe('Pick both production dice (1-6)');
    // a card played the turn it was drawn: draw with the roll, play right away in the Action phase
    const d = blank(333, 4, 'roll'); d.ck!.improvements[0].science = 2; d.ck!.decks.science = ['irrigation', ...d.ck!.decks.science.filter(c => c !== 'irrigation')];
    const rolled = rollAs(d, 1, 2, 'science');
    expect(rolled.ck!.hands[0]).toEqual(['irrigation']); expect(rolled.phase).toBe('main');
    expect(playErr(rolled, 'irrigation')).toBeNull();
    // not your turn / not held / during a pending decision
    expect(playErr(blank(334), 'mining')).toBe('You do not hold that card');
    const o = blank(335, 4, 'roll'); hold(o, 0, 'mining'); expect(playErr(o, 'mining')).toBe('Only Alchemy may be played before rolling');
    // no one-card-per-turn limit in C&K
    const many = blank(336); hold(many, 0, 'mining', 'irrigation', 'encouragement');
    let t = play(many, 'mining'); t = play(t, 'irrigation'); t = play(t, 'encouragement');
    expect(t.ck!.hands[0]).toEqual([]); expect(t.ck!.played).toBe(3);
  });

  it('CK-044 a played card goes face down to the bottom of its deck; a play with no benefit still counts and the card is gone', () => {
    const s = blank(341); hold(s, 0, 'resourceMonopoly');
    const before = s.ck!.decks.trade.length;
    const r = play(s, 'resourceMonopoly', { resource: 'wool' }); // nobody holds wool: no benefit
    expect(r.players[0].hand.wool).toBe(0);
    expect(r.ck!.hands[0]).toEqual([]);
    expect(r.ck!.decks.trade.length).toBe(before + 1);
    expect(r.ck!.decks.trade[r.ck!.decks.trade.length - 1]).toBe('resourceMonopoly');
    expect(r.ck!.decks.trade[0]).toBe(s.ck!.decks.trade[0]); // the top of the deck is untouched
    // deck is recycled in the same order: a later draw eventually returns the played card
    expect(decksTotal(r)).toBe(decksTotal(s));
    // Mining with no mountain next to you: still played
    const m = blank(342); hold(m, 0, 'mining'); const mr = play(m, 'mining'); expect(mr.ck!.hands[0]).toEqual([]);
  });

  it('CK-011 progress cards cannot be traded: not in player trades, bank trades or any card list', () => {
    const s = blank(351); hold(s, 0, 'mining'); setHand(s, 0, { brick: 4 }); setHand(s, 1, { wool: 2 });
    for (const give of [{ mining: 1 }, { crane: 1 }, { alchemy: 1 }] as any[]) {
      expect(err(s, { type: 'proposeTrade', give, get: { wool: 1 } })).not.toBeNull();
      expect(err(s, { type: 'playerTrade', with: 1, give, get: { wool: 1 } })).not.toBeNull();
      expect(err(s, { type: 'proposeTrade', give: { brick: 1 }, get: give })).not.toBeNull();
    }
    expect(err(s, { type: 'bankTrade', give: 'mining' as any, get: 'wool' })).not.toBeNull();
    expect(err(s, { type: 'bankTrade', give: 'brick', get: 'mining' as any })).not.toBeNull();
    expect(s.ck!.hands[0]).toEqual(['mining']);
    expect(viewFor(s, 1).ck!.hands[0]).toEqual([]); // and nobody else can see them to ask
  });

  it('CK-047 Taxation (the robber-moving card) works only after the first barbarian attack', () => {
    const s = blank(361); hold(s, 0, 'taxation');
    const hex = s.board.hexes.find(h => h.terrain === 'ore' && h.number !== null)!;
    expect(playErr(s, 'taxation', { hex: hex.id })).toBe('The robber is not active until the first barbarian attack');
    s.ck!.robberActive = true; s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id;
    expect(playErr(s, 'taxation', { hex: s.robber })).toBe('Must move the robber to a different land hex');
    bld(s, 1, hex.vertices[0]); bld(s, 2, hex.vertices[2], 'city'); bld(s, 0, hex.vertices[4]);
    setHand(s, 1, { wool: 2 }); setHand(s, 2, {}, { coin: 1 }); setHand(s, 3, { ore: 3 });
    const r = play(s, 'taxation', { hex: hex.id });
    expect(r.robber).toBe(hex.id);
    expect(total(r, 1)).toBe(1); expect(total(r, 2)).toBe(0); expect(total(r, 0)).toBe(2); // one card from each player with a building there; the owner of the other one steals nothing
    expect(total(r, 3)).toBe(3);
  });

  it('CK-045 Alchemy: the player sets the production dice, then the event die is rolled and resolved as normal', () => {
    const s = blank(401, 4, 'roll'); hold(s, 0, 'alchemy');
    const hex = hexes(s, 'ore').find(h => h.number === 6 || h.number === 8) ?? hexes(s, 'ore')[0];
    bld(s, 0, hex.vertices[0], 'city');
    const sum = hex.number!; const red = Math.max(1, sum - 6), yellow = sum - red;
    const a = play(s, 'alchemy', { dice: [red, yellow] });
    expect(a.phase).toBe('roll'); expect(a.ck!.alchemy).toEqual([red, yellow]);
    expect(a.ck!.decks.science[a.ck!.decks.science.length - 1]).toBe('alchemy');
    const r = must(a, { type: 'roll' });
    expect(r.dice).toEqual([red, yellow]); expect(r.ck!.alchemy).toBeNull();
    expect(r.players[0].hand.ore).toBe(1); expect(r.players[0].comm.coin).toBe(1); // city on the chosen number produced
    expect(EVENT_FACES).toContain(r.ck!.eventDie); // the event die is still random
  });

  it('CK-045 Crane: one city improvement for 1 commodity less (level 1 can be free; metropolis rules still apply)', () => {
    const s = blank(411); const v = s.board.vertices.find(x => vertexLand(s.board, x.id))!.id; bld(s, 0, v, 'city');
    hold(s, 0, 'crane', 'crane'); s.ck!.improvements[0].trade = 1; setHand(s, 0, {}, { cloth: 1 });
    const r = play(s, 'crane', { track: 'trade' }); // level 2 costs 2 cloth; crane makes it 1
    expect(r.ck!.improvements[0].trade).toBe(2); expect(r.players[0].comm.cloth).toBe(0);
    const free = play(r, 'crane', { track: 'science' }); // level 1 for nothing
    expect(free.ck!.improvements[0].science).toBe(1); expect(free.players[0].comm.paper).toBe(0);
    expect(playErr(s, 'crane', { track: 'politics' }) ).toBeNull(); // level 1 free
    const poor = blank(412); bld(poor, 0, v, 'city'); hold(poor, 0, 'crane'); poor.ck!.improvements[0].trade = 2; setHand(poor, 0, {}, { cloth: 1 });
    expect(playErr(poor, 'crane', { track: 'trade' })).toBe('Need 2 cloth'); // 3 - 1 = 2
    const noCity = blank(413); hold(noCity, 0, 'crane'); expect(playErr(noCity, 'crane', { track: 'trade' })).toBe('You need a city to make improvements');
    expect(r.ck!.discount).toBeNull();
  });

  it('CK-045 Engineering: build a city wall at no cost (one per city, max 3)', () => {
    const s = blank(421); const vs = s.board.vertices.filter(x => vertexLand(s.board, x.id)).map(x => x.id);
    bld(s, 0, vs[0], 'city'); hold(s, 0, 'engineering'); setHand(s, 0, {});
    const r = play(s, 'engineering', { vertex: vs[0] });
    expect(r.buildings[vs[0]]!.wall).toBe(true); expect(r.ck!.walls[0]).toBe(1); expect(r.players[0].hand.brick).toBe(0);
    expect(playErr(r, 'engineering', { vertex: vs[0] })).toBe('You do not hold that card');
    const again = structuredClone(r); hold(again, 0, 'engineering'); expect(playErr(again, 'engineering', { vertex: vs[0] })).toBe('That city already has a wall');
    expect(playErr(s, 'engineering', { vertex: vs[1] })).toBe('Walls go under your own cities');
    expect(r.ck!.discount).toBeNull();
  });

  it('CK-045 Invention: swap two number discs (not 2, 6, 8, 12); the robber does not move', () => {
    const s = blank(431); hold(s, 0, 'invention');
    const ok = s.board.hexes.filter(h => h.number !== null && ![2, 6, 8, 12].includes(h.number));
    const a = ok[0], b = ok.find(h => h.number !== a.number)!;
    const red = s.board.hexes.find(h => h.number === 6 || h.number === 8)!;
    const robber = s.robber;
    const r = play(s, 'invention', { hexes: [a.id, b.id] });
    expect(r.board.hexes[a.id].number).toBe(b.number); expect(r.board.hexes[b.id].number).toBe(a.number);
    expect(r.robber).toBe(robber);
    expect(playErr(s, 'invention', { hexes: [a.id, red.id] })).toBe('Discs 2, 6, 8 and 12 cannot be swapped');
    expect(playErr(s, 'invention', { hexes: [a.id, a.id] })).toBe('Pick two different number discs');
    const desert = s.board.hexes.find(h => h.terrain === 'desert')!;
    expect(playErr(s, 'invention', { hexes: [a.id, desert.id] })).toBe('Discs 2, 6, 8 and 12 cannot be swapped'); // no disc on the desert
    // no building needed next to either disc; the original board object is untouched (pure reducer)
    expect(s.board.hexes[a.id].number).toBe(a.number);
  });

  it('CK-045 Irrigation and Mining: 2 grain / 2 ore for each field / mountain hex next to at least one of your buildings (bank permitting)', () => {
    for (const [card, terrain, res] of [['irrigation', 'grain', 'grain'], ['mining', 'ore', 'ore']] as const) {
      const s = blank(441); hold(s, 0, card);
      const hs = hexes(s, terrain);
      // a city on one hex and a settlement on another: each hex counts once however many buildings touch it
      const v0 = hs[0].vertices[0], v1 = hs[1].vertices[0];
      bld(s, 0, v0, 'city'); bld(s, 0, v1);
      const touching = hs.filter(h => h.vertices.some(v => s.buildings[v]?.owner === 0)).length;
      expect(touching).toBeGreaterThanOrEqual(2);
      const r = play(s, card);
      expect(r.players[0].hand[res as Resource]).toBe(2 * touching);
      expect(r.bank[res as Resource]).toBe(s.bank[res as Resource] - 2 * touching);
      // short bank: take as many as remain
      const low = structuredClone(s); low.bank[res as Resource] = 3;
      expect(play(low, card).players[0].hand[res as Resource]).toBe(3);
    }
  });

  it('CK-045 Medicine: upgrade one of your settlements to a city for 1 grain and 2 ore', () => {
    const s = blank(451); const vs = s.board.vertices.filter(x => vertexLand(s.board, x.id)).map(x => x.id);
    bld(s, 0, vs[0]); hold(s, 0, 'medicine'); setHand(s, 0, { grain: 1, ore: 2 });
    const r = play(s, 'medicine', { vertex: vs[0] });
    expect(r.buildings[vs[0]]).toEqual({ owner: 0, kind: 'city' });
    expect(r.players[0].hand.grain).toBe(0); expect(r.players[0].hand.ore).toBe(0);
    setHand(s, 0, { grain: 1, ore: 1 }); expect(playErr(s, 'medicine', { vertex: vs[0] })).toBe('Medicine upgrades for 1 grain and 2 ore');
    setHand(s, 0, { grain: 1, ore: 2 }); expect(playErr(s, 'medicine', { vertex: vs[1] })).toBe('Pick one of your settlements');
    const full = structuredClone(s); for (let i = 1; i <= 4; i++) bld(full, 0, vs[i * 3], 'city'); // 4 cities already
    expect(playErr(full, 'medicine', { vertex: vs[0] })).toBe('No cities left');
  });

  it('CK-045 Printing is a Victory Point card (see CK-042); the science deck holds every science card exactly as listed', () => {
    const s = newGame(5, NAMES, { ck: true });
    for (const [c, n] of CK_DECK_LISTS.science) expect(cardsIn(s, c)).toBe(n);
    expect(CK_VP_CARDS).toEqual(['printing', 'constitution']);
    expect(CK_DECK_LISTS.science.reduce((n, [, k]) => n + k, 0)).toBe(18);
  });

  it('CK-045 Road Building: build 2 roads at no cost (1 if only one fits)', () => {
    const s = blank(461); const p = chain(s, 3); bld(s, 0, p[0]); hold(s, 0, 'roadBuilding'); setHand(s, 0, {});
    const r = play(s, 'roadBuilding');
    expect(r.phase).toBe('roadBuilding'); expect(r.freeRoads).toBe(2);
    let t = must(r, { type: 'placeRoad', edge: edgeOf(s, p[0], p[1]) });
    expect(t.phase).toBe('roadBuilding');
    t = must(t, { type: 'placeRoad', edge: edgeOf(s, p[1], p[2]) });
    expect(t.phase).toBe('main'); expect(t.roads.filter(x => x === 0).length).toBe(2); expect(total(t, 0)).toBe(0);
  });

  it('CK-045 Smithing: promote up to 2 of your knights at no cost; once per knight per turn; mighty still needs Politics level 3', () => {
    const s = blank(471); const p = chain(s, 4); lay(s, 0, p);
    addKnight(s, 0, p[1], 1); addKnight(s, 0, p[2], 1); hold(s, 0, 'smithing', 'smithing', 'smithing'); setHand(s, 0, {});
    const r = play(s, 'smithing', { vertices: [p[1], p[2]] });
    expect(r.ck!.knights.map(k => k.level)).toEqual([2, 2]); expect(total(r, 0)).toBe(0);
    expect(playErr(r, 'smithing', { vertices: [p[1]] })).toBe('A knight can only be promoted once per turn');
    const next = structuredClone(r); next.turn += 4;
    expect(playErr(next, 'smithing', { vertices: [p[1]] })).toBe('Mighty knights need Politics level 3 (Fortress)');
    next.ck!.improvements[0].politics = 3;
    expect(play(next, 'smithing', { vertices: [p[1]] }).ck!.knights[0].level).toBe(3);
    expect(playErr(s, 'smithing', { vertices: [p[1], p[1]] })).toBe('Promote one or two different knights');
    expect(playErr(s, 'smithing', { vertices: [p[3]] })).toBe('You have no knight there');
    expect(r.players[0].hand.wool).toBe(0);
  });

  it('CK-046 Commercial Harbor: offer each other player 1 resource for 1 commodity of their choice; no commodity = the offer is taken back', () => {
    const s = blank(501); hold(s, 0, 'commercialHarbor'); setHand(s, 0, { brick: 3 });
    setHand(s, 1, {}, { cloth: 1, paper: 2 }); setHand(s, 2, {}, { coin: 1 }); setHand(s, 3, { ore: 2 });
    const r = play(s, 'commercialHarbor', { offers: [{ to: 1, give: 'brick' }, { to: 2, give: 'brick' }, { to: 3, give: 'brick' }] });
    // player 3 has no commodity: offer taken back. Player 1 (two kinds) chooses; then player 2 (only coin) is answered automatically
    expect(r.players[3].hand.brick).toBe(0); expect(total(r, 3)).toBe(2);
    expect(r.phase).toBe('respond'); expect(pendingActors(r)).toEqual([1]); expect(r.ck!.queue[0]).toEqual({ kind: 'harbor', player: 1, from: 0, give: 'brick' });
    expect(err(r, { type: 'ckRespond', comm: 'coin' })).toBe('Pick a commodity you hold');
    const t = must(r, { type: 'ckRespond', comm: 'paper' });
    expect(t.players[0].comm.paper).toBe(1); expect(t.players[1].comm.paper).toBe(1); expect(t.players[1].hand.brick).toBe(1);
    expect(t.players[0].comm.coin).toBe(1); expect(t.players[0].hand.brick).toBe(1); expect(t.players[2].hand.brick).toBe(1); expect(t.players[2].comm.coin).toBe(0);
    expect(t.phase).toBe('main');
    expect(playErr(s, 'commercialHarbor', { offers: [{ to: 1, give: 'ore' }] })).toBe('You do not hold that many resources to offer');
    expect(playErr(s, 'commercialHarbor', { offers: [{ to: 1, give: 'brick' }, { to: 1, give: 'brick' }] })).toBe('One resource offer per other player');
  });

  it('CK-046 Guild Dues: the chooser sees the target hand (only them), takes exactly 2 cards, and a hand of 2 or fewer is taken whole', () => {
    const s = blank(512); const vs = s.board.vertices.filter(x => vertexLand(s.board, x.id)).map(x => x.id);
    bld(s, 1, vs[0], 'city'); bld(s, 2, vs[8]); hold(s, 0, 'guildDues'); setHand(s, 1, { ore: 3, wool: 1 }, { coin: 2 }); setHand(s, 2, {}, {});
    expect(playErr(s, 'guildDues', { target: 0 as any })).toBe('Pick another player');
    const r = play(s, 'guildDues', { target: 1 });
    expect(r.phase).toBe('respond'); expect(r.ck!.queue).toEqual([{ kind: 'guild', player: 0, target: 1 }]);
    expect(viewFor(r, 0).ck!.peek).toMatchObject({ target: 1, hand: { ore: 3, wool: 1 }, comm: { coin: 2 } });
    expect(viewFor(r, 2).ck!.peek).toBeNull(); expect(viewFor(r, null).ck!.peek).toBeNull();
    expect(err(r, { type: 'ckRespond', cards: { ore: 3 } })).toBe('Take exactly 2 cards');
    expect(err(r, { type: 'ckRespond', cards: { grain: 2 } })).toBe('They do not hold those cards');
    const t = must(r, { type: 'ckRespond', cards: { ore: 1, coin: 1 } });
    expect(t.players[0].hand.ore).toBe(1); expect(t.players[0].comm.coin).toBe(1); expect(t.players[1].hand.ore).toBe(2); expect(t.players[1].comm.coin).toBe(1);
    expect(t.phase).toBe('main');
    const small = structuredClone(s); setHand(small, 1, {}, { cloth: 1 });
    const sm = play(small, 'guildDues', { target: 1 }); expect(sm.phase).toBe('main'); expect(sm.players[0].comm.cloth).toBe(1); // forced: taken whole
    const none = structuredClone(s); setHand(none, 1, {}, {}); expect(play(none, 'guildDues', { target: 1 }).phase).toBe('main'); // empty hand: no benefit
    const poor = structuredClone(s); poor.buildings[vs[0]] = null; expect(playErr(poor, 'guildDues', { target: 1 })).toBe('Pick a player with more VPs than you');
  });

  it('CK-046 Merchant: take the merchant (1 VP) on a land hex next to your buildings; 2:1 trade for that hex\'s resource while you control it', () => {
    const s = blank(521); hold(s, 0, 'merchant', 'merchant'); const hex = hexes(s, 'ore')[0];
    bld(s, 0, hex.vertices[0]);
    expect(playErr(s, 'merchant', { hex: hexes(s, 'ore').find(h => !h.vertices.includes(hex.vertices[0]) && !h.vertices.some(v => s.buildings[v]))!.id })).toBe('The merchant must be next to one of your buildings');
    const before = publicVP(s, 0);
    const r = play(s, 'merchant', { hex: hex.id });
    expect(r.ck!.merchant).toEqual({ hex: hex.id, owner: 0 }); expect(publicVP(r, 0)).toBe(before + 1);
    setHand(r, 0, { ore: 2 });
    const t = must(r, { type: 'bankTrade', give: 'ore', get: 'wool' });
    expect(t.players[0].hand.ore).toBe(0); expect(t.players[0].hand.wool).toBe(1);
    // another player playing a Merchant takes control (and the VP)
    const o = structuredClone(r); o.current = 1; bld(o, 1, hexes(o, 'wool')[0].vertices[0]); hold(o, 1, 'merchant');
    const o2 = play(o, 'merchant', { hex: hexes(o, 'wool')[0].id });
    expect(o2.ck!.merchant!.owner).toBe(1); expect(publicVP(o2, 0)).toBe(before); expect(publicVP(o2, 1)).toBe(publicVP(o, 1) + 1);
    const gold = structuredClone(s); const g = gold.board.hexes.find(h => h.terrain === 'desert')!; bld(gold, 0, g.vertices[0]);
    expect(playErr(gold, 'merchant', { hex: g.id })).toBeNull(); // desert is a land hex (no benefit)
  });

  it('CK-046 Merchant Fleet: for the rest of this turn trade one named resource or commodity 2:1 with the supply (any number of trades)', () => {
    const s = blank(531); hold(s, 0, 'merchantFleet'); setHand(s, 0, { wool: 3 }, { cloth: 4 });
    const r = play(s, 'merchantFleet', { card: 'cloth' });
    expect(r.ck!.fleet).toEqual({ player: 0, card: 'cloth' });
    let t = must(r, { type: 'bankTrade', give: 'cloth', get: 'ore' }); t = must(t, { type: 'bankTrade', give: 'cloth', get: 'grain' });
    expect(t.players[0].comm.cloth).toBe(0); expect(t.players[0].hand.ore).toBe(1); expect(t.players[0].hand.grain).toBe(1);
    expect(err(r, { type: 'bankTrade', give: 'wool', get: 'ore' })).toBe('Need 4 wool'); // other cards keep the normal 4:1
    const w = structuredClone(r); setHand(w, 0, { wool: 4 }); expect(must(w, { type: 'bankTrade', give: 'wool', get: 'ore' }).players[0].hand.wool).toBe(0);
    const e = must(t, { type: 'endTurn' }); expect(e.ck!.fleet).toBeNull(); // ends with the turn
    const res = blank(532); hold(res, 0, 'merchantFleet'); setHand(res, 0, { wool: 2 });
    expect(must(play(res, 'merchantFleet', { card: 'wool' }), { type: 'bankTrade', give: 'wool', get: 'ore' }).players[0].hand.wool).toBe(0);
    expect(playErr(res, 'merchantFleet', { card: 'mining' as any })).toBe('Pick a resource or commodity');
  });

  it('CK-046 Resource Monopoly: every other player gives you 2 resource cards of the named type (1 if they only have 1)', () => {
    const s = blank(541); hold(s, 0, 'resourceMonopoly'); setHand(s, 0, { wool: 1 });
    setHand(s, 1, { wool: 5 }); setHand(s, 2, { wool: 1 }, { cloth: 3 }); setHand(s, 3, { ore: 2 });
    const r = play(s, 'resourceMonopoly', { resource: 'wool' });
    expect(r.players[0].hand.wool).toBe(1 + 2 + 1); expect(r.players[1].hand.wool).toBe(3); expect(r.players[2].hand.wool).toBe(0);
    expect(r.players[2].comm.cloth).toBe(3); expect(r.players[3].hand.ore).toBe(2);
    expect(playErr(s, 'resourceMonopoly', { resource: 'paper' as any })).toBe('Pick a resource'); // commodities are Trade Monopoly
  });

  it('CK-046 Trade Monopoly: every other player gives you 1 commodity card of the named type', () => {
    const s = blank(551); hold(s, 0, 'tradeMonopoly'); setHand(s, 1, {}, { coin: 4 }); setHand(s, 2, { ore: 3 }, { coin: 1 }); setHand(s, 3, {}, { cloth: 2 });
    const r = play(s, 'tradeMonopoly', { commodity: 'coin' });
    expect(r.players[0].comm.coin).toBe(2); expect(r.players[1].comm.coin).toBe(3); expect(r.players[2].comm.coin).toBe(0); expect(r.players[2].hand.ore).toBe(3);
    expect(r.players[3].comm.cloth).toBe(2);
    expect(playErr(s, 'tradeMonopoly', { commodity: 'ore' as any })).toBe('Pick a commodity');
  });

  it('CK-046 Diplomacy: remove an open road (any player\'s); removing your own lets you build 1 road free; connected roads are not open', () => {
    const s = blank(561); const p = chain(s, 5); bld(s, 0, p[0], 'city'); bld(s, 0, p[3]); lay(s, 0, p.slice(0, 4)); // p0..p3 connect two buildings
    const q = chain(s, 3).filter(v => !p.includes(v));
    const otherPath = s.board.vertices.map(v => v.id).filter(v => vertexLand(s.board, v) && !p.includes(v) && !s.board.vertices[v].neighbors.some(w => p.includes(w)));
    void q; void otherPath;
    hold(s, 0, 'diplomacy', 'diplomacy');
    // roads between the two buildings: both ends covered, every vertex in between has 2 roads -> none open
    expect(playErr(s, 'diplomacy', { edge: edgeOf(s, p[0], p[1]) })).toBe('Pick an open road');
    // extend with a dead-end spur: the last road ends at a vertex without other pieces -> open
    lay(s, 0, [p[3], p[4]]);
    const spur = edgeOf(s, p[3], p[4]);
    const r = play(s, 'diplomacy', { edge: spur });
    expect(r.roads[spur]).toBeNull();
    expect(r.phase).toBe('roadBuilding'); expect(r.freeRoads).toBe(1); // own road: one free road
    const rebuilt = must(r, { type: 'placeRoad', edge: edgeOf(s, p[3], p[4]) }); expect(rebuilt.phase).toBe('main'); expect(total(rebuilt, 0)).toBe(0);
    // an opponent's open road is removed and returned to them (no free road for you)
    const o = blank(562); const pp = chain(o, 3); bld(o, 1, pp[0]); lay(o, 1, pp); hold(o, 0, 'diplomacy');
    const last = edgeOf(o, pp[2], pp[3]);
    const ro = play(o, 'diplomacy', { edge: last });
    expect(ro.roads[last]).toBeNull(); expect(ro.phase).toBe('main'); expect(ro.roads.filter(x => x === 1).length).toBe(2);
    expect(playErr(o, 'diplomacy', { edge: 9999 })).toBe('Pick an open road');
  });

  it('CK-046 Espionage: look at another player\'s progress cards and take 1 (VP cards cannot be stolen)', () => {
    const s = blank(571); hold(s, 0, 'espionage'); hold(s, 1, 'mining', 'crane', 'merchant'); s.ck!.vpCards[1] = ['printing'];
    const r = play(s, 'espionage', { target: 1 });
    expect(r.phase).toBe('respond'); expect(r.ck!.queue).toEqual([{ kind: 'spy', player: 0, target: 1 }]);
    expect(viewFor(r, 0).ck!.peek!.progress).toEqual(['mining', 'crane', 'merchant']); expect(viewFor(r, 2).ck!.peek).toBeNull();
    expect(viewFor(r, 2).ck!.hands[1]).toEqual([]);
    const t = must(r, { type: 'ckRespond', index: 1 });
    expect(t.ck!.hands[0]).toEqual(['crane']); expect(t.ck!.hands[1]).toEqual(['mining', 'merchant']); expect(t.ck!.vpCards[1]).toEqual(['printing']);
    const skip = must(r, { type: 'ckRespond', index: -1 }); expect(skip.ck!.hands[0]).toEqual([]); expect(skip.ck!.hands[1].length).toBe(3);
    expect(err(r, { type: 'ckRespond', index: 7 })).toBe('Pick one of their cards');
    const empty = blank(572); hold(empty, 0, 'espionage'); expect(play(empty, 'espionage', { target: 1 }).phase).toBe('main'); // nothing to take: still played
  });

  it('CK-046 Encouragement: activate all your knights at no cost', () => {
    const s = blank(581); const p = chain(s, 4); lay(s, 0, p);
    addKnight(s, 0, p[1], 1); addKnight(s, 0, p[2], 2, true); addKnight(s, 0, p[3], 1); addKnight(s, 1, p[4], 3);
    hold(s, 0, 'encouragement'); setHand(s, 0, {});
    const r = play(s, 'encouragement');
    expect(r.ck!.knights.filter(k => k.owner === 0).every(k => k.active)).toBe(true);
    expect(r.ck!.knights.find(k => k.owner === 1)!.active).toBe(false);
    expect(total(r, 0)).toBe(0);
    // activated knights still cannot act this turn
    expect(err(r, { type: 'moveKnight', from: p[1], to: p[0] })).toBe('A knight activated this turn cannot act until next turn');
  });

  it('CK-046 Intrigue: displace an opposing knight next to one of your routes without using a knight of your own', () => {
    const s = blank(591); const p = chain(s, 5); lay(s, 0, p.slice(0, 3)); lay(s, 1, p.slice(2));
    addKnight(s, 1, p[2], 3, true); // sits at the junction of both routes: next to p0's road
    hold(s, 0, 'intrigue', 'intrigue');
    expect(playErr(s, 'intrigue', { vertex: p[4] })).toBe('Pick an opposing knight next to one of your roads');
    const r = play(s, 'intrigue', { vertex: p[2] });
    expect(r.ck!.knights.length).toBe(0);
    expect(r.phase).toBe('displace'); expect(pendingActors(r)).toEqual([1]); expect(r.ck!.displaced!.level).toBe(3); // a mighty knight, although I have none
    const t = must(r, { type: 'moveDisplaced', to: p[3] });
    expect(t.ck!.knights).toEqual([{ owner: 1, vertex: p[3], level: 3, active: true }]); expect(t.phase).toBe('main');
    // a knight with nowhere to go is removed
    const lone = blank(592); const q = chain(lone, 2); lay(lone, 0, [q[0], q[1]]); addKnight(lone, 1, q[1], 2); hold(lone, 0, 'intrigue');
    const rl = play(lone, 'intrigue', { vertex: q[1] }); expect(rl.ck!.knights.length).toBe(0); expect(rl.phase).toBe('main');
  });

  it('CK-046 Taxation: move the robber and take 1 card from each player with a building next to the new hex', () => {
    // (the "only after the first attack" rule is CK-047)
    const s = blank(601); s.ck!.robberActive = true; s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id; hold(s, 0, 'taxation');
    const hex = hexes(s, 'wool')[0];
    bld(s, 1, hex.vertices[0]); bld(s, 1, hex.vertices[2]); bld(s, 2, hex.vertices[4]); setHand(s, 1, { ore: 4 }); setHand(s, 2, {}, { paper: 1 }); setHand(s, 3, { ore: 9 });
    const r = play(s, 'taxation', { hex: hex.id });
    expect(r.robber).toBe(hex.id); expect(total(r, 1)).toBe(3); expect(total(r, 2)).toBe(0); expect(total(r, 0)).toBe(2); expect(total(r, 3)).toBe(9);
    expect(r.players[0].hand.ore + r.players[0].comm.paper).toBe(2);
  });

  it('CK-046 Treason: choose a player; they remove one of their knights, and you may place a free knight of the same or lower strength', () => {
    const s = blank(611); const p = chain(s, 6); lay(s, 0, p.slice(0, 4)); addKnight(s, 1, p[5], 2, true); addKnight(s, 1, p[6], 3);
    hold(s, 0, 'treason');
    expect(playErr(s, 'treason', { target: 2 })).toBe('That player has no knights');
    const r = play(s, 'treason', { target: 1 });
    expect(r.phase).toBe('respond'); expect(r.ck!.queue).toEqual([{ kind: 'treason', player: 1, to: 0 }]); expect(pendingActors(r)).toEqual([1]);
    expect(err(r, { type: 'ckRespond', vertex: p[1] })).toBe('Pick one of your knights');
    const t = must(r, { type: 'ckRespond', vertex: p[6] });
    expect(t.ck!.knights.map(k => k.vertex)).toEqual([p[5]]);
    expect(t.ck!.queue).toEqual([{ kind: 'treasonPlace', player: 0, level: 3, active: false }]); expect(pendingActors(t)).toEqual([0]);
    expect(err(t, { type: 'ckRespond', vertex: p[6] })).toBe('A knight must stand on an empty intersection next to your road'); // not next to p0's roads
    const u = must(t, { type: 'ckRespond', vertex: p[1] });
    expect(u.ck!.knights.find(k => k.owner === 0)).toEqual({ owner: 0, vertex: p[1], level: 3, active: false });
    expect(u.phase).toBe('main');
    // declining the free knight; and a single knight is removed without asking
    expect(must(t, { type: 'ckRespond', vertex: -1 }).ck!.knights.filter(k => k.owner === 0).length).toBe(0);
    const one = blank(612); const q = chain(one, 4); lay(one, 0, q); addKnight(one, 1, q[4], 1); hold(one, 0, 'treason');
    const ro = play(one, 'treason', { target: 1 });
    expect(ro.ck!.knights.filter(k => k.owner === 1).length).toBe(0);
    expect(ro.ck!.queue).toEqual([{ kind: 'treasonPlace', player: 0, level: 1, active: false }]);
  });

  it('CKAUD-TREASON the placed knight copies the removed knight\'s status (active/inactive) and may be of the same OR LOWER strength (CN3087 p.16)', () => {
    const mk = () => { const s = blank(613); const p = chain(s, 6); lay(s, 0, p.slice(0, 4)); addKnight(s, 1, p[5], 2, true); hold(s, 0, 'treason'); return { s, p }; };
    // an active strong knight is removed (only knight, so no choice): the replacement is active
    const { s, p } = mk();
    const r = play(s, 'treason', { target: 1 });
    expect(r.ck!.queue).toEqual([{ kind: 'treasonPlace', player: 0, level: 2, active: true }]);
    expect(err(r, { type: 'ckRespond', vertex: p[1], level: 3 })).toMatch(/stronger|No such/); // never stronger than the removed knight
    const same = must(r, { type: 'ckRespond', vertex: p[1] });
    expect(same.ck!.knights.find(k => k.owner === 0)).toEqual({ owner: 0, vertex: p[1], level: 2, active: true });
    const lower = must(r, { type: 'ckRespond', vertex: p[1], level: 1 });
    expect(lower.ck!.knights.find(k => k.owner === 0)).toEqual({ owner: 0, vertex: p[1], level: 1, active: true });
    // a lower piece can be used when all pieces of the removed strength are already on the board
    const b = mk(); addKnight(b.s, 0, b.p[0], 2); addKnight(b.s, 0, b.p[2], 2);
    const rb = play(b.s, 'treason', { target: 1 });
    expect(rb.ck!.queue[0]).toEqual({ kind: 'treasonPlace', player: 0, level: 2, active: true });
    expect(err(rb, { type: 'ckRespond', vertex: b.p[1], level: 2 })).toMatch(/No such/);
    expect(must(rb, { type: 'ckRespond', vertex: b.p[1], level: 1 }).ck!.knights.find(k => k.vertex === b.p[1])!.level).toBe(1);
  });

  it('CK-046 Wedding: every player with more VPs than you gives you 2 resource/commodity cards of their choice', () => {
    const s = blank(621); const vs = s.board.vertices.filter(x => vertexLand(s.board, x.id)).map(x => x.id);
    bld(s, 1, vs[0], 'city'); bld(s, 2, vs[6]); bld(s, 3, vs[12]); bld(s, 3, vs[18]); hold(s, 0, 'wedding');
    setHand(s, 1, { ore: 3, grain: 2 }, { coin: 1 }); setHand(s, 2, { brick: 1 }); setHand(s, 3, { wool: 5 });
    const r = play(s, 'wedding'); // VPs: p1 2, p2 1, p3 2 vs mine 0
    expect(r.phase).toBe('respond'); expect(r.ck!.queue.map(q => q.player)).toEqual([1, 2, 3]);
    expect(err(r, { type: 'ckRespond', cards: { ore: 1 } })).toBe('Give exactly 2 cards');
    expect(err(r, { type: 'ckRespond', cards: { ore: 4 } })).toBe('Give exactly 2 cards');
    expect(err(r, { type: 'ckRespond', cards: { brick: 2 } })).toBe('You do not hold those cards');
    let t = must(r, { type: 'ckRespond', cards: { coin: 1, grain: 1 } });
    expect(t.players[0].comm.coin).toBe(1); expect(t.players[0].hand.grain).toBe(1);
    expect(t.players[0].hand.brick).toBe(1); expect(total(t, 2)).toBe(0); // player 2 holds only 1 card: gave it automatically
    t = must(t, { type: 'ckRespond', cards: { wool: 2 } });
    expect(t.players[0].hand.wool).toBe(2); expect(t.phase).toBe('main');
    const rich = structuredClone(s); bld(rich, 0, vs[24], 'city'); bld(rich, 0, vs[30], 'city'); // I lead: nobody pays
    const nr = play(rich, 'wedding'); expect(nr.phase).toBe('main'); expect(total(nr, 0)).toBe(0);
  });

  it('CK-046 Sabotage: every player with as many or more VPs than you discards half their hand (rounded down); no robber move follows', () => {
    const s = blank(631); const vs = s.board.vertices.filter(x => vertexLand(s.board, x.id)).map(x => x.id);
    s.ck!.robberActive = true; s.robber = s.board.hexes.find(h => h.terrain === 'desert')!.id;
    bld(s, 0, vs[0]); bld(s, 1, vs[6]); bld(s, 2, vs[12], 'city'); // p0 1 VP; p1 1 VP (equal: discards); p2 2 VP; p3 0 VP
    hold(s, 0, 'sabotage'); setHand(s, 1, { ore: 5, wool: 2 }); setHand(s, 2, { brick: 3 }, { cloth: 2 }); setHand(s, 3, { ore: 9 });
    const r = play(s, 'sabotage');
    expect(r.phase).toBe('discard'); expect(r.discards).toEqual({ 1: 3, 2: 2 }); // floor(7/2), floor(5/2); p3 has fewer VPs
    expect(pendingActors(r).sort()).toEqual([1, 2]);
    let t = must(r, { type: 'discard', player: 1, cards: { ore: 3 } });
    t = must(t, { type: 'discard', player: 2, cards: { cloth: 2 } });
    expect(t.phase).toBe('main'); expect(t.current).toBe(0); expect(t.robber).toBe(s.robber); // robber untouched although it is active
    expect(total(t, 1)).toBe(4); expect(total(t, 2)).toBe(3); expect(total(t, 3)).toBe(9);
    const none = blank(632); hold(none, 0, 'sabotage'); expect(play(none, 'sabotage').phase).toBe('main'); // nobody to hit: no benefit
  });

  it('CK-046 Constitution is a Victory Point card (see CK-042) and sits in the politics deck with every politics card as listed', () => {
    const s = newGame(6, NAMES, { ck: true });
    for (const [c, n] of CK_DECK_LISTS.politics) expect(cardsIn(s, c)).toBe(n);
    for (const [c, n] of CK_DECK_LISTS.trade) expect(cardsIn(s, c)).toBe(n);
    expect(cardsIn(s, 'constitution')).toBe(1); expect(cardsIn(s, 'merchant')).toBe(6);
  });
});

describe('Cities & Knights (CN3087) slice 2b: tied defenders and the decision queue', () => {
  it('CK-017 tied top defenders each draw a progress card from the deck of their choice, starting with the current player', () => {
    const s = blank(701, 4, 'roll'); const vs = s.board.vertices.filter(x => vertexLand(s.board, x.id)).map(x => x.id);
    s.current = 1; bld(s, 0, vs[0], 'city'); bld(s, 1, vs[6], 'city');
    addKnight(s, 0, vs[3], 2, true); addKnight(s, 1, vs[9], 2, true);
    s.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r = rollAs(s, 3, 2, 'ship'); // 2 cities vs strength 4: defenders win; tie 2 vs 2
    expect(r.ck!.defenderTokens).toEqual([0, 0, 0, 0]);
    expect(r.phase).toBe('respond'); expect(r.ck!.queue).toEqual([{ kind: 'draw', player: 1 }, { kind: 'draw', player: 0 }]); // current player (1) first
    expect(pendingActors(r)).toEqual([1]); expect(actorFor(r, { type: 'ckRespond', deck: 'trade' })).toBe(1);
    expect(err(r, { type: 'ckRespond', deck: 'nope' as any })).toBe('Pick a deck');
    expect(err(r, { type: 'endTurn' })).toBe('Cannot end turn now');
    const topTrade = r.ck!.decks.trade[0], topSci = r.ck!.decks.science[0];
    let t = must(r, { type: 'ckRespond', deck: 'trade' });
    expect(pendingActors(t)).toEqual([0]);
    t = must(t, { type: 'ckRespond', deck: 'science' });
    expect(t.phase).toBe('main'); expect(t.ck!.queue).toEqual([]);
    expect(t.ck!.hands[1]).toEqual([topTrade]); expect(t.ck!.hands[0]).toEqual([topSci]);
    expect(decksTotal(t)).toBe(54);
    // the tied draw waits for a pending 7 (discard) to finish, then happens in the same turn
    const seven = structuredClone(s); setHand(seven, 2, { ore: 9 });
    seven.ck!.barbarian = CK_BARBARIAN_TRACK - 1;
    const r7 = rollAs(seven, 3, 4, 'ship');
    expect(r7.phase).toBe('discard');
    const d = must(r7, { type: 'discard', player: 2, cards: { ore: 4 } });
    expect(d.phase).toBe('robber'); // the first attack made the robber active: the 7 moves it first
    expect(d.ck!.queue.length).toBe(2);
    const m = must(d, autoMove(d, () => 0.4)!);
    expect(m.phase).toBe('respond'); expect(m.ck!.queue.map(q => q.kind)).toEqual(['draw', 'draw']);
  });

  it('CK-017 the engine never wedges: autoMove answers every kind of pending decision', () => {
    const s = blank(711); const vs = s.board.vertices.filter(x => vertexLand(s.board, x.id)).map(x => x.id);
    for (const q of [
      { kind: 'draw', player: 2 }, { kind: 'discardCard', player: 2 }, { kind: 'harbor', player: 2, from: 0, give: 'brick' }, { kind: 'wedding', player: 2, to: 0 },
      { kind: 'treason', player: 2, to: 0 }, { kind: 'treasonPlace', player: 0, level: 1, active: false }, { kind: 'guild', player: 0, target: 2 }, { kind: 'spy', player: 0, target: 2 },
    ] as any[]) {
      const t = structuredClone(s); setHand(t, 0, { brick: 2 }); setHand(t, 2, { ore: 3, wool: 1 }, { coin: 2 }); hold(t, 2, 'mining', 'crane', 'merchant', 'smithing', 'irrigation');
      addKnight(t, 2, vs[4], 1); addKnight(t, 2, vs[8], 2);
      t.ck!.queue = [q]; t.phase = 'respond';
      const a = autoMove(t, () => 0.3); expect(a, q.kind).not.toBeNull();
      expect(err(t, a!), q.kind).toBeNull();
    }
  });
});

describe('Cities & Knights (CN3087) slice 2b: bots and the legal generator', () => {
  it('CK-PROG-LEGAL every generated legal action is accepted by the engine (progress cards in hand, pending decisions, sampled over bot games)', () => {
    let checked = 0, plays = 0, responds = 0;
    for (let seed = 1; seed <= 6; seed++) {
      let s = newGame(seed, NAMES, { ck: true }); const lv: Record<number, BotLevel> = { 0: 'smart', 1: 'greedy', 2: 'smart', 3: 'random' }; const rnd = botRng(seed * 31 + 5);
      for (let i = 0; i < 3500 && s.phase !== 'over'; i++) {
        for (const p of pendingActors(s)) for (const a of legalActions(s, p)) {
          if (checked % 5 === 0 || a.type === 'playProgress' || a.type === 'ckRespond') { const r = apply(s, a); expect(r.ok, `${a.type} ${JSON.stringify(a)}: ${r.ok ? '' : r.error}`).toBe(true); }
          checked++; if (a.type === 'playProgress') plays++; if (a.type === 'ckRespond') responds++;
        }
        const st = nextBotStep(s, lv, rnd); if (!st) break;
        s = must(s, st.action);
      }
    }
    expect(plays).toBeGreaterThan(50); expect(responds).toBeGreaterThan(10);
  });

  it('CK-PROG-SIM seeded C&K bot games with progress cards: 0 illegal moves, 0 stalls, 0 fallbacks; all 54 cards accounted for; cards actually get played', () => {
    const mixes: BotLevel[][] = [['smart', 'smart', 'smart', 'smart'], ['smart', 'greedy', 'smart'], ['greedy', 'smart', 'greedy', 'smart'], ['smart', 'smart', 'random', 'greedy']];
    let played = 0, vpCards = 0, wins = 0; const bad: string[] = [];
    for (let seed = 1; seed <= 24; seed++) {
      const r = playGame(900 + seed, mixes[seed % mixes.length], { ck: true });
      if (r.illegal || r.fallbacks) bad.push(`seed ${900 + seed}: illegal ${r.illegal} fallbacks ${r.fallbacks}`);
      expect(decksTotal(r.state)).toBe(54);
      played += r.state.ck!.played; vpCards += r.state.ck!.vpCards.reduce((n, h) => n + h.length, 0); if (!r.capped) wins++;
    }
    expect(bad).toEqual([]);
    expect(played).toBeGreaterThan(40); expect(vpCards).toBeGreaterThan(0); expect(wins).toBeGreaterThan(12);
  });

  it('CK-PROG-FUZZ uniformly random legal actions (incl. every progress card and decision) never get rejected and keep every card accounted for', () => {
    const seen = new Set<string>(); let n = 0;
    for (let seed = 1; seed <= 6; seed++) {
      let s = newGame(seed + 40, NAMES.slice(0, 3 + (seed % 2)), { ck: true }); const rnd = botRng(seed * 977);
      for (let i = 0; i < 4000 && s.phase !== 'over'; i++) {
        const p = pendingActors(s)[0]; const legal = legalActions(s, p);
        expect(legal.length).toBeGreaterThan(0);
        const a = legal[Math.floor(rnd() * legal.length)];
        if (a.type === 'playProgress') seen.add(a.card);
        const r = apply(s, a); expect(r.ok, `${a.type}: ${r.ok ? '' : r.error}`).toBe(true); if (!r.ok) break;
        s = r.state; n++;
        if (i % 200 === 0) expect(decksTotal(s)).toBe(54);
      }
    }
    expect(n).toBeGreaterThan(5000);
    expect(seen.size).toBeGreaterThanOrEqual(10); // the fuzzer reaches many different cards
  });
});

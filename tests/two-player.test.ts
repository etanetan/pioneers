/**
 * 2-player variant tests (docs/rules/2p.md): base game only, modelled on colonist.io ranked 1v1 —
 * 15 VP to win by default, 9-card 7-discard limit, Friendly Robber (players openly showing <= 2 VP are protected).
 * Title prefix 2P-* (not part of the generated CN3081 checklist; see docs/rules/2p.md for the mapping).
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, autoMove, actorFor, GameState, Action, Hand, RESOURCES, setupPlayer, legalSettlement,
  publicVP, totalVP, count, roadCount, robberHexes, robberVictimsAt, robberProtected, discardLimit, tradeRatio, edgeLand,
  SF_SCENARIOS, SCENARIOS, CK_LOBBY_SCENARIOS, ckVpTarget, ScenarioId,
} from '../src/engine';
import { playGame } from '../src/bots/sim';
import { BotLevel, botRng, legalActions, nextBotStep, pendingActors } from '../src/bots';
import { Store } from '../server/db';
import { FAST_PACE, Hub, cleanSettings, minPlayers } from '../server/hub';
import { MemoryBackend } from '../server/memory-backend';
import { createRoomOp, roomOp } from '../server/room-service';

const NAMES = ['A', 'B'];
const L: BotLevel[] = ['random', 'greedy', 'smart'];
function must(s: GameState, a: Action): GameState { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; }
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const setHand = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) s.players[p].hand[r] = h[r] ?? 0; };
const bld = (s: GameState, p: number, v: number, kind: 'settlement' | 'city' = 'settlement') => { s.buildings[v] = { owner: p, kind }; };
const other = (s: GameState, e: number, v: number) => { const ed = s.board.edges[e]; return ed.a === v ? ed.b : ed.a; };
const totalHand = (s: GameState, p: number) => Object.values(s.players[p].hand).reduce((a, b) => a + b, 0);

/** 2p game dropped straight into the main phase of player 0's turn; empty board, empty hands, full bank. */
function blank(opts: { vpTarget?: number } = {}, seed = 5): GameState {
  const s = newGame(seed, NAMES, opts);
  s.phase = 'main'; s.current = 0; s.turn = 1; s.setup = { index: 4, step: 'settlement', lastVertex: null };
  return s;
}
const rollUntil = (s: GameState, pred: (d: number) => boolean): GameState => {
  for (let i = 0; i < 20000; i++) {
    const c = structuredClone(s); c.rng = (c.rng + i * 977) >>> 0;
    const r = apply(c, { type: 'roll' });
    if (r.ok && pred(r.state.dice![0] + r.state.dice![1])) return c;
  }
  throw new Error('no roll found');
};
const rollTotal = (s: GameState, n: number): GameState => { s.phase = 'roll'; return must(rollUntil(s, d => d === n), { type: 'roll' }); };
/** n pairwise non-adjacent vertices. */
function spots(s: GameState, n: number): number[] {
  const out: number[] = [];
  for (const v of s.board.vertices) if (out.length < n && !out.some(o => o === v.id || s.board.vertices[o].neighbors.includes(v.id))) out.push(v.id);
  return out;
}
function findPath(s: GameState, n: number) {
  for (const start of s.board.vertices) {
    const edges: number[] = []; const seen = new Set([start.id]);
    const go = (v: number): boolean => {
      if (edges.length === n) return true;
      for (const e of s.board.vertices[v].edges) {
        const w = other(s, e, v);
        if (!edgeLand(s.board, e) || s.roads[e] !== null || seen.has(w)) continue;
        edges.push(e); seen.add(w);
        if (go(w)) return true;
        edges.pop(); seen.delete(w);
      }
      return false;
    };
    if (go(start.id)) return edges;
  }
  throw new Error('no path');
}

describe('2P setup', () => {
  it('2P-SETUP-01 2-player game defaults to 15 VP, has 2 seats and 2-player constants', () => {
    const s = newGame(3, NAMES);
    expect(s.players.length).toBe(2);
    expect(s.vpTarget).toBe(15);
    expect(newGame(3, ['A', 'B', 'C']).vpTarget).toBe(10); // 3-4p unchanged
    expect(discardLimit(s)).toBe(9); expect(discardLimit(newGame(3, ['A', 'B', 'C']))).toBe(7);
    expect(newGame(3, NAMES, { vpTarget: 12 }).vpTarget).toBe(12);
  });
  it('2P-SETUP-02 snake order for 2: A, B, B, A; each places 2 settlements + 2 roads; second settlement pays out', () => {
    let s = newGame(3, NAMES);
    const order: number[] = []; const deltas: { idx: number; p: number; before: Hand; after: Hand; v: number }[] = [];
    while (s.phase === 'setup') {
      const p = setupPlayer(s); order.push(p);
      const v = s.board.vertices.find(v => legalSettlement(s, p, v.id, false))!;
      const before = { ...s.players[p].hand };
      const idx = s.setup.index;
      s = must(s, { type: 'placeSettlement', vertex: v.id });
      deltas.push({ idx, p, before, after: structuredClone(s.players[p].hand), v: v.id });
      s = must(s, { type: 'placeRoad', edge: s.board.vertices[v.id].edges.find(e => s.roads[e] === null)! });
    }
    expect(order).toEqual([0, 1, 1, 0]);
    for (let p = 0; p < 2; p++) { expect(count(s, p, 'settlement')).toBe(2); expect(roadCount(s, p)).toBe(2); }
    expect(s.phase).toBe('roll'); expect(s.current).toBe(0);
    for (const d of deltas) {
      const gained = RESOURCES.reduce((n, r) => n + d.after[r] - d.before[r], 0);
      if (d.idx < 2) expect(gained).toBe(0);
      else expect(gained).toBeGreaterThan(0);
    }
    for (const r of RESOURCES) expect(s.bank[r] + s.players.reduce((n, p) => n + p.hand[r], 0)).toBe(19);
  });
  it('2P-SETUP-03 2-player Seafarers is allowed (house rule); C&K only on the CK scenarios; 1 or 7 players rejected', () => {
    expect(newGame(1, ['A', 'B'], { scenario: 'newShores' }).players.length).toBe(2);
    expect(newGame(1, ['A', 'B'], { scenario: 'newShores', ck: true }).ck).not.toBeNull();
    expect(() => newGame(1, ['A', 'B'], { scenario: 'tribe', ck: true })).toThrow();
    expect(() => newGame(1, ['A'])).toThrow();
    expect(() => newGame(1, ['A', 'B', 'C', 'D', 'E', 'F', 'G'])).toThrow();
  });
});

describe('2P trading', () => {
  it('2P-TRADE-01 bank 4:1, 3:1 harbor and 2:1 harbor trades work with 2 players', () => {
    let s = blank();
    setHand(s, 0, { brick: 4 });
    s.bank.ore = 19;
    s = must(s, { type: 'bankTrade', give: 'brick', get: 'ore' });
    expect(s.players[0].hand.brick).toBe(0); expect(s.players[0].hand.ore).toBe(1);
    expect(s.bank.brick).toBe(23); expect(s.bank.ore).toBe(18);

    s = blank();
    const anyH = s.board.harbors.find(h => h.type === 'any')!;
    bld(s, 0, s.board.edges[anyH.edge].a);
    expect(tradeRatio(s, 0, 'brick')).toBe(3);
    setHand(s, 0, { brick: 3 });
    s = must(s, { type: 'bankTrade', give: 'brick', get: 'ore' });
    expect(s.players[0].hand.ore).toBe(1);

    s = blank();
    const spec = s.board.harbors.find(h => h.type === 'lumber')!;
    bld(s, 1, s.board.edges[spec.edge].a);
    expect(tradeRatio(s, 1, 'lumber')).toBe(2);
    expect(tradeRatio(s, 0, 'lumber')).toBe(4);
    s.phase = 'main'; s.current = 1;
    setHand(s, 1, { lumber: 2 });
    s = must(s, { type: 'bankTrade', give: 'lumber', get: 'ore' });
    expect(s.players[1].hand.ore).toBe(1); expect(s.players[1].hand.lumber).toBe(0);
  });
  it('2P-TRADE-02 player trade between the two: propose -> accept -> confirm; counter flow', () => {
    let s = blank();
    setHand(s, 0, { brick: 2 }); setHand(s, 1, { wool: 2 });
    s = must(s, { type: 'proposeTrade', give: { brick: 1 }, get: { wool: 1 } });
    expect(s.trade!.to).toEqual([1]);
    s = must(s, { type: 'respondTrade', player: 1, response: 'accept' });
    s = must(s, { type: 'confirmTrade', with: 1 });
    expect(s.trade).toBeNull();
    expect(s.players[0].hand).toMatchObject({ brick: 1, wool: 1 });
    expect(s.players[1].hand).toMatchObject({ brick: 1, wool: 1 });

    // counter: proposer offers 1 brick for 1 wool, responder counters 1 brick for 2 wool
    s = blank(); setHand(s, 0, { brick: 1 }); setHand(s, 1, { wool: 2 });
    s = must(s, { type: 'proposeTrade', give: { brick: 1 }, get: { wool: 1 } });
    s = must(s, { type: 'respondTrade', player: 1, response: 'counter', give: { brick: 1 }, get: { wool: 2 } });
    s = must(s, { type: 'confirmTrade', with: 1 });
    expect(s.players[0].hand).toMatchObject({ brick: 0, wool: 2 });
    expect(s.players[1].hand).toMatchObject({ brick: 1, wool: 0 });
  });
  it('2P-TRADE-03 cannot trade with yourself or a nonexistent seat; atomic playerTrade between the two works', () => {
    let s = blank(); setHand(s, 0, { brick: 1 }); setHand(s, 1, { wool: 1 });
    expect(err(s, { type: 'proposeTrade', give: { brick: 1 }, get: { wool: 1 }, to: [0] })).not.toBeNull();
    expect(err(s, { type: 'playerTrade', with: 0, give: { brick: 1 }, get: { wool: 1 } })).not.toBeNull();
    expect(err(s, { type: 'playerTrade', with: 2, give: { brick: 1 }, get: { wool: 1 } })).not.toBeNull();
    s = must(s, { type: 'playerTrade', with: 1, give: { brick: 1 }, get: { wool: 1 } });
    expect(s.players[0].hand.wool).toBe(1); expect(s.players[1].hand.brick).toBe(1);
  });
});

describe('2P Friendly Robber', () => {
  const hexWithP1 = (s: GameState) => s.board.hexes.find(h => h.number && h.terrain !== 'desert' && h.terrain !== 'sea' && h.terrain !== 'fog')!;
  it('2P-ROB-01 protected opponent (<=2 public VP): their hex cannot host the robber and they cannot be robbed', () => {
    let s = blank(); const h = hexWithP1(s); const v = h.vertices[0];
    bld(s, 1, v); // 1 VP -> protected
    setHand(s, 1, { wool: 3 });
    expect(publicVP(s, 1)).toBe(1); expect(robberProtected(s, 1)).toBe(true); expect(robberProtected(s, 0)).toBe(true);
    expect(robberHexes(s)).not.toContain(h.id);
    expect(robberVictimsAt(s, h.id, 0)).toEqual([]);
    s.phase = 'robber'; s.afterRobber = 'main'; s.current = 0;
    expect(err(s, { type: 'moveRobber', hex: h.id, victim: 1 })).not.toBeNull();
    expect(err(s, { type: 'moveRobber', hex: h.id })).not.toBeNull();
    // another hex is fine
    const h2 = s.board.hexes.find(x => x.id !== s.robber && x.id !== h.id && robberHexes(s).includes(x.id))!;
    s = must(s, { type: 'moveRobber', hex: h2.id });
    expect(s.robber).toBe(h2.id);
  });
  it('2P-ROB-02 once the opponent openly shows 3+ VP they can be blocked and robbed', () => {
    let s = blank(); const hh = hexWithP1(s);
    // city (2) on hh + settlement (1) elsewhere -> 3 public VP
    const vOther = s.board.vertices.find(v => !hh.vertices.includes(v.id))!.id;
    bld(s, 1, hh.vertices[0], 'city'); bld(s, 1, vOther);
    expect(publicVP(s, 1)).toBe(3); expect(robberProtected(s, 1)).toBe(false);
    setHand(s, 1, { wool: 2 });
    expect(robberHexes(s)).toContain(hh.id);
    expect(robberVictimsAt(s, hh.id, 0)).toEqual([1]);
    s.phase = 'robber'; s.afterRobber = 'main'; s.current = 0;
    s = must(s, { type: 'moveRobber', hex: hh.id, victim: 1 });
    expect(s.robber).toBe(hh.id);
    expect(s.players[1].hand.wool).toBe(1); expect(s.players[0].hand.wool).toBe(1);
  });
  it('2P-ROB-03 protected players are not blocked by the robber; unprotected players are', () => {
    let s = blank(); const h = hexWithP1(s); const terrain = h.terrain as Exclude<typeof h.terrain, 'desert' | 'sea' | 'fog' | 'gold'>;
    bld(s, 1, h.vertices[0]); // 1 VP protected
    s.robber = h.id; setHand(s, 0, {}); setHand(s, 1, {});
    s = rollTotal(s, h.number!);
    expect(s.players[1].hand[terrain]).toBe(1); // not blocked while protected

    s = blank(); const h2 = hexWithP1(s); const t2 = h2.terrain as typeof terrain;
    bld(s, 1, h2.vertices[0], 'city'); bld(s, 1, s.board.vertices.find(v => !h2.vertices.includes(v.id))!.id); // 3 VP -> unprotected
    s.robber = h2.id; setHand(s, 0, {}); setHand(s, 1, {});
    s = rollTotal(s, h2.number!);
    expect(s.players[1].hand[t2]).toBe(0); // blocked
  });
  it('2P-ROB-04 own buildings are not protected on the robber hex (self-blocking allowed); 3-4p has no Friendly Robber', () => {
    let s = blank(); const h = hexWithP1(s);
    bld(s, 0, h.vertices[0]);
    expect(robberHexes(s)).toContain(h.id); // own hex is a legal robber destination
    const three = newGame(3, ['A', 'B', 'C']);
    three.phase = 'main'; three.current = 0; bld(three, 1, h.vertices[0]);
    expect(robberProtected(three, 1)).toBe(false);
    expect(robberHexes(three)).toContain(h.id);
  });
});

describe('2P 7 and discards', () => {
  it('2P-SEVEN-01 9-card limit: 9 cards no discard, 10 cards discard 5; 3-4p still discards above 7', () => {
    let s = blank(); setHand(s, 0, { brick: 9 });
    let r = must(rollUntil(s.phase === 'main' ? { ...s, phase: 'roll' as const } : s, d => d === 7), { type: 'roll' });
    expect(r.phase).toBe('robber'); expect(r.discards).toEqual({});

    s = blank(); setHand(s, 0, { brick: 5, lumber: 5 });
    r = must(rollUntil({ ...s, phase: 'roll' }, d => d === 7), { type: 'roll' });
    expect(r.phase).toBe('discard'); expect(r.discards).toEqual({ 0: 5 });
    s = must(r, { type: 'discard', player: 0, cards: { brick: 3, lumber: 2 } });
    expect(s.phase).toBe('robber'); expect(totalHand(s, 0)).toBe(5);
  });
});

describe('2P robber, dev cards, longest road, largest army and winning', () => {
  it('2P-PLAY-01 roads/robber/steal flow and a Knight taking Largest Army at 3 works in 2p', () => {
    let s = blank(); const path = findPath(s, 5);
    for (const e of path.slice(0, 4)) s.roads[e] = 0;
    setHand(s, 0, { brick: 1, lumber: 1 });
    s = must(s, { type: 'placeRoad', edge: path[4] });
    expect(s.longestRoad.holder).toBe(0); expect(publicVP(s, 0)).toBe(2);

    s = blank();
    s.players[0].knightsPlayed = 2; s.players[0].dev.knight = 1;
    s = must(s, { type: 'playKnight' });
    expect(s.players[0].knightsPlayed).toBe(3);
    expect(s.largestArmy.holder).toBe(0); expect(publicVP(s, 0)).toBe(2);
    expect(s.phase).toBe('robber');
  });
  it('2P-PLAY-02 dev card bought this turn cannot be played until next turn; then playable', () => {
    let s = blank(); s.devDeck.push('knight'); setHand(s, 0, { ore: 1, wool: 1, grain: 1 }); s.bank.ore = 18; s.bank.wool = 18; s.bank.grain = 18;
    s = must(s, { type: 'buyDev' });
    expect(s.players[0].newDev.knight).toBe(1);
    expect(err(s, { type: 'playKnight' })).not.toBeNull();
    s = must(s, { type: 'endTurn' }); // to player 1
    expect(s.current).toBe(1);
    s = must(rollUntil({ ...s, phase: 'roll' }, d => d !== 7), { type: 'roll' }); // player 1 rolls a non-7
    s = must(s, { type: 'endTurn' }); // back to player 0, before their roll
    expect(s.current).toBe(0); expect(s.phase).toBe('roll'); expect(s.players[0].dev.knight).toBe(1);
    s = must(s, { type: 'playKnight' });
    expect(s.players[0].knightsPlayed).toBe(1); expect(s.phase).toBe('robber');
  });
  it('2P-WIN-01 15 VP on your own turn wins; a 2p game with a custom lower target wins at that target', () => {
    // 15 VP from buildings (4 cities + 5 settlements = 13) + 2 VP dev cards; road building triggers the win check
    const build = (opts: { vpTarget?: number }, vpCards = 2) => {
      const s = blank(opts);
      for (let v = 0; v < 4; v++) bld(s, 0, v, 'city');
      for (let v = 4; v < 9; v++) bld(s, 0, v);
      s.players[0].dev.victoryPoint = vpCards;
      setHand(s, 0, { brick: 1, lumber: 1 });
      return s;
    };
    let s = build({}); expect(s.vpTarget).toBe(15); expect(totalVP(s, 0)).toBe(15);
    const e = s.board.vertices[0].edges.find(e => edgeLand(s.board, e) && s.roads[e] === null)!;
    s = must(s, { type: 'placeRoad', edge: e });
    expect(s.phase).toBe('over'); expect(s.winner).toBe(0);

    // 14 VP (4 cities + 5 settlements + 1 VP card) does not win at 15
    s = build({}, 1);
    expect(totalVP(s, 0)).toBe(14);
    const e2 = s.board.vertices[0].edges.find(e => edgeLand(s.board, e) && s.roads[e] === null)!;
    s = must(s, { type: 'placeRoad', edge: e2 });
    expect(s.phase).toBe('main'); expect(s.winner).toBeNull();

    // custom target respected
    s = blank({ vpTarget: 8 });
    for (let v = 0; v < 3; v++) bld(s, 0, v, 'city'); // 6
    bld(s, 0, 3); bld(s, 0, 4); // 8
    setHand(s, 0, { brick: 1, lumber: 1 });
    const e3 = s.board.vertices[0].edges.find(e => edgeLand(s.board, e) && s.roads[e] === null)!;
    s = must(s, { type: 'placeRoad', edge: e3 });
    expect(s.phase).toBe('over'); expect(s.winner).toBe(0);
  });
});

describe('2p bots', () => {
  it('2P-BOT-01 every generated legal action is accepted by the engine (sampled 2p games)', () => {
    let checked = 0;
    for (const seed of [11, 12, 13, 14]) {
      const levels: BotLevel[] = [L[seed % 3], 'smart'];
      let s = newGame(seed, ['p0', 'p1']);
      const lv: Record<number, BotLevel> = { 0: levels[0], 1: levels[1] };
      const rnd = botRng(seed);
      for (let n = 0; n < 4000 && s.phase !== 'over'; n++) {
        if (n % 5 === 0) for (const p of pendingActors(s)) for (const a of legalActions(s, p)) {
          const r = apply(s, a);
          expect(r.ok, `seed ${seed} phase ${s.phase} ${JSON.stringify(a)} ${r.ok ? '' : r.error}`).toBe(true);
          checked++;
        }
        const st = nextBotStep(s, lv, rnd)!; expect(st).not.toBeNull();
        const r = apply(s, st.action); expect(r.ok).toBe(true); if (r.ok) s = r.state;
      }
    }
    expect(checked).toBeGreaterThan(800);
  });
  for (const level of L) {
    it(`2P-BOT-02 ${level}: 20 seeded 2-player games finish with 0 illegal moves and 0 fallbacks`, () => {
      let illegal = 0, fallbacks = 0, capped = 0;
      for (let g = 0; g < 20; g++) {
        const r = playGame(100 + g, [level, level], { maxTurns: 400 });
        illegal += r.illegal; fallbacks += r.fallbacks; if (r.capped) capped++;
        if (!r.capped) expect(r.winner).not.toBeNull();
      }
      expect(illegal).toBe(0); expect(fallbacks).toBe(0);
      if (level === 'random') expect(capped).toBeLessThanOrEqual(5); // random bots don't aim for 15 VP
      else expect(capped).toBe(0);
    });
  }
  it('2P-BOT-03 smart vs smart 2p: finishes at >= VP target with conserved cards and Friendly Robber respected', () => {
    let finished = 0;
    for (let g = 0; g < 10; g++) {
      const r = playGame(300 + g, ['smart', 'smart'], { maxTurns: 400 });
      expect(r.illegal).toBe(0); expect(r.fallbacks).toBe(0);
      if (!r.capped) {
        finished++;
        expect(r.state.phase).toBe('over'); expect(r.winner).not.toBeNull();
        expect(totalVP(r.state, r.winner!)).toBeGreaterThanOrEqual(15);
        for (const res of RESOURCES) expect(r.state.bank[res] + r.state.players.reduce((a, p) => a + p.hand[res], 0)).toBe(19);
      }
    }
    expect(finished).toBeGreaterThanOrEqual(8);
  });
  it('2P-BOT-04 smart bot picks a Friendly-Robber-legal hex even before the opponent has 3 VP', () => {
    let s = blank(); const h = s.board.hexes.find(x => x.number && x.terrain !== 'desert')!;
    bld(s, 1, h.vertices[0]); // 1 VP protected
    s.robber = s.board.hexes.find(x => x.terrain === 'desert')!.id;
    s.phase = 'robber'; s.afterRobber = 'main'; s.current = 0; s.turn = 2;
    const a = nextBotStep(s, { 0: 'smart' })!;
    expect(a.action.type).toBe('moveRobber');
    expect(apply(s, a.action).ok).toBe(true);
    expect((a.action as Extract<Action, { type: 'moveRobber' }>).hex).not.toBe(h.id);
  });
  it('2P-BOT-05 bot answers a human trade offer in 2p (only one other player)', () => {
    let s = blank();
    const lv = { 1: 'smart' } as Record<number, BotLevel>;
    setHand(s, 0, { brick: 2 }); setHand(s, 1, { wool: 2 });
    s = must(s, { type: 'proposeTrade', give: { brick: 1 }, get: { wool: 1 } });
    const st = nextBotStep(s, lv)!;
    expect(st.action.type).toBe('respondTrade');
    const r = apply(s, st.action); expect(r.ok).toBe(true);
    expect(nextBotStep(r.ok ? r.state : s, lv)).toBeNull(); // answered; human decides
  });
});

describe('2p hub + room service', () => {
  it('2P-HUB-01 cleanSettings: 2 seats accepted, bots clamp to 1, scenario kept, default VP 15', () => {
    expect(minPlayers(2)).toBe(2); expect(minPlayers(3)).toBe(3); expect(minPlayers(4)).toBe(3);
    const s = cleanSettings({ maxPlayers: 2, scenario: 'fourIslands', bots: 3 });
    expect(s.maxPlayers).toBe(2); expect(s.scenario).toBe('fourIslands'); expect(s.bots).toBe(1); expect(s.vpTarget).toBe(15);
    expect(cleanSettings({ maxPlayers: 2, vpTarget: 12 }).vpTarget).toBe(12);
    expect(cleanSettings({ maxPlayers: 3 }, s).vpTarget).toBe(10);
    expect(cleanSettings({ maxPlayers: 4, vpTarget: 10, bots: 3 })).toMatchObject({ maxPlayers: 4, vpTarget: 10, bots: 3 });
    expect(cleanSettings({ maxPlayers: 3, vpTarget: 8, bots: 2 })).toMatchObject({ maxPlayers: 3, vpTarget: 8, bots: 2 });
  });
  it('2P-HUB-02 room needs 2 seats to start; 1 human + 1 bot starts; 3rd human is rejected', () => {
    const store = new Store(':memory:'); const hub = new Hub(store, Date.now, FAST_PACE);
    const host = store.createGuest('Hugh'); const g = store.createGuest('Gina');
    const room = hub.create(host, { maxPlayers: 2 });
    expect(room.settings).toMatchObject({ maxPlayers: 2, scenario: 'base', vpTarget: 15, bots: 0 });
    expect(hub.start(room, host, 7)).toMatch(/Need 2 players/);
    expect(hub.setSettings(room, host, { maxPlayers: 2, bots: 1 })).toBeNull();
    expect(hub.start(room, host, 7)).toBeNull();
    expect(room.status).toBe('playing');
    expect(room.state!.players.length).toBe(2);
    expect(room.seats[1].bot).toBe('smart');
    const room2 = hub.create(host, { maxPlayers: 2 });
    expect(typeof hub.join(room2.code, g)).toBe('object');
    expect(hub.join(room2.code, store.createGuest('Third'))).toBe('Game is full');
    expect(hub.start(room2, host, 8)).toBeNull();
    expect(room2.state!.players.length).toBe(2);
  });
  it('2P-HUB-03 human + smart bot 2p game plays to completion (0 stalls, 0 illegal)', () => {
    const store = new Store(':memory:'); const hub = new Hub(store, Date.now, FAST_PACE);
    const host = store.createGuest('Hugh');
    const room = hub.create(host, { maxPlayers: 2, bots: 1, botLevel: 'smart' });
    expect(hub.start(room, host, 42)).toBeNull();
    let guard = 0;
    while (room.status === 'playing' && guard++ < 20000) {
      const s = room.state!;
      if (hub.botStep(room)) continue;
      const t = s.trade; // bot offer waiting on the human seat: decline it like a human would
      if (t && t.to.includes(0) && !t.responses[0]) { expect(hub.act(room, host, { type: 'respondTrade', player: 0, response: 'reject' })).toBeNull(); continue; }
      const a = autoMove(s); expect(a).not.toBeNull();
      expect(actorFor(s, a!)).toBe(0);
      expect(hub.act(room, host, a!)).toBeNull();
    }
    expect(room.status).toBe('over');
    expect(room.state!.winner).not.toBeNull();
    expect(totalVP(room.state!, room.state!.winner!)).toBeGreaterThanOrEqual(15);
  });
  it('2P-API-01 create 2p room via room-service: needs 2 seats if no bot, 1 human + 1 bot starts, hidden hands, bot advances', async () => {
    const b = new MemoryBackend();
    const host = await b.createGuest('Host2P'); const token = await b.newSession(host);
    const created = await createRoomOp(b, host, { maxPlayers: 2, isPublic: true });
    const code = created.body.code as string;
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
    const { json } = await b.getRoomWithSeen(code);
    const saved = JSON.parse(json!);
    expect(saved.settings).toMatchObject({ maxPlayers: 2, scenario: 'base', vpTarget: 15, bots: 0 });
    expect((await roomOp(b, code, host, { t: 'start' })).body.error).toMatch(/Need 2 players/);
    // add a bot, start
    expect((await roomOp(b, code, host, { t: 'settings', settings: { maxPlayers: 2, bots: 1, botLevel: 'smart' } })).body.error).toBeUndefined();
    const started = await roomOp(b, code, host, { t: 'start' });
    expect(started.body.error).toBeUndefined();
    expect(started.body.room.status).toBe('playing');
    expect(started.body.room.game.players.map((p: any) => p.id)).toEqual([0, 1]);
    expect(started.body.room.game.players[1].hand).toBeUndefined(); // hidden opponent hand
    expect(started.body.room.game.vpTarget).toBe(15);
    expect(started.body.room.settings.maxPlayers).toBe(2);
    // play a few human moves; bots move via roomOp polls
    let steps = 0;
    for (let i = 0; i < 200 && steps < 30; i++) {
      const { state } = JSON.parse((await b.getRoomWithSeen(code)).json!);
      if (state.phase === 'over') break;
      if (state.phase === 'discard') {
        if (Object.keys(state.discards).map(Number).includes(0)) {
          const hand: Hand = { ...state.players[0].hand }; const cards: Partial<Hand> = {};
          // discard the first available resources up to the owed count
          let owed = state.discards[0];
          for (const r of RESOURCES) { const take = Math.min(hand[r], owed); if (take > 0) { cards[r] = take; hand[r] -= take; owed -= take; } }
          const r = await roomOp(b, code, host, { t: 'action', action: { type: 'discard', player: 0, cards } });
          expect(r.body.error).toBeUndefined();
        } else {
          await roomOp(b, code, host, null); // let the bot discard
        }
        steps++; continue;
      }
      if (actorFor(state, { type: 'roll' }) === 0) {
        const a = autoMove(state)!;
        const r = await roomOp(b, code, host, { t: 'action', action: a });
        expect(r.body.error).toBeUndefined();
      } else {
        await roomOp(b, code, host, null); // let the bot advance
      }
      steps++;
    }
    expect(steps).toBeGreaterThan(5);
  });
});

describe('2-player Seafarers (house rule, docs/rules/seafarers.md s.6, ck.md s.14)', () => {
  const SC = SF_SCENARIOS;
  it('2P-SF-01 every scenario builds for 2 players with the 3-player map, scenario VP, 7-card limit and no Friendly Robber', () => {
    for (const sc of SC) {
      const s2 = newGame(5, ['A', 'B'], { scenario: sc }); const s3 = newGame(5, ['A', 'B', 'C'], { scenario: sc });
      expect(s2.players.length).toBe(2);
      expect(s2.board.hexes.length).toBe(s3.board.hexes.length);
      expect(s2.vpTarget).toBe(SCENARIOS[sc as Exclude<ScenarioId, 'base'>].vp);
      expect(discardLimit(s2)).toBe(7);
      expect(robberProtected(s2, 0)).toBe(false); expect(robberProtected(s2, 1)).toBe(false);
    }
  });
  it('2P-SF-02 2-player Seafarers + C&K: allowed for the CK scenarios, scenario VP + 2, 7-card limit', () => {
    for (const sc of CK_LOBBY_SCENARIOS) {
      const s = newGame(5, ['A', 'B'], { scenario: sc, ck: true });
      expect(s.vpTarget).toBe(ckVpTarget(sc)); expect(discardLimit(s)).toBe(7); expect(robberProtected(s, 0)).toBe(false);
    }
    expect(() => newGame(1, ['A', 'B'], { scenario: 'cloth', ck: true })).toThrow();
    expect(discardLimit(newGame(5, ['A', 'B']))).toBe(9); // plain base 2p keeps the 9-card rule
  });
  it('2P-SF-04 2-player Seafarers bot games finish with 0 illegal moves / stalls (with and without C&K)', () => {
    for (const [sc, ck] of [['newShores', false], ['desert', false], ['newShores', true], ['desert', true], ['pirates', false]] as [ScenarioId, boolean][]) {
      const r = playGame(11, ['smart', 'smart'], { scenario: sc, ck, maxTurns: 400 });
      expect(r.illegal).toBe(0); expect(r.fallbacks).toBe(0); expect(r.capped).toBe(false); expect(r.winner).not.toBeNull();
    }
  });
  it('2P-SF-03 cleanSettings keeps scenario + C&K for 2 seats and forces the combo VP', () => {
    expect(cleanSettings({ maxPlayers: 2, scenario: 'newShores' })).toMatchObject({ maxPlayers: 2, scenario: 'newShores' });
    expect(cleanSettings({ maxPlayers: 2, scenario: 'desert', ck: true })).toMatchObject({ scenario: 'desert', ck: true, vpTarget: ckVpTarget('desert') });
    expect(cleanSettings({ maxPlayers: 2, scenario: 'fogIslands', ck: true }).ck).toBe(false);
  });
});

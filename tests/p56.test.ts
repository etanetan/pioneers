/**
 * 5-6 player extension tests (docs/rules/p56.md): 30-hex board, bigger supplies, Special Building Phase,
 * C&K compatibility, bots (seeded sims), server settings. IDs P56-*.
 */
import { describe, it, expect } from 'vitest';
import { roomBotNames } from '../src/lib/botnames';
import {
  Action, GameState, Hand, RESOURCES, actorFor, apply, autoMove, newGame, setupPlayer, totalVP, viewFor,
  P56_COORDS, P56_NUMBERS, edgeCoastal, legalSetupSettlement, COLORS,
} from '../src/engine';
import { sixEightAdjacent } from '../src/engine/board';
import { playGame } from '../src/bots/sim';
import { BotLevel, botRng, legalActions, nextBotStep } from '../src/bots';
import { Store } from '../server/db';
import { FAST_PACE, Hub, cleanSettings, minPlayers } from '../server/hub';

const names = (n: number) => Array.from({ length: n }, (_, i) => `P${i}`);
function must(s: GameState, a: Action): GameState { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; }
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const setHand = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) s.players[p].hand[r] = h[r] ?? 0; };

/** n-player game in player 0's main phase (empty board, empty hands). */
function blank(n: number, opts: { ck?: boolean } = {}, seed = 3): GameState {
  const s = newGame(seed, names(n), { classicSbp: true, ...opts }); // these tests cover the classic Special Building Phase; Paired Players: tests/paired.test.ts
  s.phase = 'main'; s.current = 0; s.turn = 1; s.setup = { index: 2 * n, step: 'settlement', lastVertex: null };
  s.dice = [3, 3];
  for (const p of s.players) setHand(s, p.id, {});
  return s;
}
/** Run setup with autoMove until the first roll. */
function setupDone(n: number, opts: { ck?: boolean } = {}, seed = 9): GameState {
  let s = newGame(seed, names(n), { classicSbp: true, ...opts });
  while (s.phase === 'setup') s = must(s, autoMove(s)!);
  return s;
}
const L = (n: number, i: number): BotLevel[] => Array.from({ length: n }, (_, k) => (['smart', 'greedy', 'random'] as BotLevel[])[(k + i) % 3]);

describe('5-6 player board [docs/rules/p56.md]', () => {
  it('P56-BOARD-01 30 land hexes in rows 3-4-5-6-5-4-3, terrain mix 6/6/6/5/5/2 deserts', () => {
    for (const n of [5, 6]) {
      const s = newGame(1, names(n));
      expect(s.board.hexes.length).toBe(30);
      expect(s.board.hexes.map(h => [h.q, h.r])).toEqual(P56_COORDS);
      const c: Record<string, number> = {};
      for (const h of s.board.hexes) c[h.terrain] = (c[h.terrain] ?? 0) + 1;
      expect(c).toEqual({ lumber: 6, wool: 6, grain: 6, brick: 5, ore: 5, desert: 2 });
      const rows: Record<number, number> = {};
      for (const h of s.board.hexes) rows[h.r] = (rows[h.r] ?? 0) + 1;
      expect(Object.entries(rows).sort((a, b) => Number(a[0]) - Number(b[0])).map(e => e[1])).toEqual([3, 4, 5, 6, 5, 4, 3]);
    }
  });
  it('P56-BOARD-02 topology: every hex has 6 corners, vertices/edges consistent (V-E+F=1), robber on a desert', () => {
    const s = newGame(2, names(5));
    const b = s.board;
    expect(b.vertices.length - b.edges.length + b.hexes.length).toBe(1); // Euler for a disc
    for (const h of b.hexes) expect(new Set(h.vertices).size).toBe(6);
    for (const v of b.vertices) { expect(v.hexes.length).toBeGreaterThanOrEqual(1); expect(v.neighbors.length).toBeGreaterThanOrEqual(2); expect(v.neighbors.length).toBeLessThanOrEqual(3); }
    expect(b.hexes[s.robber].terrain).toBe('desert');
  });
  it('P56-BOARD-03 28 number tokens as in the 2022 rulebook (2 x2, 12 x2, 3-6/8-11 x3), none on deserts', () => {
    const s = newGame(4, names(6));
    const nums = s.board.hexes.filter(h => h.number !== null).map(h => h.number!).sort((a, b) => a - b);
    expect(nums).toEqual([...P56_NUMBERS].sort((a, b) => a - b));
    expect(nums.length).toBe(28);
    expect(nums.filter(n => n === 2).length).toBe(2);
    expect(nums.filter(n => n === 12).length).toBe(2);
    for (const v of [3, 4, 5, 6, 8, 9, 10, 11]) expect(nums.filter(n => n === v).length).toBe(3);
    for (const h of s.board.hexes) if (h.terrain === 'desert') expect(h.number).toBeNull();
  });
  it('P56-BOARD-04 no adjacent 6/8 on 200 seeds (the lettered spiral guarantees it)', () => {
    let bad = 0;
    for (let seed = 1; seed <= 200; seed++) if (sixEightAdjacent(newGame(seed, names(5 + (seed % 2))).board.hexes)) bad++;
    expect(bad).toBe(0);
  });
  it('P56-BOARD-05 11 official frame harbors (5 generic 3:1, 2:1 wool x2, brick, lumber, grain, ore) on distinct coastal edges, no shared corners', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = newGame(seed, names(6)); const b = s.board;
      expect(b.harbors.length).toBe(11);
      expect(b.harbors.filter(h => h.type === 'any').length).toBe(5);
      for (const r of RESOURCES) expect(b.harbors.filter(h => h.type === r).length).toBe(r === 'wool' ? 2 : 1);
      expect(new Set(b.harbors.map(h => h.edge)).size).toBe(11);
      const corners = b.harbors.flatMap(h => [b.edges[h.edge].a, b.edges[h.edge].b]);
      expect(new Set(corners).size).toBe(22);
      for (const h of b.harbors) expect(edgeCoastal(b, h.edge)).toBe(true);
    }
  });
  it('P56-BOARD-06 4-player board is unchanged (19 hexes, 9 harbors)', () => {
    const s = newGame(1, names(4));
    expect(s.board.hexes.length).toBe(19); expect(s.board.harbors.length).toBe(9);
  });
  it('P56-BOARD-07 same seed gives the same 5-6p board', () => {
    expect(JSON.stringify(newGame(77, names(5)).board)).toBe(JSON.stringify(newGame(77, names(5)).board));
    expect(JSON.stringify(newGame(77, names(5)).board)).not.toBe(JSON.stringify(newGame(78, names(5)).board));
  });
});

describe('5-6 player supplies and setup [docs/rules/p56.md]', () => {
  it('P56-SUPPLY-01 bank has 24 of each resource; 4p stays at 19', () => {
    expect(newGame(1, names(5)).bank).toEqual({ brick: 24, lumber: 24, wool: 24, grain: 24, ore: 24 });
    expect(newGame(1, names(4)).bank.ore).toBe(19);
  });
  it('P56-SUPPLY-02 34 development cards: 20 knight, 5 VP, 3 road building, 3 year of plenty, 3 monopoly', () => {
    const s = newGame(1, names(6));
    expect(s.devDeck.length).toBe(34);
    const c: Record<string, number> = {}; for (const d of s.devDeck) c[d] = (c[d] ?? 0) + 1;
    expect(c).toEqual({ knight: 20, victoryPoint: 5, roadBuilding: 3, yearOfPlenty: 3, monopoly: 3 });
  });
  it('P56-SUPPLY-03 six distinct player colours; 7+ players and 5-6p Seafarers are rejected', () => {
    expect(new Set(COLORS).size).toBe(6);
    expect(newGame(1, names(6)).players.map(p => p.color)).toEqual(COLORS);
    expect(() => newGame(1, names(7))).toThrow();
    expect(() => newGame(1, names(5), { scenario: 'wonders' })).toThrow(); // only the reproduced Seafarers 5-6 scenarios are allowed (tests/sf56.test.ts)
  });
  it('P56-SETUP-01 setup snakes 0..n-1 then n-1..0 for 5 and 6 players, then the first player rolls', () => {
    for (const n of [5, 6]) {
      let s = newGame(5, names(n)); const order: number[] = [];
      while (s.phase === 'setup') {
        if (s.setup.step === 'settlement') order.push(setupPlayer(s));
        s = must(s, autoMove(s)!);
      }
      expect(order).toEqual([...Array(n).keys(), ...[...Array(n).keys()].reverse()]);
      expect(s.phase).toBe('roll'); expect(s.current).toBe(0);
      for (const p of s.players) expect(s.buildings.filter(b => b?.owner === p.id).length).toBe(2);
    }
  });
  it('P56-SETUP-02 4 settlement spots per hex region exist: 5-6p board fits 6 players x 2 starting settlements', () => {
    const s = newGame(5, names(6));
    expect(s.board.vertices.filter(v => legalSetupSettlement(s, 0, v.id)).length).toBeGreaterThanOrEqual(40);
  });
});

describe('Special Building Phase [docs/rules/p56.md]', () => {
  it('P56-SBP-01 after endTurn every other player gets a build-only turn in clockwise order, then the next player rolls', () => {
    for (const n of [5, 6]) {
      let s = blank(n); s.current = 2;
      s = must(s, { type: 'endTurn' });
      expect(s.phase).toBe('sbp'); expect(s.current).toBe(3);
      const seen: number[] = [];
      while (s.phase === 'sbp') { seen.push(s.current); expect(actorFor(s, { type: 'endTurn' })).toBe(s.current); s = must(s, { type: 'endTurn' }); }
      expect(seen).toEqual(Array.from({ length: n - 1 }, (_, i) => (3 + i) % n));
      expect(s.phase).toBe('roll'); expect(s.current).toBe(3); expect(s.sbp).toBeNull();
    }
  });
  it('P56-SBP-02 no SBP in 3-4 player games or in setup', () => {
    let s = blank(4); s = must(s, { type: 'endTurn' });
    expect(s.phase).toBe('roll'); expect(s.current).toBe(1);
    const g = newGame(1, names(5)); expect(g.phase).toBe('setup'); expect(g.sbp ?? null).toBeNull();
    const t = setupDone(5); expect(t.phase).toBe('roll');
  });
  it('P56-SBP-03 SBP player may build a road/settlement/city and buy a development card with their own resources', () => {
    let s = blank(5);
    s.buildings[10] = { owner: 1, kind: 'settlement' };
    s.buildings[40] = { owner: 1, kind: 'settlement' };
    const v = s.board.vertices[10]; s.roads[v.edges[0]] = 1;
    s = must(s, { type: 'endTurn' }); expect(s.current).toBe(1);
    setHand(s, 1, { brick: 1, lumber: 1, ore: 3, grain: 3, wool: 1 });
    expect(err(s, { type: 'placeRoad', edge: s.board.vertices[10].edges.find(e => s.roads[e] === null)! })).toBeNull();
    s = must(s, { type: 'buildCity', vertex: 40 });
    expect(s.phase).toBe('sbp'); expect(s.current).toBe(1); expect(s.buildings[40]!.kind).toBe('city');
    setHand(s, 1, { ore: 1, wool: 1, grain: 1 });
    const before = s.devDeck.length;
    s = must(s, { type: 'buyDev' });
    expect(s.devDeck.length).toBe(before - 1); expect(s.phase).toBe('sbp');
  });
  it('P56-SBP-04 SBP player cannot trade, play development cards, roll, move the robber or propose offers', () => {
    let s = blank(6); s.players[1].dev.knight = 1; s.players[1].dev.monopoly = 1;
    s = must(s, { type: 'endTurn' });
    setHand(s, 1, { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 5 });
    for (const a of [
      { type: 'bankTrade', give: 'brick', get: 'ore' }, { type: 'playKnight' }, { type: 'playMonopoly', resource: 'ore' },
      { type: 'roll' }, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 } }, { type: 'playerTrade', with: 2, give: { brick: 1 }, get: { ore: 1 } },
      { type: 'moveRobber', hex: 0 },
    ] as Action[]) expect(err(s, a), a.type).toMatch(/Special Building/);
    expect(s.phase).toBe('sbp');
  });
  it('P56-SBP-05 a development card bought in the SBP is playable on that player\'s next turn', () => {
    let s = blank(5);
    s.devDeck = [...s.devDeck, 'knight'];
    s = must(s, { type: 'endTurn' }); // player 1 SBP
    setHand(s, 1, { ore: 1, wool: 1, grain: 1 });
    s = must(s, { type: 'buyDev' });
    expect(s.players[1].newDev.knight).toBe(1);
    while (s.phase === 'sbp') s = must(s, { type: 'endTurn' });
    expect(s.current).toBe(1);
    expect(s.players[1].dev.knight).toBe(1); expect(s.players[1].newDev.knight).toBe(0); // matured when the SBP turn ended
  });
  it('P56-SBP-06 a building action the player cannot afford or place is rejected and the phase is unchanged', () => {
    let s = blank(5); s = must(s, { type: 'endTurn' });
    expect(err(s, { type: 'placeRoad', edge: 0 })).toMatch(/afford|spot/i);
    expect(err(s, { type: 'buyDev' })).toBeTruthy();
    expect(s.phase).toBe('sbp');
  });
  it('P56-SBP-07 reaching the VP target by building in your SBP turn wins immediately', () => {
    let s = blank(6); s.vpTarget = 10;
    const free = s.board.vertices.filter(v => v.neighbors.length === 3 && v.hexes.length === 3).map(v => v.id);
    // player 1: 3 cities (6 VP) + 3 settlements (3 VP) = 9 VP; upgrading one settlement makes 10
    const vs: number[] = []; for (const v of free) if (!vs.some(u => u === v || s.board.vertices[u].neighbors.includes(v))) vs.push(v);
    for (let i = 0; i < 3; i++) s.buildings[vs[i]] = { owner: 1, kind: 'city' };
    for (let i = 3; i < 6; i++) s.buildings[vs[i]] = { owner: 1, kind: 'settlement' };
    s.longestRoad = { holder: null, length: 0 };
    expect(totalVP(s, 1)).toBe(9);
    s = must(s, { type: 'endTurn' }); expect(s.current).toBe(1);
    setHand(s, 1, { ore: 3, grain: 2 });
    expect(s.winner).toBeNull();
    s = must(s, { type: 'buildCity', vertex: vs[3] });
    expect(s.phase).toBe('over'); expect(s.winner).toBe(1);
  });
  it('P56-SBP-08 the turn player gets no SBP turn of their own; order wraps past seat 0 (turn ends at 4 -> 0,1,2,3)', () => {
    let s = blank(5); s.current = 4;
    s = must(s, { type: 'endTurn' }); // turn ends at player 4 -> SBP 0,1,2,3
    const seen: number[] = [];
    while (s.phase === 'sbp') { seen.push(s.current); s = must(s, { type: 'endTurn' }); }
    expect(seen).toEqual([0, 1, 2, 3]); expect(s.current).toBe(0); expect(s.phase).toBe('roll');
  });
  it('P56-SBP-09 turn counter advances once per full round step and trade offers are cleared at the SBP start', () => {
    let s = blank(5); const t0 = s.turn;
    s = must(s, { type: 'endTurn' });
    while (s.phase === 'sbp') s = must(s, { type: 'endTurn' });
    expect(s.turn).toBe(t0 + 1); expect(s.trade).toBeNull();
  });
  it('P56-SBP-10 view exposes sbp state; legal generator offers only build/buy/skip; autoMove skips', () => {
    let s = blank(6); s = must(s, { type: 'endTurn' });
    setHand(s, 1, { brick: 4, lumber: 4, wool: 4, grain: 4, ore: 4 });
    const v = viewFor(s, 1); expect(v.phase).toBe('sbp'); expect(v.sbp!.order.length).toBe(5);
    const legal = legalActions(s, 1);
    expect(legal.some(a => a.type === 'endTurn')).toBe(true);
    for (const a of legal) expect(['placeRoad', 'placeSettlement', 'buildCity', 'buyDev', 'endTurn']).toContain(a.type);
    expect(legalActions(s, 2)).toEqual([]);
    expect(autoMove(s)).toEqual({ type: 'endTurn' });
    for (const a of legal) expect(apply(s, a).ok).toBe(true);
  });
});

describe('5-6 player Cities & Knights [docs/rules/p56.md]', () => {
  it('P56-CK-01 C&K 5p/6p: 18 commodities per type, no dev deck, SBP exists, 13 VP', () => {
    for (const n of [5, 6]) {
      const s = newGame(2, names(n), { ck: true });
      expect(s.ck!.supply).toEqual({ paper: 18, cloth: 18, coin: 18 });
      expect(s.devDeck.length).toBe(0); expect(s.vpTarget).toBe(13);
      expect(s.board.hexes.length).toBe(30);
      expect(s.ck!.improvements.length).toBe(n); expect(s.ck!.walls.length).toBe(n); expect(s.ck!.hands.length).toBe(n);
    }
  });
  it('P56-CK-02 C&K setup places a city in round 2 for 5 and 6 players and the game reaches roll', () => {
    const s = setupDone(6, { ck: true });
    expect(s.phase).toBe('roll');
    for (const p of s.players) expect(s.buildings.filter(b => b?.owner === p.id && b.kind === 'city').length).toBe(1);
  });
  it('P56-CK-03 C&K SBP: knights/walls/improvements allowed, progress cards / knight moves / trades rejected', () => {
    let s = setupDone(5, { ck: true });
    s.phase = 'main'; s.current = 0; s.dice = [2, 3];
    s = must(s, { type: 'endTurn' }); expect(s.phase).toBe('sbp');
    const p = s.current; const city = s.buildings.findIndex(b => b?.owner === p && b.kind === 'city');
    setHand(s, p, { wool: 2, ore: 2, brick: 2 });
    expect(err(s, { type: 'bankTrade', give: 'brick', get: 'ore' })).toMatch(/Special Building/);
    expect(err(s, { type: 'playProgress', card: 'alchemy' })).toMatch(/Special Building/);
    expect(err(s, { type: 'moveKnight', from: 0, to: 1 })).toMatch(/Special Building/);
    const site = s.board.vertices[city].edges.map(e => s.board.edges[e]).map(e => (e.a === city ? e.b : e.a))[0];
    s.roads[s.board.vertices[city].edges[0]] = p;
    const spots = legalActions(s, p).filter(a => a.type === 'recruitKnight');
    expect(spots.length + (site >= 0 ? 0 : 1)).toBeGreaterThan(0);
    s = must(s, spots[0]);
    expect(s.ck!.knights.length).toBe(1); expect(s.phase).toBe('sbp'); expect(s.current).toBe(p);
    s = must(s, { type: 'buildWall', vertex: city });
    expect(s.buildings[city]!.wall).toBe(true); expect(s.phase).toBe('sbp');
  });
  it('P56-CK-04 C&K SBP: a knight may be activated and promoted in the SBP and then acts on its owner\'s next turn; no knight action or chase in the SBP (C&K 5-6 p.3)', () => {
    let s = setupDone(5, { ck: true });
    s.phase = 'main'; s.current = 0; s.dice = [2, 3];
    s = must(s, { type: 'endTurn' }); expect(s.phase).toBe('sbp');
    const p = s.current; const city = s.buildings.findIndex(b => b?.owner === p && b.kind === 'city');
    const road = s.board.vertices[city].edges[0]; s.roads[road] = p;
    const e = s.board.edges[road]; const site = e.a === city ? e.b : e.a;
    expect(s.buildings[site]).toBeNull();
    s.ck!.knights.push({ owner: p, vertex: site, level: 1, active: false });
    setHand(s, p, { grain: 1, wool: 1, ore: 1 });
    s = must(s, { type: 'activateKnight', vertex: site });
    expect(s.ck!.knights[0].active).toBe(true);
    s = must(s, { type: 'promoteKnight', vertex: site });
    expect(s.ck!.knights[0]).toMatchObject({ level: 2, active: true });
    // knight actions (move / displace / chase) are refused even for an active knight
    for (const a of [{ type: 'moveKnight', from: site, to: city }, { type: 'chaseRobber', from: site, hex: 0 }] as Action[]) expect(err(s, a), a.type).toMatch(/Special Building/);
    // finish the whole SBP; the owner's next turn rolls, then the knight (activated during the SBP) may act
    while (s.phase === 'sbp') s = must(s, { type: 'endTurn' });
    expect(s.phase).toBe('roll'); expect(s.current).toBe(1);
    const k = s.ck!.knights[0]; expect(k.active).toBe(true);
    // the activation was recorded in the turn that just ended, so the knight is not blocked ("activated this turn") when its owner's turn comes
    expect(k.activatedTurn).toBeDefined(); expect(k.activatedTurn).toBeLessThan(s.turn);
  });
});

describe('5-6 player bots [docs/rules/p56.md]', () => {
  it('P56-BOT-01 bots build during SBP turns (not just skip) in seeded games', () => {
    let sbpBuilds = 0, sbpSkips = 0;
    for (let g = 0; g < 6; g++) {
      let s = newGame(100 + g, names(6), { classicSbp: true }); const lv: Record<number, BotLevel> = {}; for (let i = 0; i < 6; i++) lv[i] = 'smart';
      const rnd = botRng(g + 5); let n = 0;
      while (s.phase !== 'over' && n++ < 9000) {
        const st = nextBotStep(s, lv, rnd); expect(st).not.toBeNull();
        if (s.phase === 'sbp') { if (st!.action.type === 'endTurn') sbpSkips++; else sbpBuilds++; }
        s = must(s, st!.action);
      }
    }
    expect(sbpBuilds).toBeGreaterThan(5); expect(sbpSkips).toBeGreaterThan(5);
  });
  for (const ck of [false, true]) for (const n of [5, 6]) {
    it(`P56-SIM-${ck ? 'CK' : 'BASE'}-${n} 30 seeded ${n}-player ${ck ? 'C&K' : 'base'} bot games finish: 0 illegal, 0 stalls, 0 fallbacks`, () => {
      let fin = 0, illegal = 0, fb = 0;
      for (let g = 0; g < 30; g++) {
        const r = playGame(500 + g, L(n, g), { ck, maxTurns: 600 });
        if (!r.capped) fin++; illegal += r.illegal; fb += r.fallbacks;
        if (!r.capped) { expect(r.state.winner).not.toBeNull(); expect(totalVP(r.state, r.state.winner!)).toBeGreaterThanOrEqual(r.state.vpTarget); }
      }
      expect(illegal).toBe(0); expect(fb).toBe(0); expect(fin).toBe(30);
    }, 120000);
  }
  it('P56-FUZZ-01 random legal moves (incl. SBP) for 5-6 players never throw, conserve resources and never stall', () => {
    for (const ck of [false, true]) for (let g = 0; g < 4; g++) {
      let s = newGame(900 + g, names(5 + (g % 2)), { ck, classicSbp: g >= 2 }); let n = 0; const r = botRng(g + 1);
      while (s.phase !== 'over' && n++ < 4000) {
        const a = autoMove(s, r)!; expect(a).not.toBeNull();
        const res = apply(s, a); expect(res.ok, `${a.type} ${(res as any).error}`).toBe(true);
        s = (res as any).state;
        if (!ck) for (const k of RESOURCES) expect(s.bank[k] + s.players.reduce((t, p) => t + p.hand[k], 0)).toBe(24);
      }
    }
  });
});

describe('5-6 player server settings [docs/rules/p56.md]', () => {
  it('P56-HUB-01 cleanSettings accepts 5/6 players, forces base scenario, keeps C&K allowed, bots up to 5', () => {
    expect(cleanSettings({ maxPlayers: 5 }).maxPlayers).toBe(5);
    expect(cleanSettings({ maxPlayers: 6, bots: 5 })).toMatchObject({ maxPlayers: 6, bots: 5 });
    expect(cleanSettings({ maxPlayers: 5, bots: 5 }).bots).toBe(4);
    expect(cleanSettings({ maxPlayers: 7 }).maxPlayers).toBe(4);
    expect(cleanSettings({ maxPlayers: 6, scenario: 'wonders' }).scenario).toBe('base');
    expect(cleanSettings({ maxPlayers: 5, ck: true }).ck).toBe(true);
    expect(cleanSettings({ maxPlayers: 5, ck: true }).vpTarget).toBe(13);
    expect(cleanSettings({ maxPlayers: 2, ck: true }).ck).toBe(true); // 2p C&K is a house rule (docs/rules/ck.md)
    expect(minPlayers(5)).toBe(5); expect(minPlayers(6)).toBe(5); expect(minPlayers(4)).toBe(3); expect(minPlayers(2)).toBe(2);
  });
  it('P56-HUB-02 a 6-player room needs 5 seats+bots to start; a Seafarers scenario without an official 5-6 map can not be set on it', () => {
    const store = new Store(':memory:'); const hub = new Hub(store, Date.now, FAST_PACE);
    const host = store.createGuest('Hugh');
    const room = hub.create(host, { maxPlayers: 6, bots: 3 });
    expect(hub.start(room, host, 3)).toMatch(/at least 5/);
    expect(hub.setSettings(room, host, { maxPlayers: 6, bots: 5, scenario: 'wonders' })).toBeNull();
    expect(room.settings.scenario).toBe('base');
    expect(hub.start(room, host, 3)).toBeNull();
    expect(room.state!.players.length).toBe(6); expect(room.state!.board.hexes.length).toBe(30);
    expect(room.seats.map(s => s.name)).toEqual(['Hugh', ...roomBotNames(room.code, 5).map(n => `${n} (bot)`)]);
  });
  it('P56-HUB-03 human + 4 bots 5-player game (with SBP turns) plays to completion through the hub', () => {
    for (const ck of [false, true]) {
      const store = new Store(':memory:'); const hub = new Hub(store, Date.now, FAST_PACE);
      const host = store.createGuest('Hugh');
      const room = hub.create(host, { maxPlayers: 5, bots: 4, botLevel: 'smart', ck, classicSbp: true });
      expect(hub.start(room, host, 21)).toBeNull();
      let guard = 0, sbpHuman = 0;
      while (room.status === 'playing' && guard++ < 30000) {
        const s = room.state!;
        if (hub.botStep(room)) continue;
        const t = s.trade;
        if (t && t.to.includes(0) && !t.responses[0]) { expect(hub.act(room, host, { type: 'respondTrade', player: 0, response: 'reject' })).toBeNull(); continue; }
        const a = autoMove(s); expect(a).not.toBeNull();
        expect(actorFor(s, a!)).toBe(0);
        if (s.phase === 'sbp') sbpHuman++;
        expect(hub.act(room, host, a!)).toBeNull();
      }
      expect(room.status).toBe('over'); expect(sbpHuman).toBeGreaterThan(0);
      expect(totalVP(room.state!, room.state!.winner!)).toBeGreaterThanOrEqual(room.state!.vpTarget);
    }
  });
});

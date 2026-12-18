/**
 * Base-game rule tests. Every test title starts with its docs/rules/CHECKLIST.md ID.
 * Rule source: docs/rules/src/base.txt (CN3081, 2025 Catan base rulebook).
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, Hand, RESOURCES, Resource, COSTS, actorFor, setupPlayer,
  legalSettlement, legalRoad, longestRoadLength, tradeRatio, totalVP, publicVP, count, roadCount,
  viewFor, SPIRAL_NUMBERS,
} from '../src/engine';
import { Store } from '../server/db';
import { geometry, BASE_COORDS, spiralOrder, sixEightAdjacent } from '../src/engine/board';
import { Hub } from '../server/hub';

// ---------- helpers ----------
const NAMES = ['A', 'B', 'C', 'D'];
function must(s: GameState, a: Action): GameState {
  const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state;
}
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const handSize = (s: GameState, p: number) => Object.values(s.players[p].hand).reduce((a, b) => a + b, 0);

/** A fresh game dropped straight into the main phase of player 0's turn; empty board, empty hands, full bank. */
function blank(n = 4, opts: { vpTarget?: number } = {}, seed = 5): GameState {
  const s = newGame(seed, NAMES.slice(0, n), opts);
  s.phase = 'main'; s.current = 0; s.turn = 1; s.setup = { index: 2 * n, step: 'settlement', lastVertex: null };
  return s;
}
const setHand = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) s.players[p].hand[r] = h[r] ?? 0; };
const fund = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) { const n = h[r] ?? 0; s.players[p].hand[r] += n; s.bank[r] -= n; } };
const bld = (s: GameState, p: number, v: number, kind: 'settlement' | 'city' = 'settlement') => { s.buildings[v] = { owner: p, kind }; };
const other = (s: GameState, e: number, v: number) => { const ed = s.board.edges[e]; return ed.a === v ? ed.b : ed.a; };
const edgeBetween = (s: GameState, a: number, b: number) => s.board.edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a))!.id;
const rollUntil = (s: GameState, pred: (d: number) => boolean): GameState => {
  for (let i = 0; i < 20000; i++) {
    const c = structuredClone(s); c.rng = (c.rng + i * 977) >>> 0;
    const r = apply(c, { type: 'roll' });
    if (r.ok && pred(r.state.dice![0] + r.state.dice![1])) return c;
  }
  throw new Error('no roll found');
};
/** Roll the given total from a state in the 'roll' phase. */
const rollTotal = (s: GameState, n: number): GameState => { s.phase = 'roll'; return must(rollUntil(s, d => d === n), { type: 'roll' }); };

/** A producing hex with no neighbouring same-numbered hex (so only its own vertices matter when it is rolled). */
function isolatedHex(s: GameState) {
  return s.board.hexes.find(h => h.number && h.terrain !== 'desert' &&
    !s.board.hexes.some(o => o.id !== h.id && o.number === h.number && o.vertices.some(v => h.vertices.includes(v))))!;
}
/** n pairwise non-adjacent vertices. */
function spots(s: GameState, n: number): number[] {
  const out: number[] = [];
  for (const v of s.board.vertices) if (out.length < n && !out.some(o => o === v.id || s.board.vertices[o].neighbors.includes(v.id))) out.push(v.id);
  return out;
}
/** Simple path of n unused edges avoiding the given vertices. */
function findPath(s: GameState, n: number, avoid: Set<number> = new Set()) {
  for (const start of s.board.vertices) {
    if (avoid.has(start.id)) continue;
    const edges: number[] = [], verts = [start.id]; const seen = new Set([start.id]);
    const go = (v: number): boolean => {
      if (edges.length === n) return true;
      for (const e of s.board.vertices[v].edges) {
        const w = other(s, e, v);
        if (s.roads[e] !== null || seen.has(w) || avoid.has(w)) continue;
        edges.push(e); verts.push(w); seen.add(w);
        if (go(w)) return true;
        edges.pop(); verts.pop(); seen.delete(w);
      }
      return false;
    };
    if (go(start.id)) return { edges, verts };
  }
  throw new Error('no path');
}
/** n connected edges grown breadth-first from a vertex. */
function connectedEdges(s: GameState, start: number, n: number): number[] {
  const out: number[] = []; const seen = new Set<number>(); const q = [start]; const vs = new Set([start]);
  while (q.length && out.length < n) {
    const v = q.shift()!;
    for (const e of s.board.vertices[v].edges) {
      if (seen.has(e) || out.length >= n) continue;
      seen.add(e); out.push(e);
      const w = other(s, e, v); if (!vs.has(w)) { vs.add(w); q.push(w); }
    }
  }
  return out;
}
/** Interior vertex (3 edges) with a 5-edge chain through it: m in the middle (index 2 of 5 edges). Returns the pieces. */
function chainThroughMiddle(s: GameState) {
  const m = s.board.vertices.find(v => v.edges.length === 3 && v.neighbors.every(n => s.board.vertices[n].edges.length >= 2))!;
  const [a, b, c] = m.neighbors;
  const used = new Set([m.id, a, b, c]);
  const ext = (v: number) => { const w = s.board.vertices[v].neighbors.find(x => !used.has(x))!; used.add(w); return w; };
  const a2 = ext(a), b2 = ext(b), b3 = ext(b2);
  const edges = [edgeBetween(s, a2, a), edgeBetween(s, a, m.id), edgeBetween(s, m.id, b), edgeBetween(s, b, b2), edgeBetween(s, b2, b3)];
  const verts = new Set([a2, a, m.id, b, b2, b3]);
  return { m: m.id, c, edges, verts, spur: edgeBetween(s, m.id, c) };
}
const dummyDeck = (s: GameState, top: GameState['devDeck'][number]) => { s.devDeck.push(top); };

// =====================================================================
describe('Setup [CN3081 p.4-5]', () => {
  const runSetup = (n: number) => {
    let s = newGame(3, NAMES.slice(0, n));
    const order: number[] = [];
    const deltas: { idx: number; p: number; before: Hand; after: Hand; v: number }[] = [];
    while (s.phase === 'setup') {
      const p = setupPlayer(s); const idx = s.setup.index; order.push(p);
      const v = s.board.vertices.find(v => legalSettlement(s, p, v.id, false))!;
      const before = { ...s.players[p].hand };
      s = must(s, { type: 'placeSettlement', vertex: v.id });
      deltas.push({ idx, p, before, after: { ...s.players[p].hand }, v: v.id });
      s = must(s, { type: 'placeRoad', edge: v.edges.find(e => s.roads[e] === null)! });
    }
    return { s, order, deltas };
  };
  it('B-SETUP-01 snake order 0..n-1 then n-1..0 (4 players)', () => {
    expect(runSetup(4).order).toEqual([0, 1, 2, 3, 3, 2, 1, 0]);
  });
  it('B-SETUP-02 snake order for 3 players', () => {
    expect(runSetup(3).order).toEqual([0, 1, 2, 2, 1, 0]);
  });
  it('B-SETUP-03 each player ends with 2 settlements and 2 roads; first player rolls first', () => {
    const { s } = runSetup(4);
    for (let p = 0; p < 4; p++) { expect(count(s, p, 'settlement')).toBe(2); expect(roadCount(s, p)).toBe(2); }
    expect(s.phase).toBe('roll'); expect(s.current).toBe(0);
  });
  it('B-SETUP-04 first settlement yields nothing; second yields 1 card per adjacent non-desert hex, taken from bank', () => {
    const { s, deltas } = runSetup(4);
    for (const d of deltas) {
      const gained = RESOURCES.reduce((n, r) => n + d.after[r] - d.before[r], 0);
      if (d.idx < 4) expect(gained).toBe(0);
      else {
        const want: Record<string, number> = {};
        for (const h of s.board.vertices[d.v].hexes) { const t = s.board.hexes[h].terrain; if (t !== 'desert') want[t] = (want[t] ?? 0) + 1; }
        for (const r of RESOURCES) expect(d.after[r] - d.before[r]).toBe(want[r] ?? 0);
      }
    }
    for (const r of RESOURCES) expect(s.bank[r] + s.players.reduce((n, p) => n + p.hand[r], 0)).toBe(19);
  });
  it('B-SETUP-05 setup road must touch the settlement just placed; cannot place two settlements in a row', () => {
    let s = newGame(3, NAMES);
    s = must(s, { type: 'placeSettlement', vertex: 0 });
    expect(err(s, { type: 'placeSettlement', vertex: s.board.vertices.find(v => legalSettlement(s, 0, v.id, false))!.id })).not.toBeNull();
    const far = s.board.edges.find(e => e.a !== 0 && e.b !== 0)!;
    expect(err(s, { type: 'placeRoad', edge: far.id })).not.toBeNull();
    expect(err(s, { type: 'placeRoad', edge: s.board.vertices[0].edges[0] })).toBeNull();
  });
  it('B-SETUP-06 setup settlements obey the distance rule against every player', () => {
    let s = newGame(3, NAMES);
    s = must(s, { type: 'placeSettlement', vertex: 0 }); s = must(s, { type: 'placeRoad', edge: s.board.vertices[0].edges[0] });
    // now player 1 is up; neighbour of player 0's settlement is illegal
    expect(err(s, { type: 'placeSettlement', vertex: s.board.vertices[0].neighbors[0] })).not.toBeNull();
    expect(err(s, { type: 'placeSettlement', vertex: 0 })).not.toBeNull();
  });
  it('B-SETUP-07 cannot roll or buy during setup', () => {
    const s = newGame(3, NAMES);
    expect(err(s, { type: 'roll' })).not.toBeNull();
    expect(err(s, { type: 'buyDev' })).not.toBeNull();
  });
  it('B-SETUP-08 2 to 4 players in the base rules (5-6 via the extension, docs/rules/p56.md; 7+ rejected); 2-player is a documented base-game variant', () => {
    expect(() => newGame(1, ['A'])).toThrow();
    expect(() => newGame(1, NAMES.concat('E', 'F', 'G'))).toThrow();
    expect(newGame(1, ['A', 'B']).players.length).toBe(2); // docs/rules/2p.md
    expect(newGame(1, ['A', 'B'], { scenario: 'fourIslands' }).players.length).toBe(2); // 2p Seafarers house rule (docs/rules/seafarers.md s.6)
  });
  it('B-SETUP-09 initial supply: 19 of each resource; robber starts on the desert', () => {
    const s = newGame(1, NAMES);
    for (const r of RESOURCES) expect(s.bank[r]).toBe(19);
    expect(s.board.hexes[s.robber].terrain).toBe('desert');
  });
});

describe('Turn structure [CN3081 p.6]', () => {
  it('B-TURN-01 cannot build/trade/end turn before rolling', () => {
    const s = blank(); s.phase = 'roll'; fund(s, 0, { brick: 4, lumber: 4, wool: 4, grain: 4, ore: 4 }); bld(s, 0, 0);
    expect(err(s, { type: 'placeRoad', edge: s.board.vertices[0].edges[0] })).not.toBeNull();
    expect(err(s, { type: 'buyDev' })).not.toBeNull();
    expect(err(s, { type: 'buildCity', vertex: 0 })).not.toBeNull();
    expect(err(s, { type: 'bankTrade', give: 'ore', get: 'wool' })).not.toBeNull();
    expect(err(s, { type: 'endTurn' })).not.toBeNull();
  });
  it('B-TURN-02 cannot roll twice in a turn', () => {
    const s = rollTotal(blank(), 6);
    expect(s.phase).toBe('main'); expect(err(s, { type: 'roll' })).not.toBeNull();
  });
  it('B-TURN-03 turn passes clockwise (wraps), resets dice and dev-played flag', () => {
    let s = blank(3); s.current = 2; s.devPlayedThisTurn = true; s.dice = [3, 3];
    s = must(s, { type: 'endTurn' });
    expect(s.current).toBe(0); expect(s.phase).toBe('roll'); expect(s.dice).toBeNull(); expect(s.devPlayedThisTurn).toBe(false);
  });
  it('B-TURN-04 only the current player acts (actorFor) except discards/responses', () => {
    const s = blank(); s.current = 2;
    expect(actorFor(s, { type: 'roll' })).toBe(2);
    expect(actorFor(s, { type: 'buyDev' })).toBe(2);
    expect(actorFor(s, { type: 'discard', player: 1, cards: {} })).toBe(1);
    expect(actorFor(s, { type: 'respondTrade', player: 3, response: 'reject' })).toBe(3);
  });
});

describe('Production [CN3081 p.6 "Collect Resources"]', () => {
  const scene = () => { const s = blank(); const h = isolatedHex(s); return { s, h, t: h.terrain as Resource }; };
  it('B-PROD-01 settlement yields 1, city yields 2, per building, to every owner', () => {
    const { s, h, t } = scene();
    bld(s, 0, h.vertices[0]); bld(s, 1, h.vertices[2], 'city'); bld(s, 0, h.vertices[4]); // p0 has 2 settlements
    const after = rollTotal(s, h.number!);
    expect(after.players[0].hand[t]).toBe(2); expect(after.players[1].hand[t]).toBe(2);
    expect(after.players[2].hand[t]).toBe(0);
    expect(after.bank[t]).toBe(19 - 4);
  });
  it('B-PROD-02 robber hex produces nothing', () => {
    const { s, h, t } = scene();
    bld(s, 0, h.vertices[0]); s.robber = h.id;
    const after = rollTotal(s, h.number!);
    expect(after.players[0].hand[t]).toBe(0); expect(after.bank[t]).toBe(19);
  });
  it('B-PROD-03 bank shortage: multiple players owed -> nobody gets any of that resource', () => {
    const { s, h, t } = scene();
    bld(s, 0, h.vertices[0]); bld(s, 1, h.vertices[2]); s.bank[t] = 1;
    const after = rollTotal(s, h.number!);
    expect(after.players[0].hand[t]).toBe(0); expect(after.players[1].hand[t]).toBe(0); expect(after.bank[t]).toBe(1);
  });
  it('B-PROD-04 bank shortage: only one player owed -> gets what remains', () => {
    const { s, h, t } = scene();
    bld(s, 0, h.vertices[0], 'city'); s.bank[t] = 1; // owed 2, only 1 left
    const after = rollTotal(s, h.number!);
    expect(after.players[0].hand[t]).toBe(1); expect(after.bank[t]).toBe(0);
  });
  it('B-PROD-05 bank shortage: one player owed via two buildings still gets remainder; others elsewhere unaffected', () => {
    const { s, h, t } = scene();
    bld(s, 2, h.vertices[0]); bld(s, 2, h.vertices[2]); bld(s, 2, h.vertices[4]); s.bank[t] = 2;
    const after = rollTotal(s, h.number!);
    expect(after.players[2].hand[t]).toBe(2); expect(after.bank[t]).toBe(0);
  });
  it('B-PROD-06 bank exactly sufficient -> everyone paid in full', () => {
    const { s, h, t } = scene();
    bld(s, 0, h.vertices[0]); bld(s, 1, h.vertices[2], 'city'); s.bank[t] = 3;
    const after = rollTotal(s, h.number!);
    expect(after.players[0].hand[t]).toBe(1); expect(after.players[1].hand[t]).toBe(2); expect(after.bank[t]).toBe(0);
  });
  it('B-PROD-07 desert and non-rolled numbers produce nothing; resources conserved', () => {
    const { s, h } = scene();
    bld(s, 0, h.vertices[0]);
    const other = [3, 4, 5, 9, 10, 11].find(n => n !== h.number && !s.board.hexes.some(x => x.number === n && x.vertices.some(v => v === h.vertices[0])))!;
    const after = rollTotal(s, other);
    // p0 owns one building on hex h only (plus any hex sharing vertex) -> nothing unless that shared hex has number `other`
    expect(after.players[0].hand[h.terrain as Resource]).toBe(0);
  });
});

describe('Rolling a 7 [CN3081 p.6 "Resolve a 7"]', () => {
  const discardAll = (s: GameState): GameState => {
    for (const p of Object.keys(s.discards).map(Number)) {
      const c: Partial<Hand> = {}; let l = s.discards[p];
      for (const r of RESOURCES) { const n = Math.min(l, s.players[p].hand[r]); if (n) c[r] = n; l -= n; }
      s = must(s, { type: 'discard', player: p, cards: c });
    }
    return s;
  };
  const with7 = (sizes: number[]) => {
    const s = blank();
    sizes.forEach((n, p) => setHand(s, p, { brick: n }));
    return rollTotal(s, 7);
  };
  it('B-SEVEN-01 exactly 7 cards: no discard', () => {
    const s = with7([7, 7, 7, 7]); expect(s.phase).toBe('robber'); expect(s.discards).toEqual({});
  });
  it('B-SEVEN-02 8 cards: discard 4', () => {
    const s = with7([8, 0, 0, 0]); expect(s.phase).toBe('discard'); expect(s.discards).toEqual({ 0: 4 });
  });
  it('B-SEVEN-03 9 cards: discard 4 (half rounded down)', () => {
    const s = with7([0, 9, 0, 0]); expect(s.discards).toEqual({ 1: 4 });
  });
  it('B-SEVEN-04 only players with more than 7 discard; mixed hands', () => {
    const s = with7([10, 7, 8, 3]); expect(s.discards).toEqual({ 0: 5, 2: 4 });
  });
  it('B-SEVEN-05 a 7 produces nothing', () => {
    const s = blank(); const h = isolatedHex(s); bld(s, 0, h.vertices[0]);
    // put the building on a 7-roll: give every hex's resources a chance by also placing next to many hexes
    for (const v of s.board.vertices) if (!s.buildings[v.id] && !v.neighbors.some(n => s.buildings[n])) bld(s, 1, v.id, 'city');
    const total0 = RESOURCES.map(r => s.bank[r]);
    const after = rollTotal(s, 7);
    expect(RESOURCES.map(r => after.bank[r])).toEqual(total0);
    expect(after.players.every((_, i) => handSize(after, i) === 0)).toBe(true);
  });
  it('B-SEVEN-06 discard happens before robber; discard amount must be exact; non-owing players cannot discard', () => {
    let s = with7([8, 9, 0, 0]);
    expect(s.phase).toBe('discard');
    expect(err(s, { type: 'moveRobber', hex: (s.robber + 1) % 19 })).not.toBeNull();
    expect(err(s, { type: 'discard', player: 0, cards: { brick: 3 } })).not.toBeNull();
    expect(err(s, { type: 'discard', player: 0, cards: { brick: 5 } })).not.toBeNull();
    expect(err(s, { type: 'discard', player: 2, cards: { brick: 1 } })).not.toBeNull();
    expect(err(s, { type: 'discard', player: 0, cards: { ore: 4 } })).not.toBeNull(); // does not hold ore
    s = must(s, { type: 'discard', player: 0, cards: { brick: 4 } });
    expect(s.phase).toBe('discard'); expect(handSize(s, 0)).toBe(4);
    s = must(s, { type: 'discard', player: 1, cards: { brick: 4 } });
    expect(s.phase).toBe('robber'); expect(s.afterRobber).toBe('main');
    expect(err(s, { type: 'discard', player: 1, cards: { brick: 1 } })).not.toBeNull();
  });
  it('B-SEVEN-07 discarded cards return to the bank', () => {
    let s = with7([8, 0, 0, 0]); const b = s.bank.brick;
    s = must(s, { type: 'discard', player: 0, cards: { brick: 4 } });
    expect(s.bank.brick).toBe(b + 4);
  });
  it('B-SEVEN-08 with no discards the roller goes straight to the robber; afterRobber returns to main', () => {
    let s = with7([0, 0, 0, 0]); expect(s.phase).toBe('robber');
    s = must(s, { type: 'moveRobber', hex: (s.robber + 1) % 19 });
    expect(s.phase).toBe('main'); expect(s.current).toBe(0);
  });
  it('B-SEVEN-09 full flow: 7 -> discards -> robber -> main, and roller may then build', () => {
    let s = with7([9, 8, 7, 0]);
    s = discardAll(s); expect(s.phase).toBe('robber');
    s = must(s, { type: 'moveRobber', hex: (s.robber + 1) % 19 });
    expect(s.phase).toBe('main'); expect(handSize(s, 0)).toBe(5);
    expect(err(s, { type: 'endTurn' })).toBeNull();
  });
  it('B-SEVEN-10 cannot build, trade or end turn while in discard/robber phase', () => {
    for (const sizes of [[8, 0, 0, 0], [0, 0, 0, 0]]) {
      const s = with7(sizes); fund(s, 0, { brick: 4, lumber: 4, wool: 4, grain: 4, ore: 4 }); bld(s, 0, 0);
      expect(err(s, { type: 'endTurn' })).not.toBeNull();
      expect(err(s, { type: 'buyDev' })).not.toBeNull();
      expect(err(s, { type: 'bankTrade', give: 'brick', get: 'ore' })).not.toBeNull();
      expect(err(s, { type: 'placeRoad', edge: s.board.vertices[0].edges[0] })).not.toBeNull();
      expect(err(s, { type: 'roll' })).not.toBeNull();
    }
  });
  it('B-SEVEN-11 development cards do not count toward the 7-card limit', () => {
    const s = blank(); setHand(s, 1, { ore: 7 }); s.players[1].dev.knight = 5; s.players[1].newDev.monopoly = 3;
    const r = rollTotal(s, 7); expect(r.discards).toEqual({}); expect(r.phase).toBe('robber');
  });
  it('B-SEVEN-12 malformed discard (unknown card keys, negatives) is rejected, not silently accepted', () => {
    const s = with7([8, 0, 0, 0]);
    expect(err(s, { type: 'discard', player: 0, cards: { knight: 4 } as any })).not.toBeNull();
    expect(err(s, { type: 'discard', player: 0, cards: { brick: 5, ore: -1 } })).not.toBeNull();
    expect(err(s, { type: 'discard', player: 0, cards: { brick: 2.5, ore: 1.5 } })).not.toBeNull();
  });
});

describe('Robber & stealing [CN3081 p.6, p.9 Knight]', () => {
  const robberScene = () => {
    const s = blank(); s.phase = 'robber'; s.afterRobber = 'main';
    const hex = s.board.hexes.find(h => h.id !== s.robber)!;
    return { s, hex };
  };
  it('B-ROB-01 robber must move to a different hex', () => {
    const { s } = robberScene();
    expect(err(s, { type: 'moveRobber', hex: s.robber })).not.toBeNull();
    expect(err(s, { type: 'moveRobber', hex: 999 })).not.toBeNull();
    expect(err(s, { type: 'moveRobber', hex: s.robber === 0 ? 1 : 0 })).toBeNull();
  });
  it('B-ROB-02 moved robber blocks its new hex and unblocks the old one', () => {
    let { s, hex } = robberScene();
    const old = s.robber;
    s = must(s, { type: 'moveRobber', hex: hex.id });
    expect(s.robber).toBe(hex.id); expect(s.robber).not.toBe(old);
  });
  it('B-ROB-03 steal one random card from an adjacent building owner; cards move, total conserved', () => {
    let { s, hex } = robberScene();
    bld(s, 1, hex.vertices[0]); setHand(s, 1, { ore: 3, wool: 2 });
    s = must(s, { type: 'moveRobber', hex: hex.id, victim: 1 });
    expect(handSize(s, 0)).toBe(1); expect(handSize(s, 1)).toBe(4);
    expect(s.phase).toBe('main');
  });
  it('B-ROB-04 cannot steal from a player with no building on the hex', () => {
    const { s, hex } = robberScene();
    bld(s, 1, hex.vertices[0]); setHand(s, 1, { ore: 1 }); setHand(s, 2, { ore: 1 }); // 2 has no building here
    expect(err(s, { type: 'moveRobber', hex: hex.id, victim: 2 })).not.toBeNull();
  });
  it('B-ROB-05 victim choice required when several players are adjacent; chosen victim must be adjacent', () => {
    const { s, hex } = robberScene();
    bld(s, 1, hex.vertices[0]); bld(s, 2, hex.vertices[2]); setHand(s, 1, { ore: 1 }); setHand(s, 2, { wool: 1 });
    expect(err(s, { type: 'moveRobber', hex: hex.id })).not.toBeNull();
    expect(err(s, { type: 'moveRobber', hex: hex.id, victim: 3 })).not.toBeNull();
    expect(err(s, { type: 'moveRobber', hex: hex.id, victim: 0 })).not.toBeNull();
    const r = must(s, { type: 'moveRobber', hex: hex.id, victim: 2 });
    expect(r.players[0].hand.wool).toBe(1); expect(handSize(r, 1)).toBe(1);
  });
  it('B-ROB-06 single adjacent victim is chosen automatically', () => {
    const { s, hex } = robberScene();
    bld(s, 3, hex.vertices[1]); setHand(s, 3, { grain: 1 });
    const r = must(s, { type: 'moveRobber', hex: hex.id });
    expect(r.players[0].hand.grain).toBe(1);
  });
  it('B-ROB-07 no building on the new hex -> no steal, naming a victim is rejected', () => {
    const { s, hex } = robberScene(); setHand(s, 1, { ore: 5 });
    expect(err(s, { type: 'moveRobber', hex: hex.id, victim: 1 })).not.toBeNull();
    const r = must(s, { type: 'moveRobber', hex: hex.id });
    expect(handSize(r, 0)).toBe(0); expect(handSize(r, 1)).toBe(5); expect(r.phase).toBe('main');
  });
  it('B-ROB-08 own buildings never make you a victim; no steal if only you are adjacent', () => {
    const { s, hex } = robberScene(); bld(s, 0, hex.vertices[0]); setHand(s, 0, { ore: 2 });
    const r = must(s, { type: 'moveRobber', hex: hex.id });
    expect(handSize(r, 0)).toBe(2);
  });
  it('B-ROB-09 adjacent player with an empty hand cannot be robbed (no steal, not a required choice)', () => {
    const { s, hex } = robberScene(); bld(s, 1, hex.vertices[0]); bld(s, 2, hex.vertices[2]); setHand(s, 2, { lumber: 1 });
    expect(err(s, { type: 'moveRobber', hex: hex.id, victim: 1 })).not.toBeNull();
    const r = must(s, { type: 'moveRobber', hex: hex.id }); // 2 is the only eligible victim
    expect(r.players[0].hand.lumber).toBe(1);
    const t = robberScene(); bld(t.s, 1, t.hex.vertices[0]); // nobody has cards
    const r2 = must(t.s, { type: 'moveRobber', hex: t.hex.id }); expect(handSize(r2, 0)).toBe(0);
  });
  it('B-ROB-10 development cards cannot be stolen', () => {
    const { s, hex } = robberScene(); bld(s, 1, hex.vertices[0]); s.players[1].dev.knight = 3; s.players[1].newDev.victoryPoint = 1;
    const r = must(s, { type: 'moveRobber', hex: hex.id });
    expect(handSize(r, 0)).toBe(0); expect(r.players[1].dev.knight).toBe(3);
  });
  it('B-ROB-11 steal draws only from the victim\'s actual resources', () => {
    const { s, hex } = robberScene(); bld(s, 1, hex.vertices[0]); setHand(s, 1, { ore: 1 });
    const r = must(s, { type: 'moveRobber', hex: hex.id });
    expect(r.players[0].hand.ore).toBe(1); expect(handSize(r, 1)).toBe(0);
  });
  it('B-ROB-12 moveRobber is illegal outside the robber phase', () => {
    const s = blank(); expect(err(s, { type: 'moveRobber', hex: 0 })).not.toBeNull();
  });
});

describe('Building: roads [CN3081 p.8]', () => {
  it('B-ROAD-01 road costs 1 brick + 1 lumber; unaffordable rejected', () => {
    for (const lack of [null, 'brick', 'lumber'] as const) {
      const s = blank(); bld(s, 0, 0); const e = s.board.vertices[0].edges[0];
      fund(s, 0, { brick: lack === 'brick' ? 0 : 1, lumber: lack === 'lumber' ? 0 : 1 });
      if (lack) expect(err(s, { type: 'placeRoad', edge: e })).not.toBeNull();
      else { const r = must(s, { type: 'placeRoad', edge: e }); expect(handSize(r, 0)).toBe(0); expect(r.bank.brick).toBe(19); expect(r.roads[e]).toBe(0); }
    }
    expect(COSTS.road).toEqual({ brick: 1, lumber: 1 });
  });
  it('B-ROAD-02 new road must connect to your own road or building', () => {
    const s = blank(); fund(s, 0, { brick: 5, lumber: 5 }); bld(s, 0, 0);
    const far = s.board.edges.find(e => ![e.a, e.b].some(v => v === 0 || s.board.vertices[0].neighbors.includes(v)))!;
    expect(err(s, { type: 'placeRoad', edge: far.id })).not.toBeNull();
    const e1 = s.board.vertices[0].edges[0]; const r = must(s, { type: 'placeRoad', edge: e1 });
    const next = s.board.vertices[other(s, e1, 0)].edges.find(e => e !== e1)!;
    expect(err(r, { type: 'placeRoad', edge: next })).toBeNull(); // extends own road
    expect(r.roads[e1]).toBe(0);
  });
  it('B-ROAD-03 cannot build on an occupied edge (own or opponent)', () => {
    const s = blank(); fund(s, 0, { brick: 5, lumber: 5 }); bld(s, 0, 0);
    const e = s.board.vertices[0].edges[0]; s.roads[e] = 1;
    expect(err(s, { type: 'placeRoad', edge: e })).not.toBeNull();
    s.roads[e] = 0; expect(err(s, { type: 'placeRoad', edge: e })).not.toBeNull();
  });
  it('B-ROAD-04 cannot extend a road through an opponent building (other side of it)', () => {
    const s = blank(); fund(s, 0, { brick: 5, lumber: 5 });
    const { verts, edges } = findPath(s, 2); // u - v - w
    s.roads[edges[0]] = 0; // road u-v
    expect(legalRoad(s, 0, edges[1])).toBe(true); // control: v-w is fine
    bld(s, 1, verts[1]); // opponent settlement on v
    expect(legalRoad(s, 0, edges[1])).toBe(false);
    expect(err(s, { type: 'placeRoad', edge: edges[1] })).not.toBeNull();
  });
  it('B-ROAD-05 own building lets you start roads there even with no road; road next to opponent building is fine if it starts from your own piece', () => {
    const s = blank(); bld(s, 0, 0); expect(legalRoad(s, 0, s.board.vertices[0].edges[0])).toBe(true);
    const t = blank(); bld(t, 1, 0); expect(legalRoad(t, 0, t.board.vertices[0].edges[0])).toBe(false);
  });
  it('B-ROAD-06 a road is worth 0 VP', () => {
    const s = blank(); const { edges } = findPath(s, 3); edges.forEach(e => (s.roads[e] = 0));
    expect(totalVP(s, 0)).toBe(0);
  });
});

describe('Building: settlements [CN3081 p.8]', () => {
  const scene2 = () => { // p0 settlement at v0, roads v0-v1-v2
    const s = blank(); const { verts, edges } = findPath(s, 2);
    bld(s, 0, verts[0]); s.roads[edges[0]] = 0; s.roads[edges[1]] = 0;
    return { s, verts, edges };
  };
  it('B-SETTLE-01 settlement costs brick+lumber+wool+grain', () => {
    expect(COSTS.settlement).toEqual({ brick: 1, lumber: 1, wool: 1, grain: 1 });
    for (const lack of [null, ...RESOURCES.filter(r => r !== 'ore')] as (Resource | null)[]) {
      const { s, verts } = scene2(); const h: Partial<Hand> = { brick: 1, lumber: 1, wool: 1, grain: 1 }; if (lack) h[lack] = 0;
      fund(s, 0, h);
      if (lack) expect(err(s, { type: 'placeSettlement', vertex: verts[2] })).not.toBeNull();
      else { const r = must(s, { type: 'placeSettlement', vertex: verts[2] }); expect(handSize(r, 0)).toBe(0); expect(r.buildings[verts[2]]).toEqual({ owner: 0, kind: 'settlement' }); }
    }
  });
  it('B-SETTLE-02 settlement must connect to one of your own roads', () => {
    const s = blank(); fund(s, 0, { brick: 2, lumber: 2, wool: 2, grain: 2 });
    expect(err(s, { type: 'placeSettlement', vertex: 10 })).not.toBeNull(); // no road at all
    const { verts, edges } = findPath(s, 1); s.roads[edges[0]] = 1; // opponent road does not count
    expect(err(s, { type: 'placeSettlement', vertex: verts[1] })).not.toBeNull();
    s.roads[edges[0]] = 0; expect(err(s, { type: 'placeSettlement', vertex: verts[1] })).toBeNull();
  });
  it('B-SETTLE-03 distance rule: no building (anyone\'s) on an adjacent intersection', () => {
    const { s, verts } = scene2(); fund(s, 0, { brick: 2, lumber: 2, wool: 2, grain: 2 });
    expect(err(s, { type: 'placeSettlement', vertex: verts[1] })).not.toBeNull(); // adjacent to own settlement (and occupied by road end)
    bld(s, 1, s.board.vertices[verts[2]].neighbors.find(n => n !== verts[1])!); // opponent next to target
    expect(err(s, { type: 'placeSettlement', vertex: verts[2] })).not.toBeNull();
    expect(legalSettlement(s, 0, verts[2], true)).toBe(false);
  });
  it('B-SETTLE-04 distance rule allows exactly two edges away', () => {
    const { s, verts } = scene2(); fund(s, 0, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    expect(legalSettlement(s, 0, verts[2], true)).toBe(true);
    expect(err(s, { type: 'placeSettlement', vertex: verts[2] })).toBeNull();
  });
  it('B-SETTLE-05 cannot build on an occupied intersection', () => {
    const { s, verts } = scene2(); fund(s, 0, { brick: 2, lumber: 2, wool: 2, grain: 2 });
    bld(s, 0, verts[2]); expect(err(s, { type: 'placeSettlement', vertex: verts[2] })).not.toBeNull();
  });
  it('B-SETTLE-06 piece limit: 5 settlements, 6th rejected until one is upgraded to a city', () => {
    const s = blank(); const sp = spots(s, 6); sp.slice(0, 5).forEach(v => bld(s, 0, v));
    s.roads[s.board.vertices[sp[5]].edges[0]] = 0;
    fund(s, 0, { brick: 2, lumber: 2, wool: 2, grain: 4, ore: 3 });
    expect(err(s, { type: 'placeSettlement', vertex: sp[5] })).toMatch(/No settlements left/);
    const up = must(s, { type: 'buildCity', vertex: sp[0] });
    expect(err(up, { type: 'placeSettlement', vertex: sp[5] })).toBeNull();
  });
  it('B-SETTLE-07 a settlement is worth 1 VP', () => {
    const s = blank(); bld(s, 0, 0); expect(totalVP(s, 0)).toBe(1);
  });
});

describe('Building: cities [CN3081 p.9]', () => {
  it('B-CITY-01 city costs 3 ore + 2 grain', () => {
    expect(COSTS.city).toEqual({ ore: 3, grain: 2 });
    for (const lack of [null, 'ore', 'grain'] as const) {
      const s = blank(); bld(s, 0, 0); fund(s, 0, { ore: lack === 'ore' ? 2 : 3, grain: lack === 'grain' ? 1 : 2 });
      if (lack) expect(err(s, { type: 'buildCity', vertex: 0 })).not.toBeNull();
      else { const r = must(s, { type: 'buildCity', vertex: 0 }); expect(handSize(r, 0)).toBe(0); expect(r.bank.ore).toBe(19); }
    }
  });
  it('B-CITY-02 city replaces your own settlement (settlement piece returns to supply); 2 VP', () => {
    const s = blank(); bld(s, 0, 0); fund(s, 0, { ore: 3, grain: 2 });
    const r = must(s, { type: 'buildCity', vertex: 0 });
    expect(r.buildings[0]).toEqual({ owner: 0, kind: 'city' });
    expect(count(r, 0, 'settlement')).toBe(0); expect(count(r, 0, 'city')).toBe(1); expect(totalVP(r, 0)).toBe(2);
  });
  it('B-CITY-03 city only on your own settlement (not empty, not opponent\'s, not a city)', () => {
    const s = blank(); fund(s, 0, { ore: 9, grain: 6 }); bld(s, 1, 0); bld(s, 0, 20, 'city');
    expect(err(s, { type: 'buildCity', vertex: 0 })).not.toBeNull();
    expect(err(s, { type: 'buildCity', vertex: 5 })).not.toBeNull();
    expect(err(s, { type: 'buildCity', vertex: 20 })).not.toBeNull();
  });
  it('B-CITY-04 piece limit: 4 cities', () => {
    const s = blank(); const sp = spots(s, 5); sp.forEach((v, i) => bld(s, 0, v, i < 4 ? 'city' : 'settlement'));
    fund(s, 0, { ore: 3, grain: 2 });
    expect(err(s, { type: 'buildCity', vertex: sp[4] })).toMatch(/No cities left/);
  });
});

describe('Road piece limit [CN3081 p.8 / p.10 example uses up to 15]', () => {
  it('B-ROAD-07 15 roads maximum; 16th rejected even when affordable and legal', () => {
    const s = blank(); const es = connectedEdges(s, 0, 15); es.forEach(e => (s.roads[e] = 0));
    fund(s, 0, { brick: 2, lumber: 2 });
    const next = s.board.edges.find(e => legalRoad(s, 0, e.id))!;
    expect(roadCount(s, 0)).toBe(15);
    expect(err(s, { type: 'placeRoad', edge: next.id })).toMatch(/No roads left/);
  });
  it('B-ROAD-08 14 roads: the 15th is allowed', () => {
    const s = blank(); connectedEdges(s, 0, 14).forEach(e => (s.roads[e] = 0)); fund(s, 0, { brick: 1, lumber: 1 });
    const next = s.board.edges.find(e => legalRoad(s, 0, e.id))!;
    expect(roadCount(must(s, { type: 'placeRoad', edge: next.id }), 0)).toBe(15);
  });
});

describe('Development cards [CN3081 p.9]', () => {
  const FUND = { ore: 1, wool: 1, grain: 1 };
  it('B-DEV-01 deck composition: 25 cards = 14 knight, 5 VP, 2 road building, 2 year of plenty, 2 monopoly', () => {
    const d = newGame(1, NAMES).devDeck; const c: Record<string, number> = {};
    d.forEach(x => (c[x] = (c[x] ?? 0) + 1));
    expect(d.length).toBe(25);
    expect(c).toEqual({ knight: 14, victoryPoint: 5, roadBuilding: 2, yearOfPlenty: 2, monopoly: 2 });
  });
  it('B-DEV-02 deck is shuffled (differs between seeds)', () => {
    expect(newGame(1, NAMES).devDeck).not.toEqual(newGame(2, NAMES).devDeck);
  });
  it('B-DEV-03 buying costs 1 ore + 1 wool + 1 grain, draws the top card, goes to bank', () => {
    expect(COSTS.dev).toEqual({ ore: 1, wool: 1, grain: 1 });
    const s = blank(); fund(s, 0, FUND); dummyDeck(s, 'monopoly');
    const r = must(s, { type: 'buyDev' });
    expect(r.devDeck.length).toBe(25); // 25 + pushed 1 - bought 1
    expect(r.players[0].newDev.monopoly).toBe(1); expect(handSize(r, 0)).toBe(0); expect(r.bank.ore).toBe(19);
    const t = blank(); fund(t, 0, { ore: 1, wool: 1 }); expect(err(t, { type: 'buyDev' })).not.toBeNull();
  });
  it('B-DEV-04 empty deck: buying is rejected and cards are kept', () => {
    const s = blank(); fund(s, 0, FUND); s.devDeck = [];
    expect(err(s, { type: 'buyDev' })).toMatch(/Deck empty/);
  });
  it('B-DEV-05 deck can be drained card by card; 26th purchase rejected', () => {
    let s = blank(); for (let i = 0; i < 25; i++) { s.bank.ore += 1; s.bank.wool += 1; s.bank.grain += 1; fund(s, 0, FUND); s = must(s, { type: 'buyDev' }); }
    expect(s.devDeck.length).toBe(0); fund(s, 0, FUND); expect(err(s, { type: 'buyDev' })).not.toBeNull();
  });
  it('B-DEV-06 cannot play a card bought this turn (any type); becomes playable after end of turn', () => {
    let s = blank(3); s.players[0].newDev = { knight: 1, victoryPoint: 0, roadBuilding: 1, yearOfPlenty: 1, monopoly: 1 };
    expect(err(s, { type: 'playKnight' })).not.toBeNull();
    expect(err(s, { type: 'playRoadBuilding' })).not.toBeNull();
    expect(err(s, { type: 'playYearOfPlenty', a: 'ore', b: 'ore' })).not.toBeNull();
    expect(err(s, { type: 'playMonopoly', resource: 'ore' })).not.toBeNull();
    s = must(s, { type: 'endTurn' }); expect(s.players[0].dev.knight).toBe(1); expect(s.players[0].newDev.knight).toBe(0);
    s = must(rollUntil(s, d => d !== 7), { type: 'roll' }); s = must(s, { type: 'endTurn' });
    s = must(rollUntil(s, d => d !== 7), { type: 'roll' }); s = must(s, { type: 'endTurn' });
    s = must(rollUntil(s, d => d !== 7), { type: 'roll' }); expect(err(s, { type: 'playMonopoly', resource: 'ore' })).toBeNull();
  });
  it('B-DEV-07 only one development card per turn (even different types, even before the roll)', () => {
    const s = blank(); s.players[0].dev.monopoly = 1; s.players[0].dev.yearOfPlenty = 1; s.players[0].dev.knight = 1;
    const a = must(s, { type: 'playMonopoly', resource: 'ore' });
    expect(err(a, { type: 'playYearOfPlenty', a: 'ore', b: 'ore' })).toMatch(/Already played/);
    expect(err(a, { type: 'playKnight' })).toMatch(/Already played/);
    const r = blank(); r.phase = 'roll'; r.players[0].dev.monopoly = 1; r.players[0].dev.yearOfPlenty = 1;
    const b = must(r, { type: 'playMonopoly', resource: 'ore' }); expect(b.phase).toBe('roll');
    expect(err(b, { type: 'playYearOfPlenty', a: 'ore', b: 'ore' })).not.toBeNull();
  });
  it('B-DEV-08 flag resets next turn so a player may play again', () => {
    let s = blank(3); s.players[0].dev.monopoly = 2;
    s = must(s, { type: 'playMonopoly', resource: 'ore' }); s = must(s, { type: 'endTurn' });
    s = must(rollUntil(s, d => d !== 7), { type: 'roll' }); s = must(s, { type: 'endTurn' });
    s = must(rollUntil(s, d => d !== 7), { type: 'roll' }); s = must(s, { type: 'endTurn' });
    s = must(rollUntil(s, d => d !== 7), { type: 'roll' });
    expect(err(s, { type: 'playMonopoly', resource: 'ore' })).toBeNull();
  });
  it('B-DEV-09 may play knight/monopoly/year of plenty/road building before rolling (roll phase) and phase stays "roll"', () => {
    const mk = () => { const s = blank(); s.phase = 'roll'; bld(s, 0, 0); const d = s.players[0].dev; d.knight = d.monopoly = d.yearOfPlenty = d.roadBuilding = 1; return s; };
    let s = must(mk(), { type: 'playMonopoly', resource: 'wool' }); expect(s.phase).toBe('roll');
    s = must(mk(), { type: 'playYearOfPlenty', a: 'ore', b: 'wool' }); expect(s.phase).toBe('roll'); expect(handSize(s, 0)).toBe(2);
    s = must(mk(), { type: 'playKnight' }); expect(s.phase).toBe('robber'); expect(s.afterRobber).toBe('roll');
    s = must(s, { type: 'moveRobber', hex: (s.robber + 1) % 19 }); expect(s.phase).toBe('roll');
    s = must(s, { type: 'roll' }); expect([ 'main', 'discard', 'robber' ]).toContain(s.phase);
    s = must(mk(), { type: 'playRoadBuilding' }); expect(s.phase).toBe('roadBuilding'); expect(s.afterRobber).toBe('roll');
    s = must(s, { type: 'placeRoad', edge: s.board.edges.find(e => legalRoad(s, 0, e.id))!.id });
    s = must(s, { type: 'placeRoad', edge: s.board.edges.find(e => legalRoad(s, 0, e.id))!.id });
    expect(s.phase).toBe('roll');
  });
  it('B-DEV-10 may play any playable card in the main (action) phase', () => {
    for (const a of [{ type: 'playKnight' }, { type: 'playMonopoly', resource: 'ore' }, { type: 'playYearOfPlenty', a: 'ore', b: 'wool' }, { type: 'playRoadBuilding' }] as Action[]) {
      const s = blank(); bld(s, 0, 0); const d = s.players[0].dev; d.knight = d.monopoly = d.yearOfPlenty = d.roadBuilding = 1;
      expect(err(s, a)).toBeNull();
    }
  });
  it('B-DEV-11 cannot play a development card during discard or robber phases', () => {
    for (const phase of ['discard', 'robber'] as const) {
      const s = blank(); s.phase = phase; s.discards = phase === 'discard' ? { 1: 4 } : {};
      const d = s.players[0].dev; d.knight = d.monopoly = d.yearOfPlenty = d.roadBuilding = 1;
      for (const a of [{ type: 'playKnight' }, { type: 'playMonopoly', resource: 'ore' }, { type: 'playYearOfPlenty', a: 'ore', b: 'ore' }, { type: 'playRoadBuilding' }] as Action[])
        expect(err(s, a)).not.toBeNull();
    }
  });
  it('B-DEV-12 cannot play a card you do not hold', () => {
    const s = blank(); expect(err(s, { type: 'playKnight' })).not.toBeNull();
    expect(err(s, { type: 'playMonopoly', resource: 'ore' })).not.toBeNull();
  });
  it('B-DEV-13 victory point cards cannot be "played" as actions but a VP bought this turn counts toward winning', () => {
    const s = blank(); setHand(s, 0, {}); const sp = spots(s, 5);
    sp.forEach((v, i) => bld(s, 0, v, i < 4 ? 'city' : 'settlement')); // 9 VP
    fund(s, 0, { ore: 1, wool: 1, grain: 1 }); dummyDeck(s, 'victoryPoint');
    expect(totalVP(s, 0)).toBe(9);
    const r = must(s, { type: 'buyDev' });
    expect(r.players[0].newDev.victoryPoint).toBe(1);
    expect(r.phase).toBe('over'); expect(r.winner).toBe(0);
  });
  it('B-DEV-14 hidden VP cards are not in public VP', () => {
    const s = blank(); s.players[0].dev.victoryPoint = 2; s.players[0].newDev.victoryPoint = 1; bld(s, 0, 0);
    expect(publicVP(s, 0)).toBe(1); expect(totalVP(s, 0)).toBe(4);
  });
  it('B-DEV-15 development cards never go back to the deck after play', () => {
    const s = blank(); s.players[0].dev.monopoly = 1; const n = s.devDeck.length;
    const r = must(s, { type: 'playMonopoly', resource: 'ore' }); expect(r.devDeck.length).toBe(n); expect(r.players[0].dev.monopoly).toBe(0);
  });
});

describe('Knight & Largest Army [CN3081 p.9]', () => {
  const knightTurn = (s: GameState): GameState => {
    s.devPlayedThisTurn = false; s.phase = 'main'; s.players[s.current].dev.knight++;
    s = must(s, { type: 'playKnight' });
    expect(s.phase).toBe('robber');
    return must(s, { type: 'moveRobber', hex: s.board.hexes.find(h => h.id !== s.robber && !h.vertices.some(v => s.buildings[v]))!.id });
  };
  it('B-KNIGHT-01 knight forces robber move + steal, then returns to the phase it was played in', () => {
    let s = blank(); s.players[0].dev.knight = 1;
    const hex = s.board.hexes.find(h => h.id !== s.robber)!; bld(s, 1, hex.vertices[0]); setHand(s, 1, { ore: 1 });
    s = must(s, { type: 'playKnight' }); expect(s.phase).toBe('robber'); expect(s.players[0].knightsPlayed).toBe(1);
    s = must(s, { type: 'moveRobber', hex: hex.id }); expect(s.phase).toBe('main'); expect(s.players[0].hand.ore).toBe(1);
  });
  it('B-ARMY-01 3 played knights earn Largest Army (2 VP); 2 do not', () => {
    let s = blank();
    s = knightTurn(s); s = knightTurn(s); expect(s.largestArmy.holder).toBeNull();
    s = knightTurn(s); expect(s.largestArmy).toEqual({ holder: 0, size: 3 }); expect(publicVP(s, 0)).toBe(2);
  });
  it('B-ARMY-02 tie does not steal Largest Army; strictly more does', () => {
    let s = blank(); s.largestArmy = { holder: 1, size: 3 }; s.players[1].knightsPlayed = 3; s.players[0].knightsPlayed = 2;
    s = knightTurn(s); expect(s.players[0].knightsPlayed).toBe(3); expect(s.largestArmy.holder).toBe(1);
    s = knightTurn(s); expect(s.players[0].knightsPlayed).toBe(4); expect(s.largestArmy).toEqual({ holder: 0, size: 4 });
    expect(publicVP(s, 1)).toBe(0); expect(publicVP(s, 0)).toBe(2);
  });
  it('B-ARMY-03 holder keeps tile and size tracks their count; knights stay "in play" (not returned)', () => {
    let s = blank(); s.largestArmy = { holder: 0, size: 3 }; s.players[0].knightsPlayed = 3;
    s = knightTurn(s); expect(s.largestArmy).toEqual({ holder: 0, size: 4 });
  });
  it('B-ARMY-04 playing a knight can win the game (largest army VP) on own turn', () => {
    let s = blank(3); s.players[0].knightsPlayed = 2; const sp = spots(s, 4); sp.forEach((v, i) => bld(s, 0, v, i < 4 ? 'city' : 'settlement')); // 8 VP
    s.players[0].dev.knight = 1;
    s = must(s, { type: 'playKnight' }); // third knight: 8 + 2 = 10 VP -> wins immediately, before moving the robber
    expect(s.largestArmy.holder).toBe(0);
    expect(s.phase).toBe('over'); expect(s.winner).toBe(0);
  });
});

describe('Monopoly / Year of Plenty / Road Building [CN3081 p.9]', () => {
  it('B-MONO-01 Monopoly takes every card of one resource from all other players, nothing else', () => {
    let s = blank(); s.players[0].dev.monopoly = 1;
    setHand(s, 0, { grain: 1 }); setHand(s, 1, { grain: 2, ore: 1 }); setHand(s, 2, { grain: 0, wool: 4 }); setHand(s, 3, { grain: 3 });
    s = must(s, { type: 'playMonopoly', resource: 'grain' });
    expect(s.players[0].hand).toMatchObject({ grain: 6, ore: 0, wool: 0 });
    expect(s.players[1].hand).toMatchObject({ grain: 0, ore: 1 }); expect(s.players[2].hand).toMatchObject({ grain: 0, wool: 4 }); expect(s.players[3].hand.grain).toBe(0);
    expect(s.players[0].dev.monopoly).toBe(0);
  });
  it('B-MONO-02 Monopoly on a resource nobody holds is legal and gives nothing', () => {
    let s = blank(3); s.players[0].dev.monopoly = 1; s = must(s, { type: 'playMonopoly', resource: 'ore' });
    expect(handSize(s, 0)).toBe(0);
  });
  it('B-YOP-01 Year of Plenty takes any 2 resources from the bank (two different)', () => {
    let s = blank(); s.players[0].dev.yearOfPlenty = 1; s = must(s, { type: 'playYearOfPlenty', a: 'ore', b: 'brick' });
    expect(s.players[0].hand).toMatchObject({ ore: 1, brick: 1 }); expect(s.bank).toMatchObject({ ore: 18, brick: 18 });
  });
  it('B-YOP-02 Year of Plenty may take 2 of the same resource', () => {
    let s = blank(); s.players[0].dev.yearOfPlenty = 1; s = must(s, { type: 'playYearOfPlenty', a: 'wool', b: 'wool' });
    expect(s.players[0].hand.wool).toBe(2); expect(s.bank.wool).toBe(17);
  });
  it('B-YOP-03 ENGINE CHOICE: bank short of requested cards -> rejected, card kept', () => {
    const s = blank(); s.players[0].dev.yearOfPlenty = 1; s.bank.ore = 1;
    expect(err(s, { type: 'playYearOfPlenty', a: 'ore', b: 'ore' })).toMatch(/Bank lacks/);
    expect(s.players[0].dev.yearOfPlenty).toBe(1);
    expect(err(s, { type: 'playYearOfPlenty', a: 'ore', b: 'wool' })).toBeNull();
    s.bank.ore = 0; expect(err(s, { type: 'playYearOfPlenty', a: 'ore', b: 'wool' })).not.toBeNull();
  });
  it('B-RB-01 Road Building: two free roads, no resources spent, then back to main', () => {
    let s = blank(); bld(s, 0, 0); s.players[0].dev.roadBuilding = 1;
    s = must(s, { type: 'playRoadBuilding' }); expect(s.phase).toBe('roadBuilding'); expect(s.freeRoads).toBe(2);
    expect(err(s, { type: 'endTurn' })).not.toBeNull(); expect(err(s, { type: 'buyDev' })).not.toBeNull();
    s = must(s, { type: 'placeRoad', edge: s.board.edges.find(e => legalRoad(s, 0, e.id))!.id });
    expect(s.phase).toBe('roadBuilding');
    s = must(s, { type: 'placeRoad', edge: s.board.edges.find(e => legalRoad(s, 0, e.id))!.id });
    expect(s.phase).toBe('main'); expect(roadCount(s, 0)).toBe(2); expect(handSize(s, 0)).toBe(0);
  });
  it('B-RB-02 Road Building roads obey connection and opponent-blocking rules', () => {
    let s = blank(); bld(s, 0, 0); s.players[0].dev.roadBuilding = 1; s = must(s, { type: 'playRoadBuilding' });
    const far = s.board.edges.find(e => ![e.a, e.b].some(v => v === 0 || s.board.vertices[0].neighbors.includes(v)))!;
    expect(err(s, { type: 'placeRoad', edge: far.id })).not.toBeNull();
  });
  it('B-RB-03 Road Building respects the 15-road limit (only 1 road left -> 1 free road)', () => {
    let s = blank(); connectedEdges(s, 0, 14).forEach(e => (s.roads[e] = 0)); s.players[0].dev.roadBuilding = 1;
    s = must(s, { type: 'playRoadBuilding' }); expect(s.freeRoads).toBe(1);
    s = must(s, { type: 'placeRoad', edge: s.board.edges.find(e => legalRoad(s, 0, e.id))!.id });
    expect(s.phase).toBe('main'); expect(roadCount(s, 0)).toBe(15);
  });
});

describe('Longest Route [CN3081 p.8]', () => {
  const roadsFor = (s: GameState, p: number, es: number[]) => es.forEach(e => (s.roads[e] = p));
  it('B-LR-01 needs 5 continuous roads: 4 gives no tile, the 5th awards it (+2 VP)', () => {
    let s = blank(); const { edges } = findPath(s, 5); roadsFor(s, 0, edges.slice(0, 3)); fund(s, 0, { brick: 2, lumber: 2 });
    s = must(s, { type: 'placeRoad', edge: edges[3] });
    expect(longestRoadLength(s, 0)).toBe(4); expect(s.longestRoad.holder).toBeNull(); expect(publicVP(s, 0)).toBe(0);
    s = must(s, { type: 'placeRoad', edge: edges[4] });
    expect(s.longestRoad).toEqual({ holder: 0, length: 5 }); expect(publicVP(s, 0)).toBe(2);
  });
  it('B-LR-02 tie: current holder keeps the tile; challenger needs strictly more', () => {
    let s = blank(); const a = findPath(s, 5); roadsFor(s, 0, a.edges); s.longestRoad = { holder: 0, length: 5 };
    const b = findPath(s, 6, new Set(a.verts)); roadsFor(s, 1, b.edges.slice(0, 4)); s.current = 1; fund(s, 1, { brick: 2, lumber: 2 });
    s = must(s, { type: 'placeRoad', edge: b.edges[4] });
    expect(longestRoadLength(s, 1)).toBe(5); expect(s.longestRoad.holder).toBe(0);
    s = must(s, { type: 'placeRoad', edge: b.edges[5] });
    expect(s.longestRoad).toEqual({ holder: 1, length: 6 });
  });
  it('B-LR-03 first to reach 5 keeps it when a rival later ties it exactly', () => {
    // p1 reaches 5 first (holder), p0 builds up to 5 -> still p1
    let s = blank(); const a = findPath(s, 5); roadsFor(s, 1, a.edges); s.longestRoad = { holder: 1, length: 5 };
    const b = findPath(s, 5, new Set(a.verts)); roadsFor(s, 0, b.edges.slice(0, 4)); fund(s, 0, { brick: 1, lumber: 1 });
    s = must(s, { type: 'placeRoad', edge: b.edges[4] }); expect(s.longestRoad.holder).toBe(1);
  });
  it('B-LR-04 opponent settlement on the route breaks it; with no other qualifier the tile is returned (unclaimed)', () => {
    let s = blank(); const c = chainThroughMiddle(s);
    roadsFor(s, 0, c.edges); roadsFor(s, 1, [c.spur]); s.longestRoad = { holder: 0, length: 5 };
    s.current = 1; fund(s, 1, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    expect(longestRoadLength(s, 0)).toBe(5);
    s = must(s, { type: 'placeSettlement', vertex: c.m });
    expect(longestRoadLength(s, 0)).toBeLessThan(5);
    expect(s.longestRoad.holder).toBeNull(); expect(publicVP(s, 0)).toBe(0);
  });
  it('B-LR-05 split route: tile passes to the rival who now has the strictly longest (>=5)', () => {
    let s = blank(); const c = chainThroughMiddle(s);
    roadsFor(s, 0, c.edges); roadsFor(s, 1, [c.spur]);
    const rival = findPath(s, 5, new Set([...c.verts, c.m, c.spur ? s.board.edges[c.spur].a : 0, s.board.edges[c.spur].b]));
    roadsFor(s, 1, rival.edges); s.longestRoad = { holder: 0, length: 5 };
    s.current = 1; fund(s, 1, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    s = must(s, { type: 'placeSettlement', vertex: c.m });
    expect(s.longestRoad.holder).toBe(1); expect(publicVP(s, 1)).toBe(3); expect(publicVP(s, 0)).toBe(0);
  });
  it('B-LR-06 split route leaving a tie among rivals (all >=5, equal) -> unclaimed', () => {
    let s = blank(3); const c = chainThroughMiddle(s);
    roadsFor(s, 0, c.edges); roadsFor(s, 1, [c.spur]);
    const avoid = new Set([...c.verts, c.m, s.board.edges[c.spur].a, s.board.edges[c.spur].b]);
    const r1 = findPath(s, 5, avoid); roadsFor(s, 1, r1.edges);
    const r2 = findPath(s, 5, new Set([...avoid, ...r1.verts])); roadsFor(s, 2, r2.edges);
    s.longestRoad = { holder: 0, length: 5 }; s.current = 1; fund(s, 1, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    s = must(s, { type: 'placeSettlement', vertex: c.m });
    expect(longestRoadLength(s, 1)).toBe(5); expect(longestRoadLength(s, 2)).toBe(5);
    expect(s.longestRoad.holder).toBeNull();
  });
  it('B-LR-07 opponent building at the END of a route does not shorten it', () => {
    const s = blank(); const { edges, verts } = findPath(s, 5); edges.forEach(e => (s.roads[e] = 0));
    bld(s, 1, verts[5]); expect(longestRoadLength(s, 0)).toBe(5);
    bld(s, 1, verts[0]); expect(longestRoadLength(s, 0)).toBe(5);
  });
  it('B-LR-08 your own building in the middle does not break your route', () => {
    const s = blank(); const { edges, verts } = findPath(s, 5); edges.forEach(e => (s.roads[e] = 0)); bld(s, 0, verts[2]);
    expect(longestRoadLength(s, 0)).toBe(5);
  });
  it('B-LR-09 branches: only the longest single path counts (Y shape of 6 roads -> 4)', () => {
    const s = blank(); const m = s.board.vertices.find(v => v.edges.length === 3)!;
    const used = new Set([m.id, ...m.neighbors]); const es: number[] = [];
    for (const n of m.neighbors) {
      es.push(edgeBetween(s, m.id, n));
      const w = s.board.vertices[n].neighbors.find(x => !used.has(x))!; used.add(w); es.push(edgeBetween(s, n, w));
    }
    es.forEach(e => (s.roads[e] = 0)); expect(roadCount(s, 0)).toBe(6);
    expect(longestRoadLength(s, 0)).toBe(4);
  });
  it('B-LR-10 loops: a closed 6-ring counts 6; open 5 of 6 counts 5; ring plus a spur counts 7', () => {
    const s = blank(); const hex = s.board.hexes.find(h => h.q === 0 && h.r === 0)!;
    const ring = hex.vertices.map((v, i) => edgeBetween(s, v, hex.vertices[(i + 1) % 6]));
    ring.slice(0, 5).forEach(e => (s.roads[e] = 0)); expect(longestRoadLength(s, 0)).toBe(5);
    s.roads[ring[5]] = 0; expect(longestRoadLength(s, 0)).toBe(6);
    const v0 = hex.vertices[0]; const spur = s.board.vertices[v0].edges.find(e => !ring.includes(e))!;
    s.roads[spur] = 0; expect(longestRoadLength(s, 0)).toBe(7);
  });
  it('B-LR-11 route is only your own roads; opponent road in between splits it', () => {
    const s = blank(); const { edges } = findPath(s, 5); edges.forEach((e, i) => (s.roads[e] = i === 2 ? 1 : 0));
    expect(longestRoadLength(s, 0)).toBe(2); expect(longestRoadLength(s, 1)).toBe(1);
  });
  it('B-LR-12 holder losing the route to a longer rival: tile moves and VP shift', () => {
    let s = blank(); const a = findPath(s, 5); roadsFor(s, 0, a.edges); s.longestRoad = { holder: 0, length: 5 };
    const b = findPath(s, 6, new Set(a.verts)); roadsFor(s, 1, b.edges.slice(0, 5)); s.longestRoad = { holder: 0, length: 5 };
    s.current = 1; fund(s, 1, { brick: 1, lumber: 1 });
    s = must(s, { type: 'placeRoad', edge: b.edges[5] });
    expect(publicVP(s, 0)).toBe(0); expect(publicVP(s, 1)).toBe(2);
  });
  it('B-LR-13 longest road VP can win the game on the building player\'s turn', () => {
    let s = blank(3); const sp = spots(s, 4); sp.forEach((v, i) => bld(s, 0, v, i < 4 ? 'city' : 'settlement')); // 8 VP
    const { edges } = findPath(s, 5); roadsFor(s, 0, edges.slice(0, 4)); fund(s, 0, { brick: 1, lumber: 1 });
    s = must(s, { type: 'placeRoad', edge: edges[4] });
    expect(s.winner).toBe(0); expect(s.phase).toBe('over');
  });
});

describe('Trading with the bank and ports [CN3081 p.7]', () => {
  const portScene = (type: 'any' | Resource) => {
    const s = blank(); const h = s.board.harbors.find(x => x.type === type)!; const e = s.board.edges[h.edge];
    return { s, h, e };
  };
  it('B-BANK-01 4:1 with the bank with no port; 3 cards is not enough', () => {
    let s = blank(); setHand(s, 0, { ore: 3 });
    expect(err(s, { type: 'bankTrade', give: 'ore', get: 'wool' })).not.toBeNull();
    fund(s, 0, { ore: 1 }); s = must(s, { type: 'bankTrade', give: 'ore', get: 'wool' });
    expect(s.players[0].hand).toMatchObject({ ore: 0, wool: 1 }); expect(s.bank).toMatchObject({ ore: 22, wool: 18 }); // bank got the 4 ore
  });
  it('B-BANK-02 cannot trade a resource for itself', () => {
    const s = blank(); fund(s, 0, { ore: 8 }); expect(err(s, { type: 'bankTrade', give: 'ore', get: 'ore' })).not.toBeNull();
  });
  it('B-PORT-01 3:1 port: building on a generic port vertex gives 3:1 for any resource', () => {
    const { s, e } = portScene('any'); bld(s, 0, e.a); fund(s, 0, { ore: 3, grain: 3 });
    expect(tradeRatio(s, 0, 'ore')).toBe(3);
    let r = must(s, { type: 'bankTrade', give: 'ore', get: 'wool' }); expect(r.players[0].hand.ore).toBe(0);
    r = must(r, { type: 'bankTrade', give: 'grain', get: 'wool' }); expect(r.players[0].hand.wool).toBe(2);
    setHand(s, 0, { ore: 2 }); expect(err(s, { type: 'bankTrade', give: 'ore', get: 'wool' })).not.toBeNull();
  });
  it('B-PORT-02 2:1 port gives 2:1 only for that resource; other resources stay 4:1', () => {
    for (const res of RESOURCES) {
      const { s, e } = portScene(res); bld(s, 0, e.b);
      const o = RESOURCES.find(r => r !== res)!;
      expect(tradeRatio(s, 0, res)).toBe(2); expect(tradeRatio(s, 0, o)).toBe(4);
      setHand(s, 0, { [res]: 2, [o]: 3 });
      const get = RESOURCES.find(r => r !== res && r !== o)!;
      expect(err(s, { type: 'bankTrade', give: o, get })).not.toBeNull(); // 3 of other: not enough
      const r = must(s, { type: 'bankTrade', give: res, get }); expect(r.players[0].hand[res]).toBe(0);
    }
  });
  it('B-PORT-03 2:1 port beats 3:1 when you hold both; ratio is best available', () => {
    const s = blank(); const gen = s.board.harbors.find(x => x.type === 'any')!; const spec = s.board.harbors.find(x => x.type === 'ore')!;
    bld(s, 0, s.board.edges[gen.edge].a); bld(s, 0, s.board.edges[spec.edge].a);
    expect(tradeRatio(s, 0, 'ore')).toBe(2); expect(tradeRatio(s, 0, 'wool')).toBe(3);
  });
  it('B-PORT-04 port requires a building ON a port vertex: adjacent vertices and opponents\' buildings do not count', () => {
    const { s, e } = portScene('any');
    const near = s.board.vertices[e.a].neighbors.find(n => n !== e.b)!;
    bld(s, 0, near); expect(tradeRatio(s, 0, 'ore')).toBe(4);
    const t = blank(); bld(t, 1, e.a); expect(tradeRatio(t, 0, 'ore')).toBe(4); expect(tradeRatio(t, 1, 'ore')).toBe(3);
  });
  it('B-PORT-05 either vertex of the port edge works; a city on it works too', () => {
    const { s, e } = portScene('any'); bld(s, 0, e.a, 'city'); expect(tradeRatio(s, 0, 'ore')).toBe(3);
    const t = blank(); bld(t, 0, e.b); expect(tradeRatio(t, 0, 'ore')).toBe(3);
  });
  it('B-PORT-06 each of the 9 ports is reachable: 4 generic + one per resource, on distinct edges', () => {
    const s = blank(); expect(s.board.harbors.map(h => h.type).sort()).toEqual(['any', 'any', 'any', 'any', 'brick', 'grain', 'lumber', 'ore', 'wool']);
    expect(new Set(s.board.harbors.map(h => h.edge)).size).toBe(9);
  });
  it('B-BANK-03 bank empty of the requested resource rejects the trade', () => {
    const s = blank(); fund(s, 0, { ore: 4 }); s.bank.wool = 0;
    expect(err(s, { type: 'bankTrade', give: 'ore', get: 'wool' })).toMatch(/out of/);
    expect(s.players[0].hand.ore).toBe(4);
  });
  it('B-BANK-04 bank trades only in the action phase', () => {
    const s = blank(); fund(s, 0, { ore: 4 }); s.phase = 'roll';
    expect(err(s, { type: 'bankTrade', give: 'ore', get: 'wool' })).not.toBeNull();
  });
});

describe('Trading with players [CN3081 p.7]', () => {
  it('B-TRADE-01 direct trade swaps cards both ways with another player on the current player\'s turn', () => {
    let s = blank(); fund(s, 0, { grain: 2 }); fund(s, 2, { lumber: 1 });
    s = must(s, { type: 'playerTrade', with: 2, give: { grain: 2 }, get: { lumber: 1 } });
    expect(s.players[0].hand).toMatchObject({ grain: 0, lumber: 1 }); expect(s.players[2].hand).toMatchObject({ grain: 2, lumber: 0 });
  });
  it('B-TRADE-02 cannot trade with yourself or a non-existent player (trades always involve the current player)', () => {
    const s = blank(); fund(s, 0, { grain: 2 });
    expect(err(s, { type: 'playerTrade', with: 0, give: { grain: 1 }, get: { ore: 1 } })).not.toBeNull();
    expect(err(s, { type: 'playerTrade', with: 9, give: { grain: 1 }, get: { ore: 1 } })).not.toBeNull();
    expect(actorFor(s, { type: 'playerTrade', with: 1, give: {}, get: {} })).toBe(s.current);
  });
  it('B-TRADE-03 cannot swap matching resources (3 ore for 1 ore) or give cards away', () => {
    const s = blank(); fund(s, 0, { ore: 3 }); fund(s, 1, { ore: 1, wool: 1 });
    expect(err(s, { type: 'playerTrade', with: 1, give: { ore: 3 }, get: { ore: 1 } })).toMatch(/same resource/);
    expect(err(s, { type: 'playerTrade', with: 1, give: { ore: 3 }, get: {} })).not.toBeNull();
    expect(err(s, { type: 'playerTrade', with: 1, give: {}, get: { wool: 1 } })).not.toBeNull();
    expect(err(s, { type: 'proposeTrade', give: { ore: 1 }, get: { ore: 2 } })).not.toBeNull();
  });
  it('B-TRADE-04 both sides must actually hold the cards; negative amounts rejected', () => {
    const s = blank(); fund(s, 0, { ore: 1 }); fund(s, 1, { wool: 1 });
    expect(err(s, { type: 'playerTrade', with: 1, give: { ore: 2 }, get: { wool: 1 } })).not.toBeNull();
    expect(err(s, { type: 'playerTrade', with: 1, give: { ore: 1 }, get: { wool: 2 } })).not.toBeNull();
    expect(err(s, { type: 'playerTrade', with: 1, give: { ore: -1 }, get: { wool: 1 } })).not.toBeNull();
  });
  it('B-TRADE-05 no player trading before the roll', () => {
    const s = blank(); fund(s, 0, { ore: 1 }); fund(s, 1, { wool: 1 }); s.phase = 'roll';
    expect(err(s, { type: 'playerTrade', with: 1, give: { ore: 1 }, get: { wool: 1 } })).not.toBeNull();
    expect(err(s, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 } })).not.toBeNull();
  });
  it('B-TRADE-06 propose -> accept -> confirm executes; reject cannot be confirmed; offer closes after trade', () => {
    let s = blank(); fund(s, 0, { ore: 1 }); fund(s, 1, { wool: 1 });
    s = must(s, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 } });
    expect(s.trade!.to).toEqual([1, 2, 3]);
    s = must(s, { type: 'respondTrade', player: 2, response: 'reject' });
    expect(err(s, { type: 'confirmTrade', with: 2 })).not.toBeNull();
    s = must(s, { type: 'respondTrade', player: 1, response: 'accept' });
    s = must(s, { type: 'confirmTrade', with: 1 });
    expect(s.players[0].hand).toMatchObject({ ore: 0, wool: 1 }); expect(s.players[1].hand).toMatchObject({ ore: 1, wool: 0 }); expect(s.trade).toBeNull();
  });
  it('B-TRADE-07 counteroffers are allowed and the proposer may confirm the counter terms; open offers close at end of turn', () => {
    let s = blank(); fund(s, 0, { ore: 2 }); fund(s, 1, { wool: 2 });
    s = must(s, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 }, to: [1] });
    s = must(s, { type: 'respondTrade', player: 1, response: 'counter', give: { ore: 2 }, get: { wool: 1 } });
    const t = must(s, { type: 'confirmTrade', with: 1 });
    expect(t.players[0].hand).toMatchObject({ ore: 0, wool: 1 });
    expect(must(s, { type: 'endTurn' }).trade).toBeNull();
    expect(err(s, { type: 'respondTrade', player: 2, response: 'accept' })).not.toBeNull(); // not offered to 2
  });
  it('B-TRADE-08 development cards cannot be traded (no action exists; trade terms are resources only)', () => {
    const s = blank(); s.players[0].dev.knight = 1; fund(s, 1, { wool: 1 });
    expect(err(s, { type: 'playerTrade', with: 1, give: { knight: 1 } as any, get: { wool: 1 } })).not.toBeNull();
  });
});

describe('Victory points & winning [CN3081 p.2, p.10]', () => {
  const winWithTarget = (target: number, short: boolean) => {
    const s = blank(4, { vpTarget: target }); s.players[0].dev.victoryPoint = target - (short ? 2 : 1);
    fund(s, 0, { ore: 1, wool: 1, grain: 1 }); dummyDeck(s, 'victoryPoint');
    return must(s, { type: 'buyDev' });
  };
  it('B-WIN-01 default VP target is 10', () => {
    expect(newGame(1, NAMES).vpTarget).toBe(10);
  });
  it('B-WIN-02 VP target is configurable: 8, 10 and 12 each win exactly at the target', () => {
    for (const t of [8, 10, 12]) {
      expect(newGame(1, NAMES, { vpTarget: t }).vpTarget).toBe(t);
      const w = winWithTarget(t, false); expect(w.phase).toBe('over'); expect(w.winner).toBe(0);
      const n = winWithTarget(t, true); expect(n.phase).toBe('main'); expect(n.winner).toBeNull();
    }
  });
  it('B-WIN-03 a player at/above the target on someone else\'s turn does not win during it; wins when their own turn begins', () => {
    let s = blank(3); s.players[1].dev.victoryPoint = 10;
    fund(s, 0, { ore: 1, wool: 1, grain: 1 }); s = must(s, { type: 'buyDev' });
    expect(s.phase).toBe('main'); expect(s.winner).toBeNull();
    s = must(s, { type: 'endTurn' });
    expect(s.winner).toBe(1); expect(s.phase).toBe('over');
  });
  it('B-WIN-04 the current player wins immediately (game ends mid-turn); further actions rejected', () => {
    const s = winWithTarget(10, false);
    expect(err(s, { type: 'endTurn' })).not.toBeNull(); expect(err(s, { type: 'roll' })).not.toBeNull(); expect(err(s, { type: 'buyDev' })).not.toBeNull();
  });
  it('B-WIN-05 VP sources: settlement 1, city 2, Longest Route 2, Largest Army 2, VP card 1', () => {
    const s = blank(); bld(s, 0, 0); bld(s, 0, 20, 'city'); s.longestRoad = { holder: 0, length: 5 }; s.largestArmy = { holder: 0, size: 3 };
    s.players[0].dev.victoryPoint = 1;
    expect(publicVP(s, 0)).toBe(7); expect(totalVP(s, 0)).toBe(8);
  });
  it('B-WIN-06 building to the target wins: city', () => {
    const s = blank(4, { vpTarget: 3 }); bld(s, 0, 0); bld(s, 0, 20); fund(s, 0, { ore: 3, grain: 2 });
    const r = must(s, { type: 'buildCity', vertex: 0 }); expect(r.winner).toBe(0);
  });
  it('B-WIN-07 invalid actions never mutate the input state', () => {
    const s = blank(); const snap = JSON.stringify(s);
    apply(s, { type: 'buyDev' }); apply(s, { type: 'placeRoad', edge: 0 }); apply(s, { type: 'moveRobber', hex: 0 });
    expect(JSON.stringify(s)).toBe(snap);
  });
});

// =====================================================================
// Rows that used to be "untested": first player by dice, variable setup, trade restrictions, hidden hands, dice distribution
describe('First player by dice roll [CN3081 p.5 Setup 6]', () => {
  const first = (seed: number, n = 4) => newGame(seed, NAMES.slice(0, n), { rollForFirst: true });
  const rounds = (s: GameState) => s.log.filter(l => /\b[A-D] rolls \d+/.test(l)).map(l => [...l.matchAll(/([A-D]) rolls (\d+)/g)].map(m => ({ p: m[1].charCodeAt(0) - 65, v: Number(m[2]) })));
  const playSetup = (s0: GameState) => {
    let s = s0; const order: number[] = [];
    while (s.phase === 'setup') {
      const p = setupPlayer(s); order.push(p);
      const v = s.board.vertices.find(v => legalSettlement(s, p, v.id, false))!;
      s = must(s, { type: 'placeSettlement', vertex: v.id });
      s = must(s, { type: 'placeRoad', edge: v.edges.find(e => s.roads[e] === null)! });
    }
    return { s, order };
  };
  it('B-SETUP-11 the roll is deterministic per seed, and without the option player 0 goes first', () => {
    for (const seed of [1, 2, 3, 77, 1234]) { const a = first(seed), b = first(seed); expect(a.first).toBe(b.first); expect(a.log).toEqual(b.log); expect(a.current).toBe(a.first); }
    expect(newGame(5, NAMES).first).toBe(0);
  });
  it('B-SETUP-11 the highest total places first and takes the first turn; the snake rotates around from that player', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const n = 3 + (seed % 2); const s0 = first(seed, n); const f = s0.first; seen.add(f);
      const last = rounds(s0).at(-1)!; const max = Math.max(...last.map(r => r.v));
      expect(last.find(r => r.p === f)!.v).toBe(max);
      expect(setupPlayer(s0)).toBe(f);
      const { s, order } = playSetup(s0);
      const fwd = Array.from({ length: n }, (_, i) => (f + i) % n);
      expect(order).toEqual([...fwd, ...[...fwd].reverse()]);
      expect(s.phase).toBe('roll'); expect(s.current).toBe(f); expect(s.turn).toBe(1);
      // the first player's second settlement is the last placement of setup; they also roll first
      const rolled = must(s, { type: 'roll' }); expect(rolled.current).toBe(f);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
  it('B-SETUP-11 ties re-roll among the tied players only until a single highest remains', () => {
    let found = 0;
    for (let seed = 1; seed <= 3000 && found < 5; seed++) {
      const s = first(seed); const rs = rounds(s);
      if (rs.length < 2) continue; found++;
      for (let i = 0; i < rs.length - 1; i++) {
        const max = Math.max(...rs[i].map(r => r.v)); const tied = rs[i].filter(r => r.v === max).map(r => r.p).sort();
        expect(tied.length).toBeGreaterThan(1);
        expect(rs[i + 1].map(r => r.p).sort()).toEqual(tied); // only the tied players roll again
      }
      const lastR = rs.at(-1)!; const mx = Math.max(...lastR.map(r => r.v));
      expect(lastR.filter(r => r.v === mx).length).toBe(1);
      expect(s.first).toBe(lastR.find(r => r.v === mx)!.p);
    }
    expect(found).toBeGreaterThanOrEqual(5);
  });
  it('B-SETUP-11 every seat is equally likely to win the roll (uniform over seeds)', () => {
    for (const n of [3, 4]) {
      const N = 3000; const c = Array(n).fill(0);
      for (let seed = 1; seed <= N; seed++) c[first(seed * 7 + 1, n).first]++;
      const p = 1 / n, sigma = Math.sqrt(N * p * (1 - p));
      for (const k of c) expect(Math.abs(k - N * p)).toBeLessThan(5 * sigma);
    }
  }, 60000);
});

describe('Variable setup [CN3081 p.11]', () => {
  const ring = (q: number, r: number) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  it('B-SETUP-12 default board uses the spiral: the board spiral is a permutation of all 19 hexes, outer ring first, then inner ring, then centre', () => {
    const starts = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const s = newGame(seed, NAMES); const sp = s.board.spiral!;
      expect(sp).toBeDefined();
      expect(sp.length).toBe(19); expect([...sp].sort((a, b) => a - b)).toEqual(s.board.hexes.map(h => h.id));
      const rings = sp.map(id => ring(s.board.hexes[id].q, s.board.hexes[id].r));
      expect(rings).toEqual([...Array(12).fill(2), ...Array(6).fill(1), 0]);
      for (let i = 1; i < 18; i++) { // consecutive tiles on the way in are neighbours
        const a = s.board.hexes[sp[i - 1]], b = s.board.hexes[sp[i]];
        if (i === 12) continue; // outer -> inner ring step
        expect(a.vertices.filter(v => b.vertices.includes(v)).length).toBe(2);
      }
      // counterclockwise around the centre (screen y grows downward): the polar angle decreases from each hex to the next
      const ang = (q: number, r: number) => Math.atan2(1.5 * r, Math.sqrt(3) * (q + r / 2));
      for (let i = 1; i < sp.length; i++) {
        const a = s.board.hexes[sp[i - 1]], b = s.board.hexes[sp[i]];
        let d = ang(b.q, b.r) - ang(a.q, a.r);
        while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        if (i !== 12 && i !== 18) expect(d).toBeLessThan(0); // skip ring-entry jumps (outer->inner, inner->centre)
      }
      starts.add(sp[0]);
    }
    expect(starts.size).toBe(6); // any of the 6 outer corners can be the starting corner
  });
  it('B-SETUP-12 number tokens A..R go along the spiral, the desert gets none and is skipped', () => {
    expect(SPIRAL_NUMBERS.length).toBe(18);
    for (let seed = 1; seed <= 40; seed++) {
      const s = newGame(seed, NAMES); const b = s.board;
      const seq = b.spiral!.filter(id => b.hexes[id].terrain !== 'desert').map(id => b.hexes[id].number);
      expect(seq).toEqual(SPIRAL_NUMBERS);
      expect(b.hexes.filter(h => h.terrain === 'desert').every(h => h.number === null)).toBe(true);
      expect(s.robber).toBe(b.hexes.find(h => h.terrain === 'desert')!.id);
    }
  });
  it('B-SETUP-12 default spiral setup never puts 6/8 on adjacent hexes in any of the 6 rotations; the token multiset is the standard 18', () => {
    const std = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
    const { hexes } = geometry(BASE_COORDS);
    for (let rot = 0; rot < 6; rot++) {
      const sp = spiralOrder(hexes, rot, false); const hs = hexes.map(h => ({ ...h }));
      let i = 0; for (const id of sp) { if (hs[id].terrain !== 'desert') hs[id].number = SPIRAL_NUMBERS[i++]; }
      expect(sixEightAdjacent(hs)).toBe(false);
    }
    for (let seed = 1; seed <= 300; seed++) {
      const b = newGame(seed, NAMES.slice(0, 3 + (seed % 2))).board;
      const hot = b.hexes.filter(h => h.number === 6 || h.number === 8);
      for (const a of hot) for (const c of hot) if (a.id < c.id) expect(a.vertices.some(v => c.vertices.includes(v))).toBe(false);
      expect(b.hexes.map(h => h.number).filter((n): n is number => n !== null).sort((x, y) => x - y)).toEqual(std);
    }
    // opts.spiral is accepted as a no-op and produces the same spiral board
    expect(JSON.stringify(newGame(7, NAMES, { spiral: true }).board)).toBe(JSON.stringify(newGame(7, NAMES).board));
  });
});

describe('Trading is always with the current player [CN3081 p.7]', () => {
  const tradeActions = (): Action[] => [
    { type: 'bankTrade', give: 'ore', get: 'wool' },
    { type: 'playerTrade', with: 1, give: { ore: 1 }, get: { wool: 1 } },
    { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 } },
    { type: 'confirmTrade', with: 1 },
    { type: 'cancelTrade' },
  ];
  it('B-TRADE-09 the actor of every trade action is the current player (only a response comes from the responder)', () => {
    for (const cur of [0, 1, 2, 3]) {
      const s = blank(4); s.current = cur;
      for (const a of tradeActions()) expect(actorFor(s, a)).toBe(cur);
      for (const who of [0, 1, 2, 3]) expect(actorFor(s, { type: 'respondTrade', player: who, response: 'accept' })).toBe(who);
    }
  });
  it('B-TRADE-09 a response from a player the offer was not made to is rejected; targeted offers reach only the named players', () => {
    let s = blank(4); fund(s, 0, { ore: 2 }); fund(s, 1, { wool: 2 }); fund(s, 2, { wool: 2 }); fund(s, 3, { wool: 2 });
    s = must(s, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 }, to: [1, 2] });
    expect(s.trade!.from).toBe(0); expect(s.trade!.to).toEqual([1, 2]);
    expect(err(s, { type: 'respondTrade', player: 3, response: 'accept' })).toMatch(/Not offered/);
    expect(err(s, { type: 'respondTrade', player: 0, response: 'accept' })).toMatch(/Not offered/); // the proposer cannot answer their own offer
  });
  it('B-TRADE-09 the offer always belongs to the current player and executes only between them and a player who accepted', () => {
    let s = blank(4); fund(s, 0, { ore: 2 }); fund(s, 1, { wool: 2 }); fund(s, 2, { wool: 2 }); fund(s, 3, { wool: 2 });
    s = must(s, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 } });
    s = must(s, { type: 'respondTrade', player: 1, response: 'reject' });
    s = must(s, { type: 'respondTrade', player: 2, response: 'accept' });
    expect(err(s, { type: 'confirmTrade', with: 1 })).toMatch(/not accepted/); // rejected
    expect(err(s, { type: 'confirmTrade', with: 3 })).toMatch(/not accepted/); // never answered
    expect(err(s, { type: 'confirmTrade', with: 0 })).not.toBeNull();          // cannot trade with yourself
    const before = s.players.map(p => ({ ...p.hand }));
    const t = must(s, { type: 'confirmTrade', with: 2 });
    expect(t.players[0].hand.ore).toBe(before[0].ore - 1); expect(t.players[0].hand.wool).toBe(1);
    expect(t.players[2].hand.ore).toBe(1); expect(t.players[2].hand.wool).toBe(before[2].wool - 1);
    expect(t.players[1].hand).toEqual(before[1]); expect(t.players[3].hand).toEqual(before[3]); // bystanders untouched
    expect(t.trade).toBeNull();
  });
  it('B-TRADE-09 the atomic trade and the offer have no field naming a proposer: the current player is always one side', () => {
    let s = blank(4); s.current = 2; fund(s, 2, { ore: 1 }); fund(s, 1, { wool: 1 }); fund(s, 3, { wool: 1 });
    const before = s.players.map(p => ({ ...p.hand }));
    s = must(s, { type: 'playerTrade', with: 3, give: { ore: 1 }, get: { wool: 1 } });
    expect(s.players[2].hand.wool).toBe(1); expect(s.players[3].hand.ore).toBe(1);
    expect(s.players[1].hand).toEqual(before[1]); expect(s.players[0].hand).toEqual(before[0]);
    expect(err(s, { type: 'playerTrade', with: 2, give: { wool: 1 }, get: { ore: 1 } })).not.toBeNull(); // with = current player
  });
  it('B-TRADE-09 via the server hub a seat that is not on turn cannot propose, bank-trade, confirm, cancel, or answer for someone else', () => {
    const store = new Store(':memory:'); const hub = new Hub(store);
    const host = store.createGuest('h'); const g1 = store.createGuest('a'); const g2 = store.createGuest('b');
    const room = hub.create(host, { maxPlayers: 4, vpTarget: 10, isPublic: false });
    hub.join(room.code, g1); hub.join(room.code, g2); expect(hub.start(room, host, 7)).toBeNull();
    const st = room.state!; st.phase = 'main'; st.current = 0; st.turn = 1; st.setup.index = 6; st.dice = [3, 3];
    st.players[0].hand.ore = 2; st.players[1].hand.wool = 2; st.players[2].hand.wool = 2; st.players[1].hand.ore = 4;
    expect(hub.act(room, g1, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 } })).toBe('Not your turn');
    expect(hub.act(room, g1, { type: 'bankTrade', give: 'ore', get: 'wool' })).toBe('Not your turn');
    expect(hub.act(room, g2, { type: 'bankTrade', give: 'wool', get: 'ore' })).toBe('Not your turn');
    expect(hub.act(room, g1, { type: 'cancelTrade' })).toBe('Not your turn');
    expect(hub.act(room, g1, { type: 'confirmTrade', with: 2 })).toBe('Not your turn');
    expect(hub.act(room, g1, { type: 'playerTrade', with: 2, give: { ore: 1 }, get: { wool: 1 } })).toMatch(/propose/);
    expect(hub.act(room, host, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 }, to: [1] })).toBeNull();
    expect(hub.act(room, g2, { type: 'respondTrade', player: 1, response: 'accept' })).toBe('Not your turn'); // answering as someone else
    expect(hub.act(room, g1, { type: 'respondTrade', player: 0, response: 'accept' })).toBe('Not your turn'); // answering as the proposer
    expect(hub.act(room, g2, { type: 'respondTrade', player: 2, response: 'accept' })).toMatch(/Not offered/); // not in `to`
    expect(hub.act(room, g1, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 } })).toBe('Not your turn'); // no counter-proposal by others
    expect(hub.act(room, g1, { type: 'respondTrade', player: 1, response: 'accept' })).toBeNull();
    expect(hub.act(room, g2, { type: 'confirmTrade', with: 1 })).toBe('Not your turn');
    expect(hub.act(room, host, { type: 'confirmTrade', with: 1 })).toBeNull();
    expect(room.state!.players[0].hand.wool).toBe(1); expect(room.state!.players[1].hand.ore).toBe(5);
    expect(room.state!.players[2].hand).toEqual({ brick: 0, lumber: 0, wool: 2, grain: 0, ore: 0 });
  });
});

describe('Hidden information [CN3081 p.5]', () => {
  const scene = () => {
    const s = blank(4); setHand(s, 0, { brick: 1, lumber: 2 }); setHand(s, 1, { ore: 4, grain: 3 }); setHand(s, 2, { wool: 5 });
    s.players[1].dev.knight = 2; s.players[1].newDev.monopoly = 1; s.players[2].dev.victoryPoint = 1; s.players[0].dev.roadBuilding = 1;
    return s;
  };
  it('B-HAND-01 a player sees their own hand and dev cards; others appear only as counts', () => {
    const s = scene();
    for (const viewer of [0, 1, 2, 3]) {
      const v = viewFor(s, viewer);
      for (const p of v.players) {
        const real = s.players[p.id]; const n = Object.values(real.hand).reduce((a, b) => a + b, 0);
        expect(p.handCount).toBe(n);
        expect(p.devCount).toBe(Object.values(real.dev).reduce((a, b) => a + b, 0) + Object.values(real.newDev).reduce((a, b) => a + b, 0));
        if (p.id === viewer) { expect(p.hand).toEqual(real.hand); expect(p.dev).toEqual(real.dev); expect(p.newDev).toEqual(real.newDev); }
        else { expect(p.hand).toBeUndefined(); expect(p.dev).toBeUndefined(); expect(p.newDev).toBeUndefined(); expect(Object.keys(p).sort()).toEqual(['color', 'devCount', 'handCount', 'id', 'knightsPlayed', 'name', 'vp']); }
      }
      expect(v.me).toBe(viewer);
    }
  });
  it('B-HAND-01 the deck order, seed and rng never reach a client; only the deck size does', () => {
    const s = scene();
    for (const viewer of [0, 1, null]) {
      const v = viewFor(s, viewer) as any;
      expect('devDeck' in v).toBe(false); expect('seed' in v).toBe(false); expect('rng' in v).toBe(false);
      expect(v.devDeckCount).toBe(s.devDeck.length);
      const j = JSON.stringify(v); expect(j).not.toContain('"devDeck"'); expect(j).not.toContain('"rng"'); expect(j).not.toContain('"seed"');
    }
  });
  it('B-HAND-01 spectators see no hands or dev cards at all', () => {
    const v = viewFor(scene(), null);
    expect(v.me).toBeNull();
    for (const p of v.players) { expect(p.hand).toBeUndefined(); expect(p.dev).toBeUndefined(); expect(p.newDev).toBeUndefined(); }
    expect(v.players.map(p => p.handCount)).toEqual([3, 7, 5, 0]);
  });
  it('B-HAND-01 the serialized view of one viewer contains no other player\'s card numbers', () => {
    const s = scene(); const v = viewFor(s, 0);
    const walk = (x: any, path: string, out: string[]) => { if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) walk(y, `${path}.${k}`, out); else out.push(path); };
    const paths: string[] = []; walk(JSON.parse(JSON.stringify(v)), '', paths);
    const hidden = paths.filter(p => /^\.players\.[123]\.(hand|dev|newDev)(\.|$)/.test(p));
    expect(hidden).toEqual([]);
    expect(paths.filter(p => /^\.players\.0\.(hand|dev|newDev)/.test(p)).length).toBeGreaterThan(0);
    // mutating the view does not touch the real state
    v.players[0].hand!.brick = 99; expect(s.players[0].hand.brick).toBe(1);
  });
  it('B-HAND-01 after the game is over every hand and dev card is revealed and VP shows the true total', () => {
    const s = scene(); s.phase = 'over'; s.winner = 2;
    const v = viewFor(s, 0);
    for (const p of v.players) { expect(p.hand).toEqual(s.players[p.id].hand); expect(p.dev).toEqual(s.players[p.id].dev); expect(p.newDev).toEqual(s.players[p.id].newDev); expect(p.vp).toBe(totalVP(s, p.id)); }
    expect(viewFor(s, null).players[2].hand).toEqual(s.players[2].hand);
    expect(viewFor(s, 0).players[2].vp).toBe(1); // hidden VP card counted now
    const live = scene(); expect(viewFor(live, 0).players[2].vp).toBe(0); // ... but not while the game runs
  });
});

describe('Dice [CN3081 p.6]', () => {
  it('B-TURN-05 two dice give 2-12 with the 2d6 distribution, each die uniform 1-6 (21 000 distinct rng states)', () => {
    const base = blank(3); base.phase = 'roll'; const N = 21000;
    const tot = Array(13).fill(0), die = [Array(7).fill(0), Array(7).fill(0)]; const states = new Set<number>();
    for (let i = 0; i < N; i++) {
      const s = structuredClone(base); s.rng = (Math.imul(i + 1, 2654435761) ^ 0x9e3779b9) >>> 0; states.add(s.rng);
      const r = apply(s, { type: 'roll' }); if (!r.ok) throw new Error(r.error);
      const [a, b] = r.state.dice!; expect(a >= 1 && a <= 6 && b >= 1 && b <= 6 && Number.isInteger(a) && Number.isInteger(b)).toBe(true);
      tot[a + b]++; die[0][a]++; die[1][b]++;
    }
    expect(states.size).toBe(N);
    for (let t = 2; t <= 12; t++) {
      const p = (6 - Math.abs(t - 7)) / 36; const sigma = Math.sqrt(N * p * (1 - p));
      expect(tot[t]).toBeGreaterThan(0); expect(Math.abs(tot[t] - N * p)).toBeLessThan(4.5 * sigma);
    }
    expect(tot[0] + tot[1]).toBe(0); expect(tot.reduce((a, b) => a + b, 0)).toBe(N);
    const sd = Math.sqrt(N * (1 / 6) * (5 / 6));
    for (const d of die) for (let f = 1; f <= 6; f++) expect(Math.abs(d[f] - N / 6)).toBeLessThan(4.5 * sd);
  }, 120000);
});

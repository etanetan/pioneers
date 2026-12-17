/**
 * Trade rate audit: harbor / port rates on the base board and Seafarers scenarios.
 * Covers every harbor type, both edge endpoints, settlement vs city, wrong-resource at a port,
 * best-rate-wins when multiple ports are held, harbor edge <-> vertex placement, New World's
 * turn-order port placement and Forgotten Tribe's captured port tokens.
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, Hand, RESOURCES, Resource, ScenarioId, Harbor,
  tradeRatio, edgeCoastal, edgeLand, vertexLand, vertexCoastal, viewFor, SCENARIOS, legalPortEdges,
} from '../src/engine';
import { harborVertices } from '../src/engine/board';

const NAMES = ['A', 'B', 'C', 'D'];
const must = (s: GameState, a: Action): GameState => { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; };
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const blank = (n = 4, scenario: ScenarioId = 'base', seed = 5): GameState => {
  const s = newGame(seed, NAMES.slice(0, n), { scenario });
  s.phase = 'main'; s.current = 0; s.turn = 1; s.setup = { index: 2 * n, step: 'settlement', lastVertex: null };
  return s;
};
const give = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) { const n = h[r] ?? 0; s.players[p].hand[r] += n; s.bank[r] -= n; } };
const bld = (s: GameState, p: number, v: number, kind: 'settlement' | 'city' = 'settlement') => { s.buildings[v] = { owner: p, kind }; };

/** Independent oracle for the expected maritime rate of vertex `v` on `s.board` (ignores sf.ports). */
function expectedRate(s: GameState, v: number, r: Resource, owner = 0): number {
  const at = (h: Harbor) => s.board.edges[h.edge].a === v || s.board.edges[h.edge].b === v;
  const mine = s.board.harbors.filter(at);
  if (mine.some(h => h.type === r)) return 2;
  if (mine.some(h => h.type === 'any')) return 3;
  return 4;
}

describe('base board: every harbor, vertex and resource agrees with tradeRatio', () => {
  it('all 9 harbors are on coastal edges, use the edge endpoints, and never share a corner', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = newGame(seed, NAMES);
      const b = s.board;
      expect(b.harbors.length).toBe(9);
      const counts: Record<string, number> = {};
      for (const h of b.harbors) counts[h.type] = (counts[h.type] ?? 0) + 1;
      expect(counts).toEqual({ any: 4, brick: 1, lumber: 1, wool: 1, grain: 1, ore: 1 });
      const corners: number[] = [];
      for (const h of b.harbors) {
        expect(edgeCoastal(b, h.edge)).toBe(true);          // land on one side, sea/frame on the other
        expect(edgeLand(b, h.edge)).toBe(true);
        const [a, c] = harborVertices(b, h);
        expect(a).toBe(b.edges[h.edge].a); expect(c).toBe(b.edges[h.edge].b);
        expect(vertexLand(b, a)).toBe(true); expect(vertexLand(b, c)).toBe(true);
        corners.push(a, c);
      }
      expect(new Set(corners).size).toBe(corners.length);    // no two harbors share a vertex
    }
  });

  it('26 seeds x 54 vertices x 5 resources x settlement/city x 2 owners matches the oracle exactly', () => {
    for (let seed = 1; seed <= 26; seed++) {
      for (const owner of [0, 1]) {
        for (const kind of ['settlement', 'city'] as const) {
          const s = newGame(seed, NAMES);
          for (const v of s.board.vertices) {
            s.buildings = s.buildings.map(() => null);
            bld(s, owner, v.id, kind);
            for (const r of RESOURCES) expect(tradeRatio(s, owner, r)).toBe(expectedRate(s, v.id, r, owner));
          }
        }
      }
    }
  });

  it('a settlement next to (but not on) a harbor vertex gets no port rate; opponents get none either', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = newGame(seed, NAMES);
      for (const h of s.board.harbors) {
        const e = s.board.edges[h.edge];
        const near = [e.a, e.b].flatMap(v => s.board.vertices[v].neighbors.filter(n => n !== e.a && n !== e.b));
        for (const v of near) {
          s.buildings = s.buildings.map(() => null);
          if (near.some(n => s.board.harbors.some(o => { const oe = s.board.edges[o.edge]; return oe.a === v || oe.b === v; }))) continue;
          bld(s, 0, v);
          for (const r of RESOURCES) expect(tradeRatio(s, 0, r)).toBe(4);
        }
        s.buildings = s.buildings.map(() => null);
        bld(s, 1, e.a, 'city'); bld(s, 1, e.b, 'city');
        for (const r of RESOURCES) expect(tradeRatio(s, 0, r)).toBe(4); // opponent-owned port vertices
      }
    }
  });

  it('specific port: 2:1 for its resource at either endpoint (settlement or city), 4:1 for the other four', () => {
    for (const res of RESOURCES) {
      for (const end of ['a', 'b'] as const) {
        for (const kind of ['settlement', 'city'] as const) {
          const s = blank();
          const h = s.board.harbors.find(x => x.type === res)!;
          bld(s, 0, s.board.edges[h.edge][end], kind);
          expect(tradeRatio(s, 0, res)).toBe(2);
          for (const o of RESOURCES.filter(r => r !== res)) expect(tradeRatio(s, 0, o)).toBe(4);
        }
      }
    }
  });

  it('generic port: 3:1 for every resource at either endpoint (settlement or city)', () => {
    for (const end of ['a', 'b'] as const) {
      for (const kind of ['settlement', 'city'] as const) {
        const s = blank();
        const h = s.board.harbors.find(x => x.type === 'any')!;
        bld(s, 0, s.board.edges[h.edge][end], kind);
        for (const r of RESOURCES) expect(tradeRatio(s, 0, r)).toBe(3);
      }
    }
  });

  it('best rate wins when holding a specific port and a generic port (2:1 beats 3:1, others 3:1)', () => {
    const s = blank();
    const spec = s.board.harbors.find(x => x.type === 'ore')!;
    const gen = s.board.harbors.find(x => x.type === 'any')!;
    bld(s, 0, s.board.edges[spec.edge].a);
    bld(s, 0, s.board.edges[gen.edge].b);
    expect(tradeRatio(s, 0, 'ore')).toBe(2);
    for (const r of RESOURCES.filter(r => r !== 'ore')) expect(tradeRatio(s, 0, r)).toBe(3);
  });

  it('a vertex shared by a specific and a generic harbor keeps both rates (2:1 for that resource, 3:1 for the rest)', () => {
    // Build a synthetic but legal placement: put a generic harbor on an edge that shares the specific port's corner.
    const s = blank();
    const spec = s.board.harbors.find(x => x.type === 'grain')!;
    const v = s.board.edges[spec.edge].a;
    const edge = s.board.vertices[v].edges.map(id => s.board.edges[id]).find(e => e.id !== spec.edge && edgeCoastal(s.board, e.id))!;
    expect(edge).toBeTruthy();
    s.board.harbors.push({ type: 'any', edge: edge.id });
    bld(s, 0, v, 'city');
    expect(tradeRatio(s, 0, 'grain')).toBe(2);
    for (const r of RESOURCES.filter(r => r !== 'grain')) expect(tradeRatio(s, 0, r)).toBe(3);
  });

  it('bankTrade with `gets` batches k trades atomically (X-022 unified composer)', () => {
    const s = blank(); const gen = s.board.harbors.find(x => x.type === 'any')!;
    bld(s, 0, s.board.edges[gen.edge].a); give(s, 0, { lumber: 7 });
    const a = { type: 'bankTrade', give: 'lumber', get: 'brick', gets: { brick: 1, ore: 1 } } as const;
    expect(err(s, { ...a, gets: { brick: 1, ore: 2 } })).not.toBeNull(); // needs 9 lumber, has 7
    expect(err(s, { ...a, gets: { lumber: 1, ore: 1 } })).not.toBeNull(); // cannot get what you give
    const t = must(s, a);
    expect(t.players[0].hand.lumber).toBe(1); expect(t.players[0].hand.brick).toBe(1); expect(t.players[0].hand.ore).toBe(1);
    expect(t.bank.lumber).toBe(s.bank.lumber + 6); expect(t.bank.brick).toBe(s.bank.brick - 1); expect(t.bank.ore).toBe(s.bank.ore - 1);
    s.bank.ore = 0; expect(err(s, a)).not.toBeNull(); // bank stock checked up front
    expect(s.players[0].hand.lumber).toBe(7); // failed trade leaves no partial change
  });

  it('bankTrade applies the right ratio to hand and bank at 4:1, 3:1 and 2:1, and rejects one card short', () => {
    // 4:1 — no building
    let s = blank(); give(s, 0, { ore: 4, wool: 10 } as Partial<Hand>); s.bank.wool = 19;
    const before = { hand: { ...s.players[0].hand }, bank: { ...s.bank } };
    expect(err(blank(), { type: 'bankTrade', give: 'ore', get: 'wool' })).not.toBeNull(); // 0 ore
    s = must(s, { type: 'bankTrade', give: 'ore', get: 'wool' });
    expect(s.players[0].hand.ore).toBe(before.hand.ore - 4);
    expect(s.players[0].hand.wool).toBe(before.hand.wool + 1);
    expect(s.bank.ore).toBe(before.bank.ore + 4);
    expect(s.bank.wool).toBe(before.bank.wool - 1);

    // 3:1 — generic harbor
    s = blank(); const gen = s.board.harbors.find(x => x.type === 'any')!;
    bld(s, 0, s.board.edges[gen.edge].a); give(s, 0, { lumber: 3 });
    expect(tradeRatio(s, 0, 'lumber')).toBe(3);
    s = must(s, { type: 'bankTrade', give: 'lumber', get: 'brick' });
    expect(s.players[0].hand.lumber).toBe(0); expect(s.players[0].hand.brick).toBe(1);
    expect(s.bank.lumber).toBe(19); expect(s.bank.brick).toBe(19 - 1);

    // 2:1 — specific harbor; 3 cards of the wrong resource do not trade at 2:1
    for (const res of RESOURCES) {
      const other = RESOURCES.find(r => r !== res)!;
      const get = RESOURCES.find(r => r !== res && r !== other)!;
      s = blank(); const spec = s.board.harbors.find(x => x.type === res)!;
      bld(s, 0, s.board.edges[spec.edge].b, 'city');
      give(s, 0, { [res]: 2, [other]: 4 } as Partial<Hand>);
      s = must(s, { type: 'bankTrade', give: res, get });
      expect(s.players[0].hand[res]).toBe(0); expect(s.players[0].hand[get]).toBe(1);
      expect(s.bank[res]).toBe(19); expect(s.bank[get]).toBe(18);
      // wrong resource at the specific port: needs 4, not 2 or 3
      const t = blank(); const h = t.board.harbors.find(x => x.type === res)!;
      bld(t, 0, t.board.edges[h.edge].a); give(t, 0, { [other]: 3 } as Partial<Hand>);
      expect(err(t, { type: 'bankTrade', give: other, get })).not.toBeNull();
      give(t, 0, { [other]: 1 } as Partial<Hand>);
      const u = must(t, { type: 'bankTrade', give: other, get });
      expect(u.players[0].hand[other]).toBe(0); expect(u.players[0].hand[get]).toBe(1);
    }
  });

  it('a harbor is only applied to the player who owns the building; clients see the same board/harbors', () => {
    const s = newGame(9, NAMES); s.phase = 'main'; s.current = 0;
    const h = s.board.harbors.find(x => x.type === 'brick')!;
    bld(s, 2, s.board.edges[h.edge].a);
    expect(tradeRatio(s, 2, 'brick')).toBe(2);
    expect(tradeRatio(s, 0, 'brick')).toBe(4);
    const view = viewFor(s, 0);
    expect(view.board.harbors).toEqual(s.board.harbors);
    expect(tradeRatio(view as any, 2, 'brick')).toBe(2);
    expect(tradeRatio(view as any, 0, 'brick')).toBe(4);
  });
});

describe('Seafarers: coastal ports on every fixed scenario map', () => {
  const fixed = (Object.keys(SCENARIOS) as Exclude<ScenarioId, 'base'>[]).filter(id => id !== 'newWorld');

  it('harbor counts/types match the scenario definition; every harbor sits on a coastal edge with unique corners', () => {
    for (const id of fixed) {
      const def = SCENARIOS[id];
      for (let seed = 1; seed <= 12; seed++) {
        const s = newGame(seed, NAMES, { scenario: id });
        const b = s.board;
        expect(b.harbors.length).toBe(def.ports[0] + def.ports[1]);
        const specific = b.harbors.filter(h => h.type !== 'any');
        expect(specific.length).toBe(def.ports[0]);
        expect(b.harbors.filter(h => h.type === 'any').length).toBe(def.ports[1]);
        expect(new Set(specific.map(h => h.type)).size).toBe(specific.length); // one port per resource
        const corners: number[] = [];
        for (const h of b.harbors) {
          expect(edgeCoastal(b, h.edge)).toBe(true);
          expect(edgeLand(b, h.edge)).toBe(true);
          for (const v of harborVertices(b, h)) { expect(vertexLand(b, v)).toBe(true); corners.push(v); }
        }
        expect(new Set(corners).size).toBe(corners.length);
      }
    }
  });

  it('every harbor endpoint on every scenario gives 2:1 (specific) or 3:1 (generic) for its resource and the right rate for all others', () => {
    for (const id of fixed) {
      for (let seed = 1; seed <= 8; seed++) {
        const s = newGame(seed, NAMES, { scenario: id });
        if (!s.board.harbors.length) continue;
        for (const h of s.board.harbors) {
          for (const v of harborVertices(s.board, h)) {
            s.buildings = s.buildings.map(() => null);
            bld(s, 0, v, 'city');
            for (const r of RESOURCES) expect(tradeRatio(s, 0, r)).toBe(expectedRate(s, v, r, 0));
          }
        }
        // a coastal vertex that is not a harbor corner gets no port rate
        const corners = new Set(s.board.harbors.flatMap(h => harborVertices(s.board, h)));
        const free = s.board.vertices.find(v => vertexLand(s.board, v.id) && vertexCoastal(s.board, v.id) && !corners.has(v.id));
        if (free) {
          s.buildings = s.buildings.map(() => null); bld(s, 0, free.id);
          for (const r of RESOURCES) expect(tradeRatio(s, 0, r)).toBe(4);
        }
      }
    }
  });

  it('a 2:1 coastal port on a Seafarers map trades 2 cards through bankTrade; a 3:1 port trades 3', () => {
    const s = newGame(4, NAMES, { scenario: 'newShores' });
    s.phase = 'main'; s.current = 0;
    const spec = s.board.harbors.find(h => h.type !== 'any')!;
    bld(s, 0, harborVertices(s.board, spec)[0]);
    const res = spec.type as Resource;
    const get = RESOURCES.find(r => r !== res)!;
    give(s, 0, { [res]: 2 } as Partial<Hand>);
    const r1 = must(s, { type: 'bankTrade', give: res, get });
    expect(r1.players[0].hand[res]).toBe(0); expect(r1.players[0].hand[get]).toBe(1);

    const t = newGame(4, NAMES, { scenario: 'newShores' });
    t.phase = 'main'; t.current = 0;
    const gen = t.board.harbors.find(h => h.type === 'any')!;
    bld(t, 0, harborVertices(t.board, gen)[1]);
    give(t, 0, { ore: 3 });
    const r2 = must(t, { type: 'bankTrade', give: 'ore', get: 'wool' });
    expect(r2.players[0].hand.ore).toBe(0); expect(r2.players[0].hand.wool).toBe(1);
  });
});

describe('Seafarers: New World turn-order ports and Forgotten Tribe captured ports', () => {
  it('New World: every placed port is coastal, and building on its endpoints gets the port rate', () => {
    for (const seed of [1, 2, 5, 11, 42]) {
      let s = newGame(seed, NAMES, { scenario: 'newWorld' });
      expect(s.phase).toBe('ports');
      s.players.forEach(p => { p.hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }; });
      let guard = 0;
      while (s.phase === 'ports' && guard++ < 100) {
        const edges = legalPortEdges(s);
        let placed = false;
        for (const e of edges) { const r = apply(s, { type: 'placePort', edge: e }); if (r.ok) { s = r.state; placed = true; break; } }
        if (!placed) throw new Error('no legal port edge');
      }
      expect(s.board.harbors.length).toBe(10);
      expect(s.phase).toBe('setup');
      const corners: number[] = [];
      for (const h of s.board.harbors) {
        expect(edgeCoastal(s.board, h.edge)).toBe(true);
        for (const v of harborVertices(s.board, h)) {
          corners.push(v);
          s.buildings = s.buildings.map(() => null); bld(s, 0, v);
          expect(tradeRatio(s, 0, (h.type === 'any' ? 'brick' : h.type))).toBe(h.type === 'any' ? 3 : 2);
          for (const r of RESOURCES) expect(tradeRatio(s, 0, r)).toBe(expectedRate(s, v, r, 0));
        }
      }
      expect(new Set(corners).size).toBe(corners.length);
    }
  });

  it('Forgotten Tribe: captured ports only apply with a coastal building, and the best captured rate wins', () => {
    const s = blank(4, 'tribe', 3);
    // put both a specific and a generic captured port in player 0's collection
    s.sf.ports.push({ player: 0, type: 'ore' }, { player: 0, type: 'any' }, { player: 1, type: 'wool' });
    const coastal = s.board.vertices.find(v => vertexLand(s.board, v.id) && vertexCoastal(s.board, v.id))!;
    bld(s, 0, coastal.id, 'city');
    expect(tradeRatio(s, 0, 'ore')).toBe(2);
    for (const r of RESOURCES.filter(r => r !== 'ore')) expect(tradeRatio(s, 0, r)).toBe(3);
    expect(tradeRatio(s, 1, 'wool')).toBe(4); // no building for player 1
    // player 0 with only an inland building: captured ports are unusable -> 4:1
    const inland = s.board.vertices.find(v => vertexLand(s.board, v.id) && !vertexCoastal(s.board, v.id))!;
    s.buildings = s.buildings.map(() => null); bld(s, 0, inland.id);
    for (const r of RESOURCES) expect(tradeRatio(s, 0, r)).toBe(4);
  });
});

describe('player offers: auto-decline when a target lacks the cards asked for', () => {
  it('AUTO-DECLINE-PRIVACY auto-declines look like manual declines in views and the log', () => {
    const s0 = blank(4); give(s0, 0, { ore: 1 }); give(s0, 1, { wool: 1 });
    const s = must(s0, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 } });
    expect(s.trade!.responses[2]).toEqual({ kind: 'reject', auto: true }); // engine keeps it server-side
    for (const viewer of [0, 1, 3, null]) expect(viewFor(s, viewer).trade!.responses[2]).toEqual({ kind: 'reject' });
    expect(viewFor(s, 2).trade!.responses[2]).toEqual({ kind: 'reject', auto: true }); // the owner may see their own notice
    expect(s.log.join('\n')).not.toMatch(/afford|lack|cards/i);
    // a stale accept leaks nothing either
    const s2 = must(s, { type: 'respondTrade', player: 1, response: 'accept' });
    s2.players[1].hand.wool = 0;
    const s3 = must(s2, { type: 'respondTrade', player: 1, response: 'accept' });
    expect(s3.log.join('\n')).not.toMatch(/afford|lack/i);
  });
  it('AUTO-DECLINE-01 targets who do not hold the requested cards are declined on propose; targets who can pay are not', () => {
    const s0 = blank(4); give(s0, 0, { ore: 1 }); give(s0, 1, { wool: 1 }); give(s0, 2, { wool: 1 });
    const s = must(s0, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 } });
    expect(s.trade!.to).toEqual([1, 2, 3]);
    expect(s.trade!.responses[1]).toBeUndefined();
    expect(s.trade!.responses[2]).toBeUndefined();
    expect(s.trade!.responses[3]).toEqual({ kind: 'reject', auto: true }); // D has no wool
    expect(s.log.filter(l => l === 'D declines the offer.')).toHaveLength(1);
    expect(must(s, { type: 'respondTrade', player: 1, response: 'accept' }).trade!.responses[1]).toEqual({ kind: 'accept' });
    // a bot target that cannot pay is auto-declined too
    const s0b = blank(4); give(s0b, 0, { ore: 1 });
    const all = must(s0b, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 } });
    expect(all.trade!.responses[1]).toEqual({ kind: 'reject', auto: true });
  });
  it('AUTO-DECLINE-02 a target that holds only part of the requested cards is auto-declined too', () => {
    const s0 = blank(4); give(s0, 0, { ore: 1 }); give(s0, 1, { wool: 1 }); give(s0, 2, { wool: 1 });
    const s = must(s0, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 2 } });
    for (const p of [1, 2, 3]) expect(s.trade!.responses[p]).toEqual({ kind: 'reject', auto: true });
    expect(err(s, { type: 'confirmTrade', with: 1 })).not.toBeNull();
  });
  it('AUTO-DECLINE-03 an accept from a player who cannot pay becomes an auto-decline, not an error; rejecting again does not double-log', () => {
    const s0 = blank(4); give(s0, 0, { ore: 1 }); give(s0, 1, { wool: 1 });
    let s = must(s0, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 }, to: [2] });
    expect(s.trade!.responses[2]).toEqual({ kind: 'reject', auto: true });
    const before = s.log.length;
    s = must(s, { type: 'respondTrade', player: 2, response: 'accept' }); // stale click: no cards -> auto-decline
    expect(s.trade!.responses[2]).toEqual({ kind: 'reject', auto: true });
    expect(s.log.length).toBe(before);
    s = must(s, { type: 'respondTrade', player: 2, response: 'reject' });
    expect(s.log.length).toBe(before);
    expect(err(s, { type: 'confirmTrade', with: 2 })).not.toBeNull();
  });
  it('AUTO-DECLINE-04 a player auto-declined can still COUNTER with a different swap; the proposer may confirm it', () => {
    const s0 = blank(4); give(s0, 0, { ore: 1 }); give(s0, 1, { wool: 1 }); give(s0, 2, { grain: 1 });
    let s = must(s0, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 }, to: [2] });
    expect(s.trade!.responses[2]).toEqual({ kind: 'reject', auto: true }); // C has no wool...
    s = must(s, { type: 'respondTrade', player: 2, response: 'counter', give: { ore: 1 }, get: { grain: 1 } }); // ...but counters: proposer gives ore, gets grain
    expect(s.trade!.responses[2]!.kind).toBe('counter');
    s = must(s, { type: 'confirmTrade', with: 2 });
    expect(s.players[0].hand).toMatchObject({ ore: 0, grain: 1 });
    expect(s.players[2].hand).toMatchObject({ ore: 1, grain: 0 });
    expect(s.trade).toBeNull();
  });
});

/**
 * Seafarers scenarios "The Forgotten Tribe" (CN3083 p.12-13) and "Cloth for Catan" (p.14-15).
 * Every test title starts with its docs/rules/CHECKLIST.md ID.
 */
import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, Hand, RESOURCES, Resource, setupPlayer, setupRound, legalSettlement, legalSetupSettlement,
  legalSetupRoad, legalShip, shipMoveOptions, robberHexes, tradeRatio, totalVP, publicVP, isLandTerrain, edgeSea, vertexCoastal,
  vertexLand, vertexRegion,
} from '../src/engine';
import { clothVP } from '../src/engine/sf/cloth';
import { fuzzGame } from '../scripts/fuzzsf';

const NAMES = ['A', 'B', 'C', 'D'];
function must(s: GameState, a: Action): GameState {
  const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state;
}
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const fund = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) { const n = h[r] ?? 0; s.players[p].hand[r] += n; s.bank[r] -= n; } };
const rollTotal = (s: GameState, n: number): GameState => {
  s.phase = 'roll';
  for (let i = 0; i < 20000; i++) {
    const c = structuredClone(s); c.rng = (c.rng + i * 977) >>> 0;
    const r = apply(c, { type: 'roll' });
    if (r.ok && r.state.dice![0] + r.state.dice![1] === n) return r.state;
  }
  throw new Error('no roll found');
};
function mainGame(scn: 'tribe' | 'cloth', seed = 3): GameState {
  const s = newGame(seed, NAMES, { scenario: scn });
  s.phase = 'main'; s.current = 0; s.turn = 1; s.setup = { index: s.sf.setupRounds * 4, step: 'settlement', lastVertex: null };
  return s;
}
const clothTotal = (s: GameState) => { const c = s.sf.cloth!; return c.supply + c.villages.reduce((a, v) => a + v.cloth, 0) + c.held.reduce((a, b) => a + b, 0); };

// ============================ The Forgotten Tribe ============================
describe('Forgotten Tribe', () => {
  it('SF-035 numbered-hex-only settlements, robber only on numbered hexes, 13 VP target', () => {
    const s = mainGame('tribe');
    expect(s.vpTarget).toBe(13);
    const bare = s.board.vertices.find(v => {
      const land = v.hexes.map(h => s.board.hexes[h]).filter(h => isLandTerrain(h.terrain));
      return land.length > 0 && land.every(h => h.number === null);
    })!;
    expect(bare).toBeTruthy();
    expect(legalSettlement(s, 0, bare.id, false)).toBe(false);
    const ok = s.board.vertices.find(v => v.hexes.some(h => s.board.hexes[h].number !== null) && legalSettlement(s, 0, v.id, false));
    expect(ok).toBeTruthy();
    // robber (7 / Knight)
    for (const h of robberHexes(s)) expect(s.board.hexes[h].number).not.toBeNull();
    const numberless = s.board.hexes.find(h => isLandTerrain(h.terrain) && h.number === null && h.id !== s.robber)!;
    s.phase = 'robber'; s.afterRobber = 'main';
    expect(err(s, { type: 'moveRobber', hex: numberless.id })).toBeTruthy();
    const good = robberHexes(s)[0];
    expect(err(s, { type: 'moveRobber', hex: good })).toBeNull();
    // win at 13 during own turn, not at 12
    const t = mainGame('tribe'); fund(t, 0, { ore: 1, wool: 1, grain: 1 });
    t.sf.bonus[0] = 12;
    expect(must(t, { type: 'buyDev' }).phase).toBe('main');
    fund(t, 0, { ore: 1, wool: 1, grain: 1 }); t.sf.bonus[0] = 13;
    const w = must(t, { type: 'buyDev' });
    expect(w.phase).toBe('over'); expect(w.winner).toBe(0);
  });

  it('SF-035 setup places 8 VP + 4 dev + 6 port tokens (18 distinct edges) and the 4 dev cards come off the deck', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = newGame(seed, NAMES, { scenario: 'tribe' });
      const toks = Object.values(s.sf.tokens);
      expect(Object.keys(s.sf.tokens).length).toBe(18);
      expect(toks.filter(t => t.kind === 'vp').length).toBe(8);
      expect(toks.filter(t => t.kind === 'dev').length).toBe(4);
      expect(toks.filter(t => t.kind === 'port').length).toBe(6);
      expect(s.devDeck.length).toBe(25 - 4);
      for (const e of Object.keys(s.sf.tokens)) expect(edgeSea(s.board, Number(e))).toBe(true);
    }
  });

  const tokenEdge = (s: GameState, kind: 'vp' | 'dev' | 'port') => Number(Object.keys(s.sf.tokens).find(e => s.sf.tokens[Number(e)].kind === kind)!);
  function shipOnto(s: GameState, e: number): GameState {
    s.buildings[s.board.edges[e].a] = { owner: 0, kind: 'settlement' };
    fund(s, 0, { lumber: 1, wool: 1 });
    return must(s, { type: 'placeShip', edge: e });
  }

  it('SF-036 a ship built onto a VP-token edge takes the token (+1 VP); the next ship gets nothing', () => {
    const s = mainGame('tribe'); const e = tokenEdge(s, 'vp');
    const vp0 = publicVP(s, 0);
    const t = shipOnto(s, e);
    expect(t.sf.tokens[e]).toBeUndefined();
    expect(t.sf.bonus[0]).toBe(1);
    expect(publicVP(t, 0)).toBe(vp0 + 1 + 1); // token + the settlement the helper placed
    expect(Object.keys(t.sf.tokens).length).toBe(17);
  });

  it('SF-036 a MOVED ship onto a VP-token edge also takes it', () => {
    const s = mainGame('tribe'); const e = tokenEdge(s, 'vp'); const u = s.board.edges[e].a;
    s.buildings[u] = { owner: 0, kind: 'settlement' };
    const f = s.board.vertices[u].edges.find(x => x !== e && !s.sf.tokens[x] && legalShip(s, 0, x))!;
    expect(f).toBeDefined();
    s.sf.ships[f] = 0; s.sf.shipsNew = [];
    const t = must(s, { type: 'moveShip', from: f, to: e });
    expect(t.sf.bonus[0]).toBe(1); expect(t.sf.tokens[e]).toBeUndefined();
  });

  it('SF-037 a ship onto a development-card token gives that card as if bought this turn (not playable yet)', () => {
    const s = mainGame('tribe'); const e = tokenEdge(s, 'dev');
    const tok = s.sf.tokens[e]; if (tok.kind !== 'dev') throw new Error('x');
    const t = shipOnto(s, e);
    expect(t.players[0].newDev[tok.card]).toBe(1);
    expect(t.players[0].dev[tok.card]).toBe(0);
    expect(t.sf.tokens[e]).toBeUndefined();
    expect(t.devDeck.length).toBe(21);
    // becomes playable next turn like a bought card
    const n = must(t, { type: 'endTurn' });
    expect(n.players[0].dev[tok.card]).toBe(1); expect(n.players[0].newDev[tok.card]).toBe(0);
  });

  it('SF-037 a development VP card taken from a token counts for the win immediately', () => {
    const s = mainGame('tribe'); const e = tokenEdge(s, 'dev');
    s.sf.tokens[e] = { kind: 'dev', card: 'victoryPoint' }; s.sf.bonus[0] = 12;
    const t = shipOnto(s, e);
    expect(t.phase).toBe('over'); expect(t.winner).toBe(0);
  });

  it('SF-038 a ship onto a port token takes the port; it is usable only with a coastal building', () => {
    for (const seed of [3, 4, 5]) {
      const s = mainGame('tribe', seed); const e = tokenEdge(s, 'port');
      const tok = s.sf.tokens[e]; if (tok.kind !== 'port') throw new Error('x');
      const t = shipOnto(s, e);
      expect(t.sf.tokens[e]).toBeUndefined();
      expect(t.sf.ports).toEqual([{ player: 0, type: tok.port }]);
      const res: Resource = tok.port === 'any' ? 'brick' : tok.port;
      expect(tradeRatio(t, 0, res)).toBe(tok.port === 'any' ? 3 : 2); // building at the ship's end is coastal
      // no coastal building -> port unusable (kept "in front of you")
      t.buildings = t.buildings.map(() => null);
      const inland = t.board.vertices.find(v => vertexLand(t.board, v.id) && !vertexCoastal(t.board, v.id))!;
      t.buildings[inland.id] = { owner: 0, kind: 'settlement' };
      expect(tradeRatio(t, 0, res)).toBe(4);
      // other players never get it
      expect(tradeRatio(t, 1, res)).toBe(4);
    }
  });
});

// ============================ Cloth for Catan ============================
interface Route { start: number; verts: number[]; edges: number[] }
/** Shortest sea route from a coastal vertex on a large island to any vertex of a village hex. */
function seaRoute(s: GameState): Route {
  const b = s.board; const vil = new Set<number>(); for (const h of b.hexes) if (h.village) h.vertices.forEach(v => vil.add(v));
  const prev = new Map<number, { v: number; e: number } | null>(); const q: number[] = [];
  for (const v of b.vertices) if (vertexLand(b, v.id) && vertexCoastal(b, v.id) && [0, 1].includes(vertexRegion(b, v.id))) { prev.set(v.id, null); q.push(v.id); }
  while (q.length) {
    const v = q.shift()!;
    if (vil.has(v)) {
      const verts = [v], edges: number[] = []; let c = prev.get(v)!;
      while (c) { verts.unshift(c.v); edges.unshift(c.e); c = prev.get(c.v)!; }
      return { start: verts[0], verts, edges };
    }
    for (const e of b.vertices[v].edges) {
      if (!edgeSea(b, e)) continue; const ed = b.edges[e]; const w = ed.a === v ? ed.b : ed.a;
      if (!prev.has(w)) { prev.set(w, { v, e }); q.push(w); }
    }
  }
  throw new Error('no route');
}
/** Cloth game in the main phase: pirate on the frame, player 0 has a settlement at the route start and all but the last route ship. */
function routeGame(seed = 3) {
  const s = mainGame('cloth', seed); s.sf.pirate = null;
  const r = seaRoute(s);
  expect(r.edges.length).toBeGreaterThanOrEqual(1);
  s.buildings[r.start] = { owner: 0, kind: 'settlement' };
  let g = s;
  for (const e of r.edges.slice(0, -1)) { fund(g, 0, { lumber: 1, wool: 1 }); g = must(g, { type: 'placeShip', edge: e }); }
  const last = r.edges[r.edges.length - 1];
  const finish = (st: GameState) => { fund(st, 0, { lumber: 1, wool: 1 }); return must(st, { type: 'placeShip', edge: last }); };
  return { g, r, finish, last };
}

describe('Cloth for Catan', () => {
  it('SF-039 14 VP target; 5+ villages without cloth ends the game at end of turn: most VP wins', () => {
    const s = mainGame('cloth');
    expect(s.vpTarget).toBe(14);
    expect(s.sf.cloth!.villages.length).toBe(8);
    expect(clothTotal(s)).toBe(50);
    // 14 VP during own turn
    const a = structuredClone(s); fund(a, 0, { ore: 1, wool: 1, grain: 1 }); a.sf.bonus[0] = 13;
    expect(must(a, { type: 'buyDev' }).phase).toBe('main');
    fund(a, 0, { ore: 1, wool: 1, grain: 1 }); a.sf.bonus[0] = 14;
    const w = must(a, { type: 'buyDev' }); expect(w.phase).toBe('over'); expect(w.winner).toBe(0);
    // 4 empty villages: game goes on
    const c = s.sf.cloth!;
    for (let i = 0; i < 4; i++) { c.supply += c.villages[i].cloth; c.villages[i].cloth = 0; }
    s.sf.bonus[2] = 3;
    expect(must(structuredClone(s), { type: 'endTurn' }).phase).toBe('roll');
    // 5th empty village: the end of the turn decides; highest VP wins
    c.supply += c.villages[4].cloth; c.villages[4].cloth = 0;
    const e = must(s, { type: 'endTurn' });
    expect(e.phase).toBe('over'); expect(e.winner).toBe(2);
  });

  it('SF-039 tie on VP at the end -> the tied player with the most cloth wins', () => {
    const s = mainGame('cloth'); const c = s.sf.cloth!;
    for (let i = 0; i < 5; i++) { c.supply += c.villages[i].cloth; c.villages[i].cloth = 0; }
    c.supply -= 5; c.held = [0, 3, 2, 0]; // 3 and 2 cloth are both 1 VP
    expect(totalVP(s, 1)).toBe(totalVP(s, 2));
    const e = must(s, { type: 'endTurn' });
    expect(e.winner).toBe(1);
    // fully tied -> lowest seat
    const t = mainGame('cloth'); const tc = t.sf.cloth!;
    for (let i = 0; i < 5; i++) { tc.supply += tc.villages[i].cloth; tc.villages[i].cloth = 0; }
    expect(must(t, { type: 'endTurn' }).winner).toBe(0);
  });

  it('SF-040 three starting settlements, resources only for the third, Longest Route not used', () => {
    let s = newGame(11, NAMES, { scenario: 'cloth' });
    expect(s.sf.setupRounds).toBe(3);
    const producing = (v: number) => s.board.vertices[v].hexes.map(h => s.board.hexes[h].terrain).filter(t => (RESOURCES as string[]).includes(t)).length;
    const hasGold = (v: number) => s.board.vertices[v].hexes.some(h => s.board.hexes[h].terrain === 'gold');
    for (let i = 0; i < 12; i++) {
      expect(s.phase).toBe('setup');
      const p = setupPlayer(s), round = setupRound(s);
      expect(round).toBe(Math.floor(i / 4));
      const v = s.board.vertices.find(x => legalSetupSettlement(s, p, x.id) && (round < 2 || (producing(x.id) > 0 && !hasGold(x.id))))!;
      const before = Object.values(s.players[p].hand).reduce((a, b) => a + b, 0);
      const exp = producing(v.id);
      s = must(s, { type: 'placeSettlement', vertex: v.id });
      const after = Object.values(s.players[p].hand).reduce((a, b) => a + b, 0);
      expect(after - before).toBe(round === 2 ? exp : 0);
      if (round === 2) expect(exp).toBeGreaterThan(0);
      const e = s.board.edges.find(x => legalSetupRoad(s, x.id))!;
      s = must(s, { type: 'placeRoad', edge: e.id });
    }
    expect(s.phase).toBe('roll');
    expect(s.buildings.filter(Boolean).length).toBe(12);
    for (const p of s.players) expect(s.buildings.filter(b => b?.owner === p.id).length).toBe(3);
    // third round runs in the same direction as the first (first player first)
    expect(s.current).toBe(s.first);
    // Longest Route not used
    expect(s.sf.longestRouteInPlay).toBe(false);
    const m = mainGame('cloth');
    const walk: number[] = []; const used = new Set<number>();
    const dfs = (v: number): boolean => {
      if (walk.length === 5) return true;
      for (const e of m.board.vertices[v].edges) {
        if (used.has(e) || !m.board.edges[e].hexes.some(h => isLandTerrain(m.board.hexes[h].terrain))) continue;
        const ed = m.board.edges[e]; used.add(e); walk.push(e);
        if (dfs(ed.a === v ? ed.b : ed.a)) return true;
        used.delete(e); walk.pop();
      }
      return false;
    };
    const startV = m.board.vertices.find(v => v.hexes.some(h => m.board.hexes[h].region === 0 && m.board.hexes[h].terrain !== 'sea') && (m.buildings[v.id] = { owner: 0, kind: 'settlement' }) && dfs(v.id))!;
    expect(startV).toBeTruthy();
    for (const e of walk.slice(0, 4)) m.roads[e] = 0;
    fund(m, 0, { brick: 1, lumber: 1 });
    const t = must(m, { type: 'placeRoad', edge: walk[4] });
    expect(t.longestRoad.holder).toBeNull();
    expect(publicVP(t, 0)).toBe(1);
  });

  it('SF-041 no settlements on the small islands (setup or later) and the robber may not enter them', () => {
    const s = mainGame('cloth');
    const small = s.board.hexes.filter(h => [2, 3, 4, 5].includes(h.region) && isLandTerrain(h.terrain));
    expect(small.length).toBe(8);
    for (const h of small) for (const v of h.vertices) {
      expect(legalSettlement(s, 0, v, false)).toBe(false);
      expect(legalSetupSettlement(s, 0, v)).toBe(false);
    }
    expect(s.board.vertices.some(v => legalSettlement(s, 0, v.id, false))).toBe(true);
    expect(small.map(h => h.id)).not.toContain(s.robber);
    for (const h of robberHexes(s)) expect([2, 3, 4, 5]).not.toContain(s.board.hexes[h].region);
    s.phase = 'robber'; s.afterRobber = 'main';
    for (const h of small) expect(err(s, { type: 'moveRobber', hex: h.id })).toBeTruthy();
    // direct build of a settlement on a village island with a ship there is refused
    const { g, finish } = routeGame(); const t = finish(g); t.players[0].hand = { brick: 1, lumber: 1, wool: 1, grain: 1, ore: 0 };
    const sv = small[0].vertices.find(v => t.board.vertices[v].edges.some(e => t.sf.ships[e] === 0));
    if (sv !== undefined) expect(err(t, { type: 'placeSettlement', vertex: sv })).toBeTruthy();
  });

  it('SF-042 a route from a building to a village takes 1 cloth from that village (once)', () => {
    const { g, r, finish } = routeGame();
    expect(g.sf.cloth!.held[0]).toBe(0);
    const t = finish(g); const c = t.sf.cloth!;
    const linked = c.villages.filter(v => v.traders.includes(0));
    expect(linked.length).toBeGreaterThanOrEqual(1);
    expect(c.held[0]).toBe(linked.length);
    for (const v of linked) expect(v.cloth).toBe(4);
    expect(clothTotal(t)).toBe(50);
    expect(r.edges.length).toBeGreaterThanOrEqual(1);
    // building another ship does not collect again
    const e = t.board.vertices[r.verts[r.verts.length - 1]].edges.find(x => legalShip(t, 0, x));
    if (e !== undefined) { fund(t, 0, { lumber: 1, wool: 1 }); expect(must(t, { type: 'placeShip', edge: e }).sf.cloth!.held[0]).toBe(linked.length); }
  });

  it('SF-042 rolling the village number gives each trader 1 cloth from the village; short -> supply; empty -> nothing', () => {
    const { g, finish } = routeGame(); const t0 = finish(g);
    const vi = t0.sf.cloth!.villages.findIndex(v => v.traders.includes(0));
    const num = t0.board.hexes[t0.sf.cloth!.villages[vi].hex].number!;
    t0.sf.cloth!.villages[vi].traders.push(1);
    const a = rollTotal(structuredClone(t0), num);
    expect(a.sf.cloth!.villages[vi].cloth).toBe(4 - 2);
    expect(a.sf.cloth!.held[0]).toBe(t0.sf.cloth!.held[0] + 1);
    expect(a.sf.cloth!.held[1]).toBe(1);
    expect(clothTotal(a)).toBe(50);
    // village short: 1 left, 3 traders -> 1 from the village, the 2 missing from the general supply
    const b0 = structuredClone(t0); const bc = b0.sf.cloth!;
    bc.supply += bc.villages[vi].cloth - 1; bc.villages[vi].cloth = 1; bc.villages[vi].traders.push(2);
    const sup = bc.supply; const h0 = [...bc.held];
    const b = rollTotal(b0, num).sf.cloth!;
    expect(b.villages[vi].cloth).toBe(0); expect(b.supply).toBe(sup - 2);
    expect([0, 1, 2].map(p => b.held[p] - h0[p])).toEqual([1, 1, 1]);
    // empty village produces nothing and never draws on the supply
    const c0 = structuredClone(t0); const cc = c0.sf.cloth!;
    cc.supply += cc.villages[vi].cloth; cc.villages[vi].cloth = 0;
    const sup2 = cc.supply; const hh = [...cc.held];
    const c = rollTotal(c0, num).sf.cloth!;
    expect(c.supply).toBe(sup2); expect(c.held).toEqual(hh);
  });

  it('SF-043 each pair of cloth tokens is 1 VP; unpaired tokens are worth 0', () => {
    const s = mainGame('cloth'); const base = publicVP(s, 0);
    for (const [n, vp] of [[0, 0], [1, 0], [2, 1], [3, 1], [5, 2], [6, 3]] as [number, number][]) {
      s.sf.cloth!.held[0] = n;
      expect(clothVP(s, 0)).toBe(vp); expect(publicVP(s, 0)).toBe(base + vp); expect(totalVP(s, 0)).toBe(base + vp);
    }
  });

  it('SF-043 ships on a building-village route are closed (cannot move); other ships still can', () => {
    const { g, r, finish } = routeGame(); const t = finish(g);
    t.sf.shipsNew = [];
    // without the cloth rule the village-end ship would be movable
    const open = structuredClone(t); open.sf.cloth = null;
    expect(shipMoveOptions(open, 0).some(o => o.from === r.edges[r.edges.length - 1])).toBe(true);
    expect(shipMoveOptions(t, 0).filter(o => r.edges.includes(o.from))).toEqual([]);
    expect(err(t, { type: 'moveShip', from: r.edges[r.edges.length - 1], to: t.board.edges.find(e => legalShip(t, 0, e.id) && e.id !== r.edges[r.edges.length - 1])!.id })).toBeTruthy();
    // a branch off the route may be extended and moved
    const vil = new Set<number>(); for (const h of t.board.hexes) if (h.village) h.vertices.forEach(v => vil.add(v));
    let be: number | undefined;
    for (const mid of r.verts) {
      be = t.board.vertices[mid].edges.find(e => { const ed = t.board.edges[e]; return !r.edges.includes(e) && legalShip(t, 0, e) && !vil.has(ed.a === mid ? ed.b : ed.a); });
      if (be !== undefined) break;
    }
    expect(be).toBeDefined();
    fund(t, 0, { lumber: 1, wool: 1 });
    const u = must(t, { type: 'placeShip', edge: be! }); u.sf.shipsNew = [];
    expect(shipMoveOptions(u, 0).some(o => o.from === be)).toBe(true);
  });

  it('SF-044 the pirate cannot be moved without a village route; with one it may, stealing a card or a cloth token', () => {
    const base = mainGame('cloth'); base.sf.pirate = null;
    const hex = base.board.hexes.find(h => h.terrain === 'sea' && base.board.hexes.length > 0)!;
    const edge = base.board.edges.find(e => e.hexes.includes(hex.id) && edgeSea(base.board, e.id))!.id;
    // no route yet
    const n = structuredClone(base); n.phase = 'robber'; n.afterRobber = 'main';
    expect(err(n, { type: 'movePirate', hex: hex.id })).toMatch(/route/);
    // build the route, then victims with ships next to the target hex
    const { g, finish } = routeGame(); const t = finish(g);
    expect(t.sf.pirate).toBeNull();
    t.sf.ships[edge] = 1; t.players[1].hand.brick = 2; t.sf.cloth!.held[1] = 3; t.sf.cloth!.supply -= 3;
    t.phase = 'robber'; t.afterRobber = 'main';
    const h0 = t.sf.cloth!.held[0];
    const cl = must(structuredClone(t), { type: 'movePirate', hex: hex.id, victim: 1, cloth: true });
    expect(cl.sf.pirate).toBe(hex.id);
    expect(cl.sf.cloth!.held[1]).toBe(2); expect(cl.sf.cloth!.held[0]).toBe(h0 + 1);
    expect(cl.players[1].hand.brick).toBe(2);
    expect(clothTotal(cl)).toBe(50);
    const cd = must(structuredClone(t), { type: 'movePirate', hex: hex.id, victim: 1 });
    expect(cd.players[1].hand.brick).toBe(1); expect(cd.sf.cloth!.held[1]).toBe(3);
    expect(cd.players[0].hand.brick).toBe(1);
    // cloth steal needs a victim with cloth
    const z = structuredClone(t); z.sf.cloth!.supply += 3; z.sf.cloth!.held[1] = 0;
    expect(err(z, { type: 'movePirate', hex: hex.id, victim: 1, cloth: true })).toBeTruthy();
  });
});

// ============================ fuzz / playthrough ============================
describe('Tribe + Cloth random play', () => {
  for (const seed of [1, 2]) {
    it(`SF-035 random legal play on tribe seed ${seed}: no exceptions, cards conserved, tokens accounted for`, () => {
      const r = fuzzGame('tribe', seed, 3000);
      expect(r.applied).toBeGreaterThan(20);
      expect(r.conserved).toBe(true);
      const vpTokens = Object.values(r.s.sf.tokens).filter(t => t.kind === 'vp').length;
      expect(vpTokens + r.s.sf.bonus.reduce((a, b) => a + b, 0)).toBe(8);
      expect(Object.keys(r.s.sf.tokens).length + r.s.sf.ports.length
        + r.s.players.reduce((n, p) => n + Object.values(p.dev).reduce((a, b) => a + b, 0) + Object.values(p.newDev).reduce((a, b) => a + b, 0), 0)
        + r.s.devDeck.length).toBeGreaterThan(0);
    });
    it(`SF-042 random legal play on cloth seed ${seed}: no exceptions, resources and the 50 cloth tokens conserved`, () => {
      const r = fuzzGame('cloth', seed, 3000);
      expect(r.applied).toBeGreaterThan(20);
      expect(r.conserved).toBe(true);
      expect(clothTotal(r.s)).toBe(50);
      expect(r.s.longestRoad.holder).toBeNull();
    });
  }
});

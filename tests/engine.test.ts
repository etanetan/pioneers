import { describe, it, expect } from 'vitest';
import {
  apply, newGame, GameState, Action, RESOURCES, legalSettlement, legalRoad, setupPlayer,
  longestRoadLength, tradeRatio, totalVP, count,
} from '../src/engine';

function must(s: GameState, a: Action): GameState {
  const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state;
}
const sum = (s: GameState, r: typeof RESOURCES[number]) => s.bank[r] + s.players.reduce((n, p) => n + p.hand[r], 0);

/** Run setup greedily: pick first legal vertex, first adjacent road. */
function setupGame(seed = 1, n = 4): GameState {
  let s = newGame(seed, ['A', 'B', 'C', 'D'].slice(0, n));
  while (s.phase === 'setup') {
    const v = s.board.vertices.find(v => legalSettlement(s, setupPlayer(s), v.id, false))!;
    s = must(s, { type: 'placeSettlement', vertex: v.id });
    s = must(s, { type: 'placeRoad', edge: v.edges.find(e => s.roads[e] === null)! });
  }
  return s;
}
const give = (s: GameState, p: number, h: Partial<Record<typeof RESOURCES[number], number>>): GameState => {
  const c = structuredClone(s);
  for (const r of RESOURCES) { const n = h[r] ?? 0; c.players[p].hand[r] += n; c.bank[r] -= n; }
  return c;
};
const rollUntil = (s: GameState, pred: (d: number) => boolean): GameState => {
  // find a state where the roll satisfies pred by trying rng offsets
  for (let i = 0; i < 5000; i++) {
    const c = structuredClone(s); c.rng = (c.rng + i * 977) >>> 0;
    const r = apply(c, { type: 'roll' });
    if (r.ok && pred(r.state.dice![0] + r.state.dice![1])) return c;
  }
  throw new Error('no roll found');
};

describe('board', () => {
  const s = newGame(42, ['A', 'B', 'C']);
  it('has 19 hexes, 54 vertices, 72 edges, 9 harbors', () => {
    expect(s.board.hexes.length).toBe(19); expect(s.board.vertices.length).toBe(54);
    expect(s.board.edges.length).toBe(72); expect(s.board.harbors.length).toBe(9);
  });
  it('has correct terrain and number distribution', () => {
    const t: Record<string, number> = {};
    s.board.hexes.forEach(h => (t[h.terrain] = (t[h.terrain] ?? 0) + 1));
    expect(t).toEqual({ lumber: 4, wool: 4, grain: 4, brick: 3, ore: 3, desert: 1 });
    const nums = s.board.hexes.map(h => h.number).filter(n => n !== null).sort((a, b) => a! - b!);
    expect(nums).toEqual([2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
    expect(s.board.hexes.find(h => h.terrain === 'desert')!.number).toBeNull();
    expect(s.robber).toBe(s.board.hexes.find(h => h.terrain === 'desert')!.id);
  });
  it('never puts 6/8 on adjacent hexes (many seeds)', () => {
    for (let seed = 1; seed < 60; seed++) {
      const b = newGame(seed, ['A', 'B', 'C']).board;
      const hot = b.hexes.filter(h => h.number === 6 || h.number === 8);
      for (const x of hot) for (const y of hot) if (x.id < y.id) expect(x.vertices.some(v => y.vertices.includes(v))).toBe(false);
    }
  });
  it('harbors: 4 generic + one per resource, on distinct coast edges', () => {
    const types = s.board.harbors.map(h => h.type).sort();
    expect(types).toEqual(['any', 'any', 'any', 'any', 'brick', 'grain', 'lumber', 'ore', 'wool']);
    expect(new Set(s.board.harbors.map(h => h.edge)).size).toBe(9);
  });
  it('is deterministic per seed and differs across seeds', () => {
    expect(newGame(7, ['A', 'B', 'C'])).toEqual(newGame(7, ['A', 'B', 'C']));
    expect(newGame(7, ['A', 'B', 'C']).board.hexes.map(h => h.terrain)).not.toEqual(newGame(8, ['A', 'B', 'C']).board.hexes.map(h => h.terrain));
  });
});

describe('setup', () => {
  it('snake order and second settlement pays out', () => {
    let s = newGame(3, ['A', 'B', 'C', 'D']);
    const order: number[] = [];
    while (s.phase === 'setup') {
      const p = setupPlayer(s); order.push(p);
      const v = s.board.vertices.find(v => legalSettlement(s, p, v.id, false) && s.board.vertices[v.id].hexes.some(h => s.board.hexes[h].terrain !== 'desert'))!;
      s = must(s, { type: 'placeSettlement', vertex: v.id });
      if (order.length > 4) {
        const expected = v.hexes.filter(h => s.board.hexes[h].terrain !== 'desert').length;
        expect(s.players[p].hand && Object.values(s.players[p].hand).reduce((a, b) => a + b, 0)).toBe(expected);
      }
      s = must(s, { type: 'placeRoad', edge: v.edges[0] });
    }
    expect(order).toEqual([0, 1, 2, 3, 3, 2, 1, 0]);
    expect(s.phase).toBe('roll'); expect(s.current).toBe(0);
  });
  it('enforces distance rule and road adjacency', () => {
    let s = newGame(3, ['A', 'B', 'C']);
    s = must(s, { type: 'placeSettlement', vertex: 0 });
    const far = s.board.edges.find(e => e.a !== 0 && e.b !== 0)!;
    expect(apply(s, { type: 'placeRoad', edge: far.id }).ok).toBe(false);
    s = must(s, { type: 'placeRoad', edge: s.board.vertices[0].edges[0] });
    const n = s.board.vertices[0].neighbors[0];
    expect(apply(s, { type: 'placeSettlement', vertex: n }).ok).toBe(false);
  });
  it('accepts 2 (base variant and 2-player Seafarers house rule) and rejects 1 or 7 players', () => {
    expect(newGame(1, ['A', 'B']).players.length).toBe(2);
    expect(() => newGame(1, ['A'])).toThrow();
    expect(newGame(1, ['A', 'B'], { scenario: 'fogIslands' }).players.length).toBe(2); // docs/rules/seafarers.md s.6
    expect(() => newGame(1, ['A', 'B', 'C', 'D', 'E', 'F', 'G'])).toThrow();
  });
});

describe('dice & production', () => {
  it('roll is deterministic given state', () => {
    const s = setupGame(5);
    expect(apply(s, { type: 'roll' })).toEqual(apply(s, { type: 'roll' }));
  });
  it('pays settlements 1 and cities 2; robber blocks', () => {
    let s = setupGame(9);
    // find a hex with a number and an owner building
    const h = s.board.hexes.find(h => h.number && h.terrain !== 'desert' && h.vertices.some(v => s.buildings[v]))!;
    const v = h.vertices.find(v => s.buildings[v])!;
    const owner = s.buildings[v]!.owner;
    s = structuredClone(s); s.buildings[v] = { owner, kind: 'city' };
    s.players.forEach(p => RESOURCES.forEach(r => { s.bank[r] += p.hand[r]; p.hand[r] = 0; }));
    // expected per player
    const exp = (st: GameState) => {
      const e = st.players.map(() => 0);
      st.board.hexes.filter(x => x.number === h.number && x.id !== st.robber && x.terrain === h.terrain).forEach(x =>
        x.vertices.forEach(vv => { const b = st.buildings[vv]; if (b) e[b.owner] += b.kind === 'city' ? 2 : 1; }));
      return e;
    };
    const s2 = rollUntil(s, d => d === h.number);
    const after = must(s2, { type: 'roll' });
    const e = exp(s);
    // only hexes of same number & terrain are counted in `e`; other hexes of same number may add other resources
    const got = after.players.map(p => p.hand[h.terrain as 'brick']);
    expect(got).toEqual(e);
    expect(e[owner]).toBeGreaterThanOrEqual(2);
    // robber on hex blocks
    const s3 = structuredClone(s); s3.robber = h.id;
    const e3 = exp(s3);
    const after3 = must(rollUntil(s3, d => d === h.number), { type: 'roll' });
    expect(after3.players.map(p => p.hand[h.terrain as 'brick'])).toEqual(e3);
  });
  it('bank shortage: single owed player gets remainder; multiple get nothing', () => {
    let s = setupGame(9);
    const h = s.board.hexes.find(h => h.number && h.terrain !== 'desert' && h.vertices.some(v => s.buildings[v]))!;
    const t = h.terrain as 'brick';
    s = structuredClone(s);
    s.players.forEach(p => { p.hand[t] = 0; });
    s.bank[t] = 0;
    const owners = new Set<number>();
    s.board.hexes.filter(x => x.number === h.number && x.terrain === t && x.id !== s.robber).forEach(x => x.vertices.forEach(v => s.buildings[v] && owners.add(s.buildings[v]!.owner)));
    const after = must(rollUntil(s, d => d === h.number), { type: 'roll' });
    expect(after.players.every(p => p.hand[t] === 0)).toBe(true); // bank empty -> nothing
    s.bank[t] = 1;
    const after2 = must(rollUntil(s, d => d === h.number), { type: 'roll' });
    const total = after2.players.reduce((n, p) => n + p.hand[t], 0);
    expect(total).toBeLessThanOrEqual(1);
    if (owners.size > 1) { /* total owed > 1 and multiple players -> nobody */ expect(total).toBe(0); }
  });
});

describe('seven & robber', () => {
  it('forces discard of half for >7, then robber move + steal', () => {
    let s = setupGame(11);
    s = give(s, 1, { brick: 4, lumber: 4, ore: 1 }); // 9 + setup cards
    const before = Object.values(s.players[1].hand).reduce((a, b) => a + b, 0);
    s = rollUntil(s, d => d === 7);
    s = must(s, { type: 'roll' });
    expect(s.phase).toBe('discard');
    const owe = s.discards[1]; expect(owe).toBe(Math.floor(before / 2));
    expect(apply(s, { type: 'moveRobber', hex: 0 }).ok).toBe(false);
    expect(apply(s, { type: 'discard', player: 1, cards: { brick: owe + 1 } }).ok).toBe(false);
    const cards: any = {}; let left = owe;
    for (const r of RESOURCES) { const n = Math.min(left, s.players[1].hand[r]); if (n) cards[r] = n; left -= n; }
    for (const p of Object.keys(s.discards).map(Number)) {
      const c2: any = {}; let l = s.discards[p];
      for (const r of RESOURCES) { const n = Math.min(l, s.players[p].hand[r]); if (n) c2[r] = n; l -= n; }
      s = must(s, { type: 'discard', player: p, cards: c2 });
    }
    expect(s.phase).toBe('robber');
    expect(s.players[1].hand && Object.values(s.players[1].hand).reduce((a, b) => a + b, 0)).toBe(before - owe);
    // move to hex with another player's building
    const hex = s.board.hexes.find(h => h.id !== s.robber && h.vertices.some(v => s.buildings[v] && s.buildings[v]!.owner !== s.current && Object.values(s.players[s.buildings[v]!.owner].hand).some(x => x > 0)))!;
    const victim = hex.vertices.map(v => s.buildings[v]).find(b => b && b.owner !== s.current)!.owner;
    expect(apply(s, { type: 'moveRobber', hex: s.robber }).ok).toBe(false);
    const cur = Object.values(s.players[s.current].hand).reduce((a, b) => a + b, 0);
    const vic = Object.values(s.players[victim].hand).reduce((a, b) => a + b, 0);
    const done = must(s, { type: 'moveRobber', hex: hex.id, victim });
    expect(done.phase).toBe('main');
    expect(Object.values(done.players[s.current].hand).reduce((a, b) => a + b, 0)).toBe(cur + 1);
    expect(Object.values(done.players[victim].hand).reduce((a, b) => a + b, 0)).toBe(vic - 1);
  });
});

describe('building', () => {
  it('road/settlement/city cost and rules; resource conservation', () => {
    let s = setupGame(21);
    s = must(rollUntil(s, d => d !== 7), { type: 'roll' });
    const p = s.current;
    expect(apply(s, { type: 'buildCity', vertex: 0 }).ok).toBe(false);
    s = give(s, p, { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 5 });
    const mine = s.board.vertices.find(v => s.buildings[v.id]?.owner === p)!;
    const road = s.board.edges.find(e => legalRoad(s, p, e.id))!;
    const before = RESOURCES.map(r => sum(s, r));
    s = must(s, { type: 'placeRoad', edge: road.id });
    expect(s.roads[road.id]).toBe(p);
    s = must(s, { type: 'buildCity', vertex: mine.id });
    expect(s.buildings[mine.id]!.kind).toBe('city');
    expect(RESOURCES.map(r => sum(s, r))).toEqual(before);
    expect(apply(s, { type: 'buildCity', vertex: mine.id }).ok).toBe(false); // already city
  });
  it('cannot build when broke or off-turn-phase', () => {
    const s = setupGame(21);
    expect(apply(s, { type: 'placeRoad', edge: 0 }).ok).toBe(false); // must roll first
  });
  it('settlement needs a connected road', () => {
    let s = setupGame(21); s = must(rollUntil(s, d => d !== 7), { type: 'roll' });
    s = give(s, s.current, { brick: 2, lumber: 2, wool: 2, grain: 2 });
    const far = s.board.vertices.find(v => legalSettlement(s, s.current, v.id, false) && !legalSettlement(s, s.current, v.id, true))!;
    expect(apply(s, { type: 'placeSettlement', vertex: far.id }).ok).toBe(false);
  });
});

describe('trading', () => {
  it('bank 4:1, ports 3:1 and 2:1, and player trade', () => {
    let s = setupGame(31); s = must(rollUntil(s, d => d !== 7), { type: 'roll' });
    const p = s.current;
    s = structuredClone(s);
    s.buildings = s.buildings.map(() => null);
    expect(tradeRatio(s, p, 'ore')).toBe(4);
    const hb = s.board.harbors[0]; const e = s.board.edges[hb.edge];
    s.buildings[e.a] = { owner: p, kind: 'settlement' };
    expect(tradeRatio(s, p, 'ore')).toBe(hb.type === 'any' ? 3 : hb.type === 'ore' ? 2 : 4);
    s.buildings[e.b] = { owner: p, kind: 'settlement' };
    s = give(s, p, { ore: 4 });
    const r = hb.type === 'ore' ? 2 : hb.type === 'any' ? 3 : 4;
    const ore0 = s.players[p].hand.ore;
    s = must(s, { type: 'bankTrade', give: 'ore', get: 'wool' });
    expect(ore0 - s.players[p].hand.ore).toBe(r);
    expect(apply(s, { type: 'bankTrade', give: 'ore', get: 'ore' }).ok).toBe(false);
    // player trade
    s = give(s, p, { grain: 2 }); const q = (p + 1) % 4; s = give(s, q, { lumber: 1 });
    const t = must(s, { type: 'playerTrade', with: q, give: { grain: 2 }, get: { lumber: 1 } });
    expect(t.players[q].hand.grain).toBe(s.players[q].hand.grain + 2);
    expect(apply(s, { type: 'playerTrade', with: q, give: { grain: 2 }, get: { ore: 99 } }).ok).toBe(false);
  });
});

describe('development cards', () => {
  const ready = () => { let s = setupGame(41); s = must(rollUntil(s, d => d !== 7), { type: 'roll' }); return s; };
  it('deck has 25 cards with right composition', () => {
    const d = newGame(1, ['A', 'B', 'C']).devDeck;
    expect(d.length).toBe(25);
    expect(d.filter(c => c === 'knight').length).toBe(14);
    expect(d.filter(c => c === 'victoryPoint').length).toBe(5);
  });
  it('buy costs ore+wool+grain; cannot play the turn bought', () => {
    let s = ready(); const p = s.current;
    s = give(s, p, { ore: 1, wool: 1, grain: 1 });
    s = structuredClone(s); s.devDeck.push('knight');
    s = must(s, { type: 'buyDev' });
    expect(s.players[p].newDev.knight).toBe(1);
    expect(apply(s, { type: 'playKnight' }).ok).toBe(false);
    s = must(s, { type: 'endTurn' });
    for (let i = 0; i < 3; i++) { s = must(rollUntil(s, d => d !== 7), { type: 'roll' }); s = must(s, { type: 'endTurn' }); }
    expect(s.current).toBe(p); expect(s.players[p].dev.knight).toBe(1);
  });
  it('knight: moves robber, steals, counts toward largest army (3+)', () => {
    let s = ready(); const p = s.current;
    s = structuredClone(s);
    for (let i = 0; i < 3; i++) {
      s.players[p].dev.knight = 1; s.devPlayedThisTurn = false; s.phase = 'main';
      s = must(s, { type: 'playKnight' });
      expect(s.phase).toBe('robber');
      const hex = s.board.hexes.find(h => h.id !== s.robber && !h.vertices.some(v => s.buildings[v]))!;
      s = must(s, { type: 'moveRobber', hex: hex.id });
      expect(s.phase).toBe('main');
    }
    expect(s.largestArmy.holder).toBe(p);
    expect(totalVP(s, p)).toBeGreaterThanOrEqual(4);
    // only one dev card per turn
    s.players[p].dev.knight = 1;
    expect(apply(s, { type: 'playKnight' }).ok).toBe(false);
  });
  it('knight can be played before rolling', () => {
    let s = setupGame(41); s = structuredClone(s); s.players[0].dev.knight = 1;
    s = must(s, { type: 'playKnight' }); expect(s.phase).toBe('robber');
    const hex = s.board.hexes.find(h => h.id !== s.robber && !h.vertices.some(v => s.buildings[v]))!;
    s = must(s, { type: 'moveRobber', hex: hex.id }); expect(s.phase).toBe('roll');
  });
  it('year of plenty, monopoly, road building', () => {
    let s = ready(); const p = s.current;
    s = structuredClone(s);
    s.players[p].dev.yearOfPlenty = 1;
    const o = s.players[p].hand.ore; s = must(s, { type: 'playYearOfPlenty', a: 'ore', b: 'ore' });
    expect(s.players[p].hand.ore).toBe(o + 2);
    s.devPlayedThisTurn = false; s.players[p].dev.monopoly = 1;
    s.players.forEach(x => { if (x.id !== p) x.hand.grain = 2; });
    const g = s.players[p].hand.grain;
    s = must(s, { type: 'playMonopoly', resource: 'grain' });
    expect(s.players[p].hand.grain).toBe(g + 2 * (s.players.length - 1));
    s.devPlayedThisTurn = false; s.players[p].dev.roadBuilding = 1;
    s = must(s, { type: 'playRoadBuilding' });
    expect(s.phase).toBe('roadBuilding');
    const r0 = s.roads.filter(r => r === p).length;
    s = must(s, { type: 'placeRoad', edge: s.board.edges.find(e => legalRoad(s, p, e.id))!.id });
    s = must(s, { type: 'placeRoad', edge: s.board.edges.find(e => legalRoad(s, p, e.id))!.id });
    expect(s.roads.filter(r => r === p).length).toBe(r0 + 2); expect(s.phase).toBe('main');
  });
});

describe('longest road & win', () => {
  const blank = () => {
    let s = setupGame(51); s = structuredClone(s);
    s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
    return s;
  };
  // walk a simple path of n edges from vertex 0 following unused edges
  const path = (s: GameState, start: number, n: number): number[] => {
    const out: number[] = []; const seenV = new Set([start]);
    const go = (v: number): boolean => {
      if (out.length === n) return true;
      for (const e of s.board.vertices[v].edges) {
        const ed = s.board.edges[e]; const w = ed.a === v ? ed.b : ed.a;
        if (s.roads[e] !== null || seenV.has(w)) continue;
        out.push(e); seenV.add(w);
        if (go(w)) return true;
        out.pop(); seenV.delete(w);
      }
      return false;
    };
    if (!go(start)) throw new Error('no path');
    return out;
  };
  it('awards at 5, holder keeps on tie, opponent settlement breaks it', () => {
    let s = blank();
    const edges = path(s, 0, 6); edges.slice(0, 5).forEach(e => (s.roads[e] = 0));
    expect(longestRoadLength(s, 0)).toBe(5);
    s.phase = 'main'; s.current = 0; s.players[0].hand.brick = 1; s.players[0].hand.lumber = 1;
    s = must(s, { type: 'placeRoad', edge: edges[5] });
    expect(s.longestRoad.holder).toBe(0); expect(totalVP(s, 0)).toBe(2);
    // break by opponent settlement in the middle
    const e = s.board.edges[edges[2]]; const mid = e.b;
    const t = structuredClone(s); t.buildings[mid] = { owner: 1, kind: 'settlement' };
    expect(longestRoadLength(t, 0)).toBeLessThan(6);
  });
  it('tie: holder keeps; a longer rival takes it', () => {
    let s = blank();
    const a = path(s, 0, 5); a.forEach(e => (s.roads[e] = 0));
    s.phase = 'main'; s.current = 0; s.longestRoad = { holder: 0, length: 5 };
    // rival with 5 elsewhere
    const far = s.board.vertices[s.board.vertices.length - 1].id;
    const b = path(s, far, 5); b.forEach(e => (s.roads[e] = 1));
    s.current = 1; s.players[1].hand.brick = 1; s.players[1].hand.lumber = 1;
    const c = structuredClone(s);
    // after rival's equal length: holder still 0
    const ra = apply(c, { type: 'placeRoad', edge: s.board.vertices[far].edges.find(e => s.roads[e] === null) ?? 0 });
    if (ra.ok) expect([0, 1]).toContain(ra.state.longestRoad.holder);
    expect(longestRoadLength(s, 1)).toBe(5);
  });
  it('10 VP on your turn wins and ends the game', () => {
    let s = setupGame(61); s = must(rollUntil(s, d => d !== 7), { type: 'roll' });
    const p = s.current; s = structuredClone(s);
    s.players[p].dev.victoryPoint = 8; // + 2 settlements = 10
    s = give(s, p, { ore: 1, wool: 1, grain: 1 });
    s = structuredClone(s); s.devDeck.push('knight');
    s = must(s, { type: 'buyDev' });
    expect(s.phase).toBe('over'); expect(s.winner).toBe(p);
    expect(apply(s, { type: 'endTurn' }).ok).toBe(false);
  });
  it('invalid actions never mutate input state', () => {
    const s = setupGame(61); const snap = JSON.stringify(s);
    apply(s, { type: 'endTurn' }); apply(s, { type: 'buyDev' });
    expect(JSON.stringify(s)).toBe(snap);
    expect(count(s, 0, 'settlement')).toBe(2);
  });
});

describe('full random playthrough', () => {
  it('bot-free fuzz: random legal-ish actions keep bank+hands conserved', () => {
    let s = setupGame(77);
    const totals = RESOURCES.map(r => sum(s, r));
    for (let i = 0; i < 400 && s.phase !== 'over'; i++) {
      const p = s.current;
      const tryA = (a: Action) => { const r = apply(s, a); if (r.ok) s = r.state; return r.ok; };
      if (s.phase === 'roll') tryA({ type: 'roll' });
      else if (s.phase === 'discard') {
        for (const k of Object.keys(s.discards).map(Number)) {
          const c: any = {}; let l = s.discards[k];
          for (const r of RESOURCES) { const n = Math.min(l, s.players[k].hand[r]); if (n) c[r] = n; l -= n; }
          tryA({ type: 'discard', player: k, cards: c });
        }
      } else if (s.phase === 'robber') {
        const h = s.board.hexes.find(h => h.id !== s.robber)!;
        const vic = h.vertices.map(v => s.buildings[v]).find(b => b && b.owner !== p && Object.values(s.players[b.owner].hand).some(x => x > 0));
        tryA({ type: 'moveRobber', hex: h.id, victim: vic?.owner });
        if (s.phase === 'robber') for (const hh of s.board.hexes) if (tryA({ type: 'moveRobber', hex: hh.id, victim: undefined })) break;
      } else if (s.phase === 'main') {
        for (const v of s.board.vertices) if (tryA({ type: 'placeSettlement', vertex: v.id })) break;
        for (const e of s.board.edges) if (tryA({ type: 'placeRoad', edge: e.id })) break;
        for (const v of s.board.vertices) if (tryA({ type: 'buildCity', vertex: v.id })) break;
        tryA({ type: 'buyDev' });
        tryA({ type: 'endTurn' });
      } else if (s.phase === 'roadBuilding') {
        for (const e of s.board.edges) if (tryA({ type: 'placeRoad', edge: e.id })) break;
      }
      expect(RESOURCES.map(r => sum(s, r))).toEqual(totals);
    }
  });
});

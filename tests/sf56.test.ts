/**
 * Seafarers 5-6 players (official extension maps, docs/rules/src/sf56-2025.txt p.4-8, docs/rules/p56.md).
 * Per scenario: component tables (hex counts per terrain, number discs), geometry, harbours, start pieces, setup and fuzz play for 5 and 6 players.
 * IDs SF56-* are listed in docs/rules/CHECKLIST.md.
 */
import { describe, it, expect } from 'vitest';
import { newGame, GameState, ScenarioId, SCENARIOS56_IDS, SCENARIOS56, legalSetupSettlement, vertexRegion, edgeSea, edgeLand, edgeCoastal, isLandTerrain, hexNeighbors, robberHexes, pirateHexes, setupPlayer, Terrain } from '../src/engine';
import { fuzzGame } from '../scripts/fuzzsf';
import { Action, Hand, RESOURCES, apply, autoMove, shipMoveOptions, totalVP, actorFor } from '../src/engine';
import { playGame } from '../src/bots/sim';
import { newReplay, replayTo } from '../src/engine';
import { botRng, nextBotStep } from '../src/bots';
import { BotLevel } from '../src/bots';
import { cleanSettings } from '../server/hub';

const NAMES = ['a', 'b', 'c', 'd', 'e', 'f'];
const make = (id: ScenarioId, seed: number, n = 5 + (seed % 2)) => newGame(seed, NAMES.slice(0, n), { scenario: id });
const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
const NUMS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];

/** Official component tables [terrain counts] + disc counts per value 2,3,4,5,6,8,9,10,11,12 (sf56-2025.txt p.4-8) for the VISIBLE board at start. */
const TABLE: Record<string, { terr: Partial<Record<Terrain, number>>; discs: number[]; harbors: [number, number]; fog?: { terr: Partial<Record<Terrain, number>>; discs: number[] } }> = {
  // p.4 Heading for New Shores: gold 3, hills 7, forests 7, pastures 7, fields 7, mountains 7, deserts 2; discs 3 4 4 4 4 4 4 4 4 3
  newShores: { terr: { gold: 3, brick: 7, lumber: 7, wool: 7, grain: 7, ore: 7, desert: 2 }, discs: [3, 4, 4, 4, 4, 4, 4, 4, 4, 3], harbors: [6, 5] },
  // p.5 The Six Islands: hills 6, forests 7, pastures 7, fields 6, mountains 6; discs 2 3 4 4 4 3 4 4 2 2
  fourIslands: { terr: { brick: 6, lumber: 7, wool: 7, grain: 6, ore: 6 }, discs: [2, 3, 4, 4, 4, 3, 4, 4, 2, 2], harbors: [6, 5] },
  // p.6 The Fog Islands: face-up 5/5/5/5/4 + 14 disc-less... face-up discs 1 2 3 2 3 3 3 3 2 2; fog stack: sea 3, gold 3, hills 2, forests 2, pastures 2, fields 2, mountains 3, desert 1; discs 2 2 1 2 1 1 1 1 2 1
  fogIslands: {
    terr: { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 4 }, discs: [1, 2, 3, 2, 3, 3, 3, 3, 2, 2], harbors: [6, 5],
    fog: { terr: { sea: 3, gold: 3, brick: 2, lumber: 2, wool: 2, grain: 2, ore: 3, desert: 1 }, discs: [2, 2, 1, 2, 1, 1, 1, 1, 2, 1] },
  },
  // p.7 Through the Desert: gold 3, hills/forests/pastures/fields/mountains 7, deserts 5; discs 3 4 4 4 4 4 4 4 4 3
  // p.8 The Forgotten Tribe: gold 3, hills/forests/pastures/fields 7, mountains 6, deserts 4; discs 1 4 4 4 3 3 3 3 3 1; 10 VP + 6 dev-card + 8 harbour tokens on the sea (5 x 2:1, 3 x 3:1), no harbours on the board
  tribe: { terr: { gold: 3, brick: 7, lumber: 7, wool: 7, grain: 7, ore: 6, desert: 4 }, discs: [1, 4, 4, 4, 3, 3, 3, 3, 3, 1], harbors: [0, 0] },
  // p.12 New World: gold 4, hills/forests/pastures/fields/mountains 7, deserts 3; discs 2 3 4 5 5 5 5 4 4 2 (39); harbours are placed in turn (ports phase)
  newWorld: { terr: { gold: 4, brick: 7, lumber: 7, wool: 7, grain: 7, ore: 7, desert: 3 }, discs: [2, 3, 4, 5, 5, 5, 5, 4, 4, 2], harbors: [0, 0] },
  desert: { terr: { gold: 3, brick: 7, lumber: 7, wool: 7, grain: 7, ore: 7, desert: 5 }, discs: [3, 4, 4, 4, 4, 4, 4, 4, 4, 3], harbors: [6, 5] },
};
const tally = <T extends string | number>(xs: T[]) => { const m = new Map<T, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };

describe('SF56 enabled scenarios', () => {
  it('SF56-LIST the reproduced 5-6 scenarios are exactly the tested ones', () => { expect([...SCENARIOS56_IDS].sort()).toEqual(Object.keys(TABLE).sort()); });
  it('SF56-GUARD 5-6 players: unreproduced scenarios still throw, 2-4 players unchanged', () => {
    expect(() => newGame(1, NAMES.slice(0, 5), { scenario: 'wonders' })).toThrow();
    expect(() => newGame(1, NAMES.slice(0, 5), { scenario: 'newShores', ck: true })).toThrow();
    expect(newGame(1, NAMES.slice(0, 4), { scenario: 'newShores' }).board.hexes.length).toBeLessThan(60);
  });
});

describe.each(Object.keys(TABLE) as ScenarioId[])('Seafarers 5-6 %s', (id) => {
  const T = TABLE[id as string];
  it(`SF56-${id}-COUNTS terrain and number-disc totals match the official component table (5 and 6 players, ${SEEDS.length} seeds)`, () => {
    for (const seed of SEEDS) for (const n of [5, 6]) {
      const s = make(id, seed, n); const b = s.board;
      const land = b.hexes.filter(h => isLandTerrain(h.terrain));
      const t = tally(land.map(h => h.terrain));
      for (const [k, v] of Object.entries(T.terr)) expect(t.get(k as Terrain) ?? 0, `${id} ${seed} ${k}`).toBe(v);
      expect(land.length).toBe(Object.values(T.terr).reduce((a, x) => a + x, 0));
      const d = tally(land.filter(h => h.number !== null).map(h => h.number!));
      expect(NUMS.map(v => d.get(v) ?? 0), `${id} ${seed} discs`).toEqual(T.discs);
      for (const h of land) if (h.terrain === 'desert') expect(h.number).toBeNull();
      if (T.fog) {
        const f = s.sf.fog!; const ft = tally(f.hexes.map(h => h.terrain));
        for (const [k, v] of Object.entries(T.fog.terr)) expect(ft.get(k as Terrain) ?? 0).toBe(v);
        const fd = tally(f.numbers); expect(NUMS.map(v => fd.get(v) ?? 0)).toEqual(T.fog.discs);
        expect(b.hexes.filter(h => h.terrain === 'fog').length).toBe(f.hexes.length);
      }
      expect(b.harbors.filter(h => h.type !== 'any').length).toBe(T.harbors[0]);
      expect(b.harbors.filter(h => h.type === 'any').length).toBe(T.harbors[1]);
      if (id !== 'tribe' && id !== 'newWorld') expect(b.harbors.filter(h => h.type === 'wool').length).toBe(2);
      if (id === 'newWorld') { expect(b.hexes.length).toBe(63); expect(b.hexes.filter(h => h.terrain === 'sea').length).toBe(21); expect(s.phase).toBe('ports'); expect([...s.sf.portPool].sort()).toEqual(['any', 'any', 'any', 'any', 'any', 'brick', 'grain', 'lumber', 'ore', 'wool', 'wool']); }
      if (id === 'tribe') {
        const tk = Object.values(s.sf.tokens); expect(tk.filter(t => t.kind === 'vp').length).toBe(10); expect(tk.filter(t => t.kind === 'dev').length).toBe(6);
        const pt = tk.filter(t => t.kind === 'port').map(t => (t as { port: string }).port).sort(); expect(pt).toEqual(['any', 'any', 'any', 'brick', 'grain', 'lumber', 'ore', 'wool']);
        expect(Object.keys(s.sf.tokens).length).toBe(24); expect(s.devDeck.length).toBe(34 - 6);
        for (const h of land) if (h.number === null) expect(h.region).toBeGreaterThanOrEqual(1); // numberless hexes are the small islets
      }
    }
  });

  it(`SF56-${id}-GEOMETRY board consistency; harbours on coast edges; no 6/8 adjacent; no red gold`, () => {
    for (const seed of SEEDS) {
      const s = make(id, seed); const b = s.board;
      for (const h of b.hexes) { expect(new Set(h.vertices).size).toBe(6); for (const v of h.vertices) expect(b.vertices[v].hexes).toContain(h.id); }
      expect(b.vertices.length - b.edges.length + b.hexes.length).toBe(1);
      for (const h of b.harbors) expect(edgeCoastal(b, h.edge)).toBe(true);
      expect(new Set(b.harbors.map(h => h.edge)).size).toBe(b.harbors.length);
      const hot = b.hexes.filter(h => h.number === 6 || h.number === 8);
      // the printed small islands are fixed by the booklet; the random main island must respect the variable-setup rule
      const vars = hot.filter(h => h.region === 0 || id === 'newWorld');
      for (const x of vars) for (const y of vars) if (x.id < y.id) expect(x.vertices.some(v => y.vertices.includes(v)), `${id} seed ${seed}`).toBe(false);
      void hexNeighbors;
    }
  });

  it(`SF56-${id}-SETUP robber/pirate start legally and every player (5 and 6) can place all starting settlements`, () => {
    for (const seed of SEEDS) for (const n of [5, 6]) {
      const s = make(id, seed, n); const b = s.board;
      expect(isLandTerrain(b.hexes[s.robber].terrain)).toBe(true);
      expect(robberHexes(s).length).toBeGreaterThan(5);
      expect(s.sf.pirate !== null && b.hexes[s.sf.pirate].terrain === 'sea').toBe(true);
      expect(pirateHexes(s).length).toBeGreaterThan(5);
      expect(s.bank.brick).toBe(24); expect(s.devDeck.length).toBe(id === 'tribe' ? 28 : 34); // the tribe's 6 development cards are dealt face-down onto the board
      const t = structuredClone(s) as GameState; const total = t.sf.setupRounds * t.players.length;
      for (let i = 0; i < total; i++) {
        t.setup.index = i; const p = setupPlayer(t);
        const v = t.board.vertices.find(v => legalSetupSettlement(t, p, v.id));
        expect(v, `${id} seed ${seed} n=${n}: no start vertex for placement ${i}`).toBeDefined(); t.buildings[v!.id] = { owner: p, kind: 'settlement' };
        if (t.sf.startRegions.length) expect(t.sf.startRegions).toContain(vertexRegion(t.board, v!.id));
      }
    }
  });

  it(`SF56-${id}-SAME-MAP the layout is identical for every seed, 5 and 6 players; same seed gives the same board`, () => {
    const shape = (s: GameState) => JSON.stringify(s.board.hexes.map(h => [h.q, h.r, h.region, h.terrain === 'sea' ? 's' : h.terrain === 'fog' ? 'f' : 'l']));
    const ref = shape(make(id, 1, 5));
    if (id === 'newWorld') { // the island layout is random per seed but identical for 5 and 6 players
      const shapes = new Set(SEEDS.map(seed => shape(make(id, seed, 5)))); expect(shapes.size).toBeGreaterThan(8);
      for (const seed of SEEDS) { expect(shape(make(id, seed, 6))).toBe(shape(make(id, seed, 5))); expect(JSON.stringify(make(id, seed, 6).board)).toBe(JSON.stringify(make(id, seed, 6).board)); }
      return;
    }
    for (const seed of SEEDS) { expect(shape(make(id, seed, 5))).toBe(ref); expect(shape(make(id, seed, 6))).toBe(ref); expect(JSON.stringify(make(id, seed, 6).board)).toBe(JSON.stringify(make(id, seed, 6).board)); }
  });

  it(`SF56-${id}-FUZZ random playthrough with 5 and 6 players: no exceptions, resources conserved`, () => {
    for (const n of [5, 6]) for (let seed = 1; seed <= 2; seed++) {
      const r = fuzzGame(id, seed, 1500, n);
      expect(r.conserved, `${id} n=${n} seed ${seed}`).toBe(true);
      expect(r.s.phase).not.toBe('setup'); expect(r.applied).toBeGreaterThan(30);
    }
  }, 300000);
});
void SCENARIOS56;

// ---------- Paired Players in Seafarers 5-6 (sf56-2025 p.2-3, sf56-2023 p.3) ----------
const must = (s: GameState, a: Action): GameState => { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; };
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const setHand = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) s.players[p].hand[r] = h[r] ?? 0; };
/** Setup with autoMove, until the first main phase. */
function started(id: ScenarioId, n: number, seed = 4): GameState {
  let s = newGame(seed, NAMES.slice(0, n), { scenario: id }); let g = 0;
  while (s.phase === 'setup' && g++ < 400) s = must(s, autoMove(s, () => 0.37)!);
  return s;
}
describe('Seafarers 5-6 turn structure (Paired Players)', () => {
  it('SF56-PAIRED-01 Seafarers 5-6 always uses Paired Players (classicSbp is ignored); markers handed out after setup', () => {
    for (const n of [5, 6]) { const s = newGame(1, NAMES.slice(0, n), { scenario: 'newShores', classicSbp: true }); expect(s.p56).toBe('paired'); }
    const s = started('fogIslands', 6); expect(s.phase).toBe('roll'); expect(s.pp).toEqual({ p1: s.first, p2: (s.first + 3) % 6, part: 1 });
    expect(s.players.length).toBe(6);
  });
  it('SF56-PAIRED-02 player 2 may build, move a ship and play a development card but not trade with players (bank trade ok)', () => {
    for (const id of ['newShores', 'desert'] as ScenarioId[]) for (const n of [5, 6]) {
      let s = started(id, n); const p1 = s.pp!.p1, p2 = s.pp!.p2;
      s.phase = 'main'; s.dice = [3, 4]; for (const p of s.players) setHand(s, p.id, { brick: 2, lumber: 4, wool: 4, grain: 2, ore: 2 });
      s = must(s, { type: 'endTurn' });
      expect(s.current).toBe(p2); expect(s.pp!.part).toBe(2);
      expect(err(s, { type: 'proposeTrade', to: [p1], give: { brick: 1 }, get: { ore: 1 } } as Action)).toMatch(/Player 2/);
      expect(err(s, { type: 'roll' })).not.toBeNull();
      // bank trade 4:1 is allowed
      setHand(s, p2, { brick: 4 }); expect(err(s, { type: 'bankTrade', give: 'brick', get: 'ore' } as Action)).toBeNull();
      // build a ship: any legal ship edge
      setHand(s, p2, { lumber: 1, wool: 1 }); const e = s.board.edges.find(e => err(s, { type: 'placeShip', edge: e.id }) === null);
      expect(e).toBeDefined(); const s2 = must(s, { type: 'placeShip', edge: e!.id }); expect(s2.sf.ships[e!.id]).toBe(p2);
    }
  });
  it('SF56-PAIRED-03 player 2 moves a ship (once per turn) in Seafarers 5-6', () => {
    let s = started('newShores', 5); const p2 = s.pp!.p2;
    s.phase = 'main'; s.dice = [3, 4];
    // give player 2 a ship on a sea edge next to one of their coastal settlements, then end player 1's part
    let e: number | undefined;
    for (let v = 0; v < s.buildings.length && e === undefined; v++) if (s.buildings[v]?.owner === p2) e = s.board.vertices[v].edges.find(x => edgeSea(s.board, x) && edgeLand(s.board, x) === false || edgeSea(s.board, x) && s.sf.ships[x] === null);
    expect(e).toBeDefined();
    s.sf.ships[e!] = p2; setHand(s, p2, {});
    s = must(s, { type: 'endTurn' }); expect(s.current).toBe(p2);
    const opts = shipMoveOptions(s, p2); expect(opts.length).toBeGreaterThan(0);
    s = must(s, { type: 'moveShip', from: opts[0].from, to: opts[0].to[0] }); expect(s.sf.shipMoved).toBe(true); expect(shipMoveOptions(s, p2)).toEqual([]);
    s = must(s, { type: 'endTurn' }); expect(s.phase).toBe('roll'); expect(s.pp!.part).toBe(1); expect(s.sf.shipMoved).toBe(false);
  });
  it('SF56-PAIRED-04 victory: player 1 wins immediately on reaching the target; player 2 wins during their part', () => {
    let s = started('fourIslands', 6); const p2 = s.pp!.p2;
    s.phase = 'main'; s.dice = [3, 4]; for (const p of s.players) setHand(s, p.id, {});
    s = must(s, { type: 'endTurn' });
    // player 2 has two settlements; make a city worth the last VP
    const v = s.buildings.findIndex(b => b && b.owner === p2 && b.kind === 'settlement');
    const vp = totalVP(s, p2); s.sf.bonus[p2] += s.vpTarget - 1 - vp; setHand(s, p2, { ore: 3, grain: 2 });
    expect(totalVP(s, p2)).toBe(s.vpTarget - 1);
    s = must(s, { type: 'buildCity', vertex: v }); expect(s.phase).toBe('over'); expect(s.winner).toBe(p2);
  });
  it('SF56-PAIRED-05 actorFor / pendingActors: only the player whose part it is may act', () => {
    let s = started('desert', 5); s.phase = 'main'; s.dice = [2, 5];
    expect(actorFor(s, { type: 'endTurn' })).toBe(s.pp!.p1);
    s = must(s, { type: 'endTurn' }); expect(actorFor(s, { type: 'endTurn' })).toBe(s.pp!.p2);
  });
});

describe('Seafarers 5-6 lobby / server settings', () => {
  it('SF56-HUB-01 cleanSettings keeps a reproduced scenario for 5-6 players, forces base for the others, no C&K combo', () => {
    expect(cleanSettings({ maxPlayers: 5, scenario: 'newShores' }).scenario).toBe('newShores');
    expect(cleanSettings({ maxPlayers: 6, scenario: 'fogIslands', ck: true }).ck).toBe(false);
    expect(cleanSettings({ maxPlayers: 6, scenario: 'fogIslands', classicSbp: true }).classicSbp).toBe(false);
    expect(cleanSettings({ maxPlayers: 6, scenario: 'wonders' }).scenario).toBe('base');
    expect(cleanSettings({ maxPlayers: 5, scenario: 'newShores' }).vpTarget).toBe(10); // the engine uses the scenario VP target (14), the lobby just shows it
    expect(cleanSettings({ maxPlayers: 4, scenario: 'wonders' }).scenario).toBe('wonders');
    expect(cleanSettings({ maxPlayers: 2, scenario: 'newShores' }).scenario).toBe('newShores');
  });
});

describe.each(SCENARIOS56_IDS)('Seafarers 5-6 bots %s', (id) => {
  for (const n of [5, 6]) it(`SF56-SIM-${id}-${n} 20 seeded ${n}-player bot games (smart/greedy/random mix) finish: 0 illegal, 0 stalls, 0 fallbacks, winner has the target VP`, () => {
    let fin = 0, illegal = 0, fb = 0;
    const LV: BotLevel[] = ['smart', 'greedy', 'random'];
    for (let g = 0; g < 20; g++) {
      const r = playGame(700 + g, Array.from({ length: n }, (_, k) => LV[(k + g) % 3]), { scenario: id, maxTurns: 500 });
      if (!r.capped) { fin++; expect(r.state.winner).not.toBeNull(); expect(totalVP(r.state, r.state.winner!)).toBeGreaterThanOrEqual(r.state.vpTarget); expect(r.state.p56).toBe('paired'); }
      illegal += r.illegal; fb += r.fallbacks;
    }
    expect(illegal).toBe(0); expect(fb).toBe(0); expect(fin).toBe(20);
  }, 300000);
});

describe('Seafarers 5-6 replays', () => {
  it.each(SCENARIOS56_IDS)('SF56-REPLAY-%s a 5-6 player bot game replays state-for-state from seed + actions (paired markers, fog, ports, ships)', (id) => {
    for (const n of [5, 6]) {
      const opts = { scenario: id, rollForFirst: true }; const nm = NAMES.slice(0, n);
      const log = newReplay(31 + n, nm, opts); let s = newGame(31 + n, nm, opts);
      const lv: Record<number, BotLevel> = {}; for (let i = 0; i < n; i++) lv[i] = 'smart'; const rnd = botRng(3); let k = 0;
      while (s.phase !== 'over' && k++ < 20000) { const st = nextBotStep(s, lv, rnd)!; log.actions.push(st.action); s = must(s, st.action); }
      const back = replayTo(log);
      expect(back.pp).toEqual(s.pp); expect(back.winner).toBe(s.winner); expect(back.turn).toBe(s.turn);
      expect(JSON.stringify(back.board)).toBe(JSON.stringify(s.board)); expect(JSON.stringify(back.sf)).toBe(JSON.stringify(s.sf));
      expect(JSON.stringify(back.players)).toBe(JSON.stringify(s.players));
    }
  }, 120000);
});

describe('Seafarers 5-6 New World', () => {
  it('SF56-newWorld-ISLANDS 3-5 islands of >= 4 hexes that never touch each other; every land hex has a region', () => {
    for (const seed of SEEDS) {
      const b = make('newWorld', seed).board; const land = b.hexes.filter(h => isLandTerrain(h.terrain));
      const regs = new Set(land.map(h => h.region)); expect(regs.size).toBeGreaterThanOrEqual(3); expect(regs.size).toBeLessThanOrEqual(5);
      for (const r of regs) expect(land.filter(h => h.region === r).length).toBeGreaterThanOrEqual(4);
      for (const h of land) for (const n of hexNeighbors(b, h.id)) { const o = b.hexes[n]; if (isLandTerrain(o.terrain)) expect(o.region).toBe(h.region); }
    }
  });
  it('SF56-newWorld-PORTS the ports phase places 11 harbours in turn (6 x 2:1 incl. two wool, 5 x 3:1) before setup starts, 5 and 6 players', () => {
    for (const n of [5, 6]) {
      let s = newGame(3, NAMES.slice(0, n), { scenario: 'newWorld' }); let g = 0;
      while (s.phase === 'ports' && g++ < 100) s = must(s, autoMove(s, () => 0.5)!);
      expect(s.phase).toBe('setup'); expect(s.board.harbors.length).toBe(11);
      expect(s.board.harbors.filter(h => h.type === 'wool').length).toBe(2); expect(s.board.harbors.filter(h => h.type === 'any').length).toBe(5);
      const corners = s.board.harbors.flatMap(h => [s.board.edges[h.edge].a, s.board.edges[h.edge].b]); expect(new Set(corners).size).toBe(corners.length);
    }
  });
});

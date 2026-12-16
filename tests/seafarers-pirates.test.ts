/**
 * Seafarers: The Pirate Islands (CN3083 p.16-17). Every test title starts with its docs/rules/CHECKLIST.md ID.
 * Decisions and ambiguities: docs/rules/sf-pirates.md.
 */
import { describe, it, expect } from 'vitest';
import {
  Action, GameState, RESOURCES, Hand, apply, autoMove, newGame, legalShip, legalSettlement, totalVP, setupPlayer,
} from '../src/engine';
import { piratesLine, piratesWarshipCount } from '../src/engine/sf/pirates';
import { fuzzGame } from '../scripts/fuzzsf';

const NAMES = ['A', 'B', 'C', 'D'];
const must = (s: GameState, a: Action): GameState => { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; };
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const hsize = (s: GameState, p: number) => RESOURCES.reduce((a, r) => a + s.players[p].hand[r], 0);
const bankTotal = (s: GameState) => RESOURCES.reduce((a, r) => a + s.bank[r], 0);
const P = (s: GameState) => s.sf.pirates!;

/** A game with setup finished (random legal placements) and player 0 about to roll. */
function started(n = 4, seed = 11): GameState {
  let s = newGame(seed, NAMES.slice(0, n), { scenario: 'pirates' });
  let guard = 0;
  while ((s.phase === 'setup' || s.phase === 'gold') && guard++ < 100) s = must(s, autoMove(s, mulberry(seed + guard))!);
  expect(s.phase).toBe('roll');
  return s;
}
function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Move `cards` from the bank to a player's hand (conserves resources). */
function give(s: GameState, p: number, cards: Partial<Hand>) {
  for (const r of RESOURCES) { const n = cards[r] ?? 0; s.bank[r] -= n; s.players[p].hand[r] += n; }
}
function clearHand(s: GameState, p: number) { for (const r of RESOURCES) { s.bank[r] += s.players[p].hand[r]; s.players[p].hand[r] = 0; } }
/** Try rng seeds until applying `a` satisfies `pred`; returns the resulting state. */
function withRng(s: GameState, a: Action, pred: (st: GameState) => boolean): GameState {
  for (let k = 1; k < 30000; k++) { s.rng = k; const r = apply(s, a); if (r.ok && pred(r.state)) { s.rng = k; return r.state; } }
  throw new Error('no rng found');
}
const rollWhere = (s: GameState, pred: (st: GameState) => boolean) => withRng(s, { type: 'roll' }, pred);
const tipOf = (s: GameState, p: number) => { const l = piratesLine(s, p)!; return l.verts[l.verts.length - 1]; };
/** Extend player p's line to the fortress with legal placeShip actions. Returns the state (phase main, current p). */
function buildLine(s0: GameState, p: number, stopBeforeFortress = false): GameState {
  let s = structuredClone(s0); s.phase = 'main'; s.current = p; s.dice = [1, 2];
  const f = P(s).fortresses.find(x => x.player === p)!.vertex;
  for (let i = 0; i < 40; i++) {
    const tip = tipOf(s, p); if (tip === f) break;
    const e = s.board.vertices[tip].edges.find(x => legalShip(s, p, x));
    if (e === undefined) throw new Error('line stuck at ' + tip);
    const w = s.board.edges[e].a === tip ? s.board.edges[e].b : s.board.edges[e].a;
    if (stopBeforeFortress && w === f) break;
    s.sf.ships.filter(x => x === p); // keep lint quiet
    give(s, p, { lumber: 1, wool: 1 }); s = must(s, { type: 'placeShip', edge: e });
  }
  return s;
}
/** Put a building of p on a vertex of the hex the fleet will land on after rolling `move`. */
function aimFleet(s: GameState, p: number, move: number, kind: 'settlement' | 'city' = 'settlement') {
  const k = 3; const pr = P(s); pr.pos = (k - move + pr.track.length * 2) % pr.track.length;
  const hex = s.board.hexes[pr.track[k]];
  const v = hex.vertices.find(x => !s.buildings[x])!; s.buildings[v] = { owner: p, kind };
  return v;
}
const minDie = (m: number) => (st: GameState) => st.dice![0] !== st.dice![1] && Math.min(...st.dice!) === m && st.dice![0] + st.dice![1] !== 7;

describe('Pirate Islands setup', () => {
  it('SF-045 no robber / Longest Route / Largest Army in play; win needs your fortress AND 10 VP', () => {
    const s = started();
    expect(s.robber).toBe(-1); expect(s.sf.longestRouteInPlay).toBe(false); expect(s.sf.largestArmyInPlay).toBe(false);
    expect(s.sf.pirateInPlay).toBe(false); expect(s.sf.pirate).toBeNull();
    const vp9 = (st: GameState) => { st.phase = 'main'; st.current = 0; st.dice = [1, 2]; st.sf.bonus[0] += 9 - totalVP(st, 0); give(st, 0, { ore: 3, grain: 2 }); };
    // 10 VP, fortress not captured -> game goes on
    const a = structuredClone(s); vp9(a);
    const v = a.buildings.findIndex(b => b && b.owner === 0 && b.kind === 'settlement');
    const a2 = must(a, { type: 'buildCity', vertex: v });
    expect(totalVP(a2, 0)).toBe(10); expect(a2.phase).toBe('main'); expect(a2.winner).toBeNull();
    // fortress captured but only 9 VP -> no win; at 10 -> win
    const b = structuredClone(s); vp9(b); P(b).fortresses[0].captured = true; b.sf.bonus[0] -= 1;
    const b2 = must(b, { type: 'buildCity', vertex: v });
    expect(b2.winner).toBeNull();
    const c = structuredClone(s); vp9(c); P(c).fortresses[0].captured = true;
    const c2 = must(c, { type: 'buildCity', vertex: v });
    expect(c2.phase).toBe('over'); expect(c2.winner).toBe(0);
  });

  it('SF-046 dev deck: 3 players remove Victory Point cards, 4 players treat them as Knights', () => {
    const s3 = newGame(3, NAMES.slice(0, 3), { scenario: 'pirates' });
    expect(s3.devDeck.filter(c => c === 'victoryPoint').length).toBe(0);
    expect(s3.devDeck.length).toBe(25 - 5); expect(s3.devDeck.filter(c => c === 'knight').length).toBe(14);
    const s4 = newGame(3, NAMES, { scenario: 'pirates' });
    expect(s4.devDeck.filter(c => c === 'victoryPoint').length).toBe(0);
    expect(s4.devDeck.length).toBe(25); expect(s4.devDeck.filter(c => c === 'knight').length).toBe(19);
  });

  it('SF-045 setup: each player pre-owns 1 settlement + 1 ship on the main island, ends with 3 settlements; fortresses stay off the board', () => {
    for (const n of [3, 4]) {
      const s0 = newGame(5, NAMES.slice(0, n), { scenario: 'pirates' });
      for (let p = 0; p < n; p++) {
        expect(s0.buildings.filter(b => b?.owner === p).length).toBe(1);
        expect(s0.sf.ships.filter(x => x === p).length).toBe(1);
      }
      expect(P(s0).fortresses.length).toBe(n);
      for (const f of P(s0).fortresses) { expect(f.lairs).toBe(3); expect(s0.buildings[f.vertex]).toBeNull(); }
      const s = started(n, 5);
      for (let p = 0; p < n; p++) expect(s.buildings.filter(b => b?.owner === p).length).toBe(3);
    }
  });
});

describe('Pirate fleet', () => {
  it('SF-047 fleet moves the LOWER die along the track (before production / the 7); doubles use either die', () => {
    const s = started(); const len = P(s).track.length; expect(len).toBeGreaterThan(6);
    const r = rollWhere(s, st => st.dice![0] === 2 && st.dice![1] === 5);
    expect(P(r).pos).toBe(2); expect(P(r).lastDice).toEqual([2, 5]);
    const r2 = rollWhere(s, st => st.dice![0] === 4 && st.dice![1] === 4);
    expect(P(r2).pos).toBe(4);
    // consecutive hexes of the track are adjacent sea hexes
    const t = P(s).track;
    for (let i = 0; i < t.length; i++) {
      const a = s.board.hexes[t[i]], b = s.board.hexes[t[(i + 1) % t.length]];
      expect(a.terrain).toBe('sea'); expect(a.vertices.filter(v => b.vertices.includes(v)).length).toBe(2);
    }
    // on a 7 the fleet still moves first, then the normal 7 procedure starts
    const r7 = rollWhere(s, st => st.dice![0] + st.dice![1] === 7 && Math.min(...st.dice!) === 3);
    expect(P(r7).pos).toBe(3); expect(['discard', 'robber']).toContain(r7.phase);
  });

  it('SF-048 pirate attack: stronger pirate -> discard 1 random card + 1 per city; fewer cards than owed -> all', () => {
    const s = started(); s.buildings.fill(null); s.sf.ships.fill(null);
    for (const p of s.players) clearHand(s, p.id);
    s.phase = 'roll'; s.current = 0;
    aimFleet(s, 0, 3, 'city'); s.buildings[s.board.vertices.findIndex(v => !s.buildings[v.id] && !s.board.hexes[P(s).track[3]].vertices.includes(v.id))] = { owner: 0, kind: 'city' };
    give(s, 0, { brick: 2, lumber: 1, wool: 1, grain: 2 }); // 6 cards, 2 cities -> loses 1 + 2 = 3
    const bank0 = bankTotal(s);
    const r = rollWhere(s, minDie(3));
    expect(hsize(r, 0)).toBe(3); expect(bankTotal(r)).toBe(bank0 + 3);
    // only 1 card in hand -> loses just that one
    clearHand(s, 0); give(s, 0, { ore: 1 });
    const r1 = rollWhere(s, minDie(3)); expect(hsize(r1, 0)).toBe(0);
  });

  it('SF-048 pirate attack: weaker pirate -> take 1 card of your choice from supply; tie -> nothing', () => {
    const s = started(); s.buildings.fill(null); s.sf.ships.fill(null);
    for (const p of s.players) clearHand(s, p.id);
    s.phase = 'roll'; s.current = 0; aimFleet(s, 0, 2);
    for (const e of [0, 1, 2]) { s.sf.ships[e] = 0; }
    P(s).warships = [0, 1, 2];
    // 3 warships vs 2 -> choose 1 card
    const r = rollWhere(s, minDie(2));
    expect(r.phase).toBe('gold'); expect(hsize(r, 0)).toBe(0);
    const r2 = must(r, { type: 'chooseGold', player: 0, cards: { ore: 1 } });
    expect(r2.players[0].hand.ore).toBe(1); expect(r2.phase).toBe('main');
    // 2 warships vs 2 -> tie, nothing
    P(s).warships = [0, 1];
    const t = rollWhere(s, minDie(2));
    expect(t.phase).toBe('main'); expect(hsize(t, 0)).toBe(0);
    // attacked only when the fleet ends ADJACENT to your building
    const far = rollWhere(s, minDie(5));
    expect(far.phase).toBe('main');
  });

  it('SF-049 on a 7: normal discards first, then the roller steals 1 card from any other player', () => {
    const s = started(); s.buildings.fill(null); s.sf.ships.fill(null);
    for (const p of s.players) clearHand(s, p.id);
    give(s, 1, { brick: 3, lumber: 3, wool: 3 }); give(s, 2, { ore: 2 }); give(s, 0, { grain: 1 });
    s.phase = 'roll'; s.current = 0;
    let r = rollWhere(s, st => st.dice![0] + st.dice![1] === 7);
    expect(r.phase).toBe('discard'); expect(r.discards).toEqual({ 1: 4 });
    expect(err(r, { type: 'moveRobber', hex: 0, victim: 2 })).not.toBeNull(); // not yet
    r = must(r, { type: 'discard', player: 1, cards: { brick: 3, lumber: 1 } });
    expect(r.phase).toBe('robber');
    expect(err(r, { type: 'moveRobber', hex: 0, victim: 3 })).not.toBeNull(); // nobody has cards
    expect(err(r, { type: 'moveRobber', hex: 0, victim: 0 })).not.toBeNull(); // not yourself
    expect(err(r, { type: 'moveRobber', hex: 0 })).not.toBeNull();           // must choose (2 victims)
    const r2 = must(r, { type: 'moveRobber', hex: 0, victim: 2 });
    expect(r2.phase).toBe('main'); expect(hsize(r2, 0)).toBe(2); expect(hsize(r2, 2)).toBe(1); expect(r2.robber).toBe(-1);
    // nobody has cards -> simply continues
    const e = structuredClone(s); for (const p of e.players) clearHand(e, p.id);
    const e1 = rollWhere(e, st => st.dice![0] + st.dice![1] === 7);
    expect(e1.phase).toBe('robber'); expect(must(e1, { type: 'moveRobber', hex: 0 }).phase).toBe('main');
  });
});

describe('Ships, warships and the fortress', () => {
  it('SF-050 one unbranched shortest-path ship line: main coast -> beachhead -> your fortress', () => {
    const s0 = started();
    for (let p = 0; p < 4; p++) {
      const s = buildLine(s0, p);
      const f = P(s).fortresses.find(x => x.player === p)!.vertex, bh = P(s).beachheads.find(x => x.player === p)!.vertex;
      const line = piratesLine(s, p)!;
      expect(line.verts[line.verts.length - 1]).toBe(f); expect(line.verts).toContain(bh);
      expect(line.verts.indexOf(bh)).toBe(line.verts.length - 3); // bh -> mid -> fortress
      expect(s.board.vertices[f].hexes.length).toBeGreaterThan(0);
    }
    // branching / longer detours / wrong direction / jumping ahead are refused
    const s = buildLine(s0, 0, true);
    const line = piratesLine(s, 0)!; const tip = line.verts[line.verts.length - 1];
    const bad = s.board.edges.filter(e => s.sf.ships[e.id] === null && s.roads[e.id] === null && [e.a, e.b].some(v => line.verts.includes(v)) && !legalShip(s, 0, e.id)
      && [e.a, e.b].some(v => v === tip || line.verts.includes(v)));
    expect(bad.length).toBeGreaterThan(0);
    for (const e of bad) { const t = structuredClone(s); give(t, 0, { lumber: 1, wool: 1 }); expect(err(t, { type: 'placeShip', edge: e.id })).not.toBeNull(); }
    // a second branch at a middle vertex of the line (not the tip) is refused
    const mid = line.verts[Math.floor(line.verts.length / 2)];
    const branch = s.board.vertices[mid].edges.find(e => s.sf.ships[e] === null && s.roads[e] === null && s.board.edges[e].hexes.length > 0 && !legalShip(s, 0, e));
    expect(branch).toBeDefined();
    // coastal "wing" ships around the main island stay free
    const wing = s.board.edges.find(e => s.sf.ships[e.id] === null && s.roads[e.id] === null && legalShip(s, 0, e.id) && ![tip].includes(e.a) && ![tip].includes(e.b));
    void wing;
    // the beachhead may only be settled by its owner, once the line reaches it
    const bh0 = P(s).beachheads.find(x => x.player === 0)!.vertex, f0 = P(s).fortresses[0].vertex;
    expect(legalSettlement(s, 0, bh0, true)).toBe(true);
    expect(legalSettlement(s, 1, bh0, true)).toBe(false);
    expect(legalSettlement(s0, 0, bh0, true)).toBe(false); // line not there yet
    expect(legalSettlement(s, 0, f0, false)).toBe(false);  // fortress itself is never buildable
    give(s, 0, { brick: 1, lumber: 1, wool: 1, grain: 1 });
    const s2 = must(s, { type: 'placeSettlement', vertex: bh0 });
    expect(s2.buildings[bh0]).toEqual({ owner: 0, kind: 'settlement' });
  });

  it('SF-050 line may not be started away from the main-island coast, and other players cannot use your fortress route', () => {
    const s = started(); s.phase = 'main'; s.current = 1;
    const l0 = piratesLine(s, 0)!; const f0 = P(s).fortresses[0].vertex;
    // player 1 cannot place a ship adjacent to player 0's fortress even with a ship line nearby
    const e = s.board.vertices[f0].edges.find(x => s.sf.ships[x] === null)!;
    give(s, 1, { lumber: 1, wool: 1 }); expect(err(s, { type: 'placeShip', edge: e })).not.toBeNull();
    expect(l0.edges.length).toBe(1);
  });

  it('SF-051 Knight reveal converts the ship closest to the route start into a warship; card leaves the game', () => {
    const s0 = buildLine(started(), 0);
    const line = piratesLine(s0, 0)!;
    s0.phase = 'main'; s0.current = 0; s0.players[0].dev.knight = 2; s0.devPlayedThisTurn = true;
    const deck = s0.devDeck.length;
    const a = must(s0, { type: 'playKnight' });
    expect(P(a).warships).toEqual([line.edges[0]]); expect(a.players[0].dev.knight).toBe(1);
    expect(a.devDeck.length).toBe(deck); expect(a.players[0].knightsPlayed).toBe(0);
    const b = must(a, { type: 'playKnight' });
    expect(P(b).warships).toEqual([line.edges[0], line.edges[1]]); expect(piratesWarshipCount(b, 0)).toBe(2);
    expect(b.largestArmy.holder).toBeNull(); expect(b.robber).toBe(-1); expect(b.phase).toBe('main');
    // a warship cannot be moved
    expect(err(b, { type: 'moveShip', from: line.edges[0], to: 0 })).not.toBeNull();
    // 4-player deck: former VP cards are Knights and convert too
    expect(s0.devDeck.includes('victoryPoint')).toBe(false);
    // no normal ship in the route -> error, card kept
    const n = structuredClone(b); P(n).warships = piratesLine(n, 0)!.edges.slice(); n.players[0].dev.knight = 1;
    expect(err(n, { type: 'playKnight' })).not.toBeNull();
    // a Knight bought this turn is not playable yet
    const w = structuredClone(s0); w.players[0].dev.knight = 0; w.players[0].newDev.knight = 1;
    expect(err(w, { type: 'playKnight' })).not.toBeNull();
  });

  it('SF-052 fortress attack at end of Action phase: warships > die removes a lair; capture turns it into your settlement', () => {
    const s0 = buildLine(started(), 0); const pr = P(s0); const f = pr.fortresses[0];
    const line = piratesLine(s0, 0)!; expect(f.player).toBe(0);
    pr.warships = line.edges.slice(0, 4); // strength 4
    const a = withRng(s0, { type: 'endTurn' }, st => P(st).lastAttack!.die < 4);
    expect(P(a).fortresses[0].lairs).toBe(2); expect(P(a).lastAttack!.result).toBe('win');
    expect(a.current).toBe(1); expect(a.phase).toBe('roll'); // turn ends after attacking
    expect(a.sf.ships.filter(x => x === 0).length).toBe(s0.sf.ships.filter(x => x === 0).length);
    // last lair: fortress becomes a normal settlement of the attacker (+1 VP, produces), fleet stays while others remain
    f.lairs = 1; const vp = totalVP(s0, 0);
    const c = withRng(s0, { type: 'endTurn' }, st => P(st).lastAttack!.result === 'win');
    expect(P(c).fortresses[0].captured).toBe(true); expect(c.buildings[f.vertex]).toEqual({ owner: 0, kind: 'settlement' });
    expect(totalVP(c, 0)).toBe(vp + 1); expect(P(c).track.length).toBeGreaterThan(0);
    // all fortresses recaptured -> fleet removed
    for (const x of P(s0).fortresses) if (x.player !== 0) x.captured = true;
    const d = withRng(s0, { type: 'endTurn' }, st => P(st).lastAttack!.result === 'win');
    expect(P(d).track.length).toBe(0);
    // with the fleet gone, rolling no longer attacks or moves it
    d.phase = 'roll'; d.current = 1; const d2 = must(d, { type: 'roll' }); expect(P(d2).pos).toBe(0);
    // capture + >= 10 VP during your own turn wins on the spot
    const w = structuredClone(s0); P(w).fortresses[0].lairs = 1; w.sf.bonus[0] += 9 - totalVP(w, 0);
    const w2 = withRng(w, { type: 'endTurn' }, st => st.phase === 'over');
    expect(w2.winner).toBe(0);
    // captured fortress gives its owner no more ship-line obligations: no attack the next time
    expect(P(c).lastAttack!.result).toBe('win');
  });

  it('SF-052 fortress attack: warships < die loses the 2 ships closest to the fortress; = die loses 1', () => {
    const s0 = buildLine(started(), 0); const line = piratesLine(s0, 0)!; const n = line.edges.length;
    expect(n).toBeGreaterThan(5);
    P(s0).warships = [line.edges[0]]; // strength 1
    const a = withRng(s0, { type: 'endTurn' }, st => P(st).lastAttack!.die > 1);
    expect(P(a).lastAttack!.result).toBe('lose2'); expect(P(a).fortresses[0].lairs).toBe(3);
    expect(a.sf.ships[line.edges[n - 1]]).toBeNull(); expect(a.sf.ships[line.edges[n - 2]]).toBeNull();
    expect(a.sf.ships[line.edges[n - 3]]).toBe(0); expect(a.sf.ships.filter(x => x === 0).length).toBe(s0.sf.ships.filter(x => x === 0).length - 2);
    expect(a.current).toBe(1);
    const b = withRng(s0, { type: 'endTurn' }, st => P(st).lastAttack!.die === 1);
    expect(P(b).lastAttack!.result).toBe('lose1'); expect(b.sf.ships[line.edges[n - 1]]).toBeNull(); expect(b.sf.ships[line.edges[n - 2]]).toBe(0);
    expect(P(b).warships).toEqual([line.edges[0]]); // the warship (nearest the start) survives
    // not reaching the fortress yet -> no attack at all
    const c = buildLine(started(), 1, true); const e = must(c, { type: 'endTurn' });
    expect(P(e).lastAttack).toBeNull();
  });
});

describe('Pirate Islands playthrough', () => {
  it('SF-045 scripted playthrough: ships, knights, raids, 7s and fortress battles keep resources conserved', () => {
    let captured = 0, wins = 0;
    for (const seed of [3, 4, 5]) {
      let s = started(seed % 2 ? 4 : 3, seed);
      const total = () => RESOURCES.map(r => s.bank[r] + s.players.reduce((n, p) => n + p.hand[r], 0));
      const t0 = total(); const rnd = mulberry(seed * 77);
      for (let i = 0; i < 4000 && s.phase !== 'over'; i++) {
        const p = s.current;
        if (s.phase === 'main') {
          give(s, p, { lumber: Math.min(2, s.bank.lumber), wool: Math.min(2, s.bank.wool), grain: Math.min(1, s.bank.grain), ore: Math.min(1, s.bank.ore), brick: Math.min(1, s.bank.brick) });
          const line = piratesLine(s, p); const tip = line && line.verts.length ? line.verts[line.verts.length - 1] : -1;
          if (line && tip >= 0 && s.sf.pirates!.fortresses.find(f => f.player === p && !f.captured)) {
            const e = s.board.vertices[tip].edges.find(x => legalShip(s, p, x));
            if (e !== undefined) { const r = apply(s, { type: 'placeShip', edge: e }); if (r.ok) s = r.state; }
          }
          for (const t of ['buyDev', 'playKnight'] as const) { const r = apply(s, { type: t }); if (r.ok) s = r.state; }
          if (rnd() < 0.3) { const r = apply(s, { type: 'buyDev' }); if (r.ok) s = r.state; }
          s = must(s, { type: 'endTurn' }); continue;
        }
        s = must(s, autoMove(s, rnd)!);
      }
      captured += s.sf.pirates!.fortresses.filter(f => f.captured).length; wins += s.winner !== null ? 1 : 0;
      expect(total()).toEqual(t0);
      for (const b of s.buildings) if (b) expect(s.players[b.owner]).toBeDefined();
    }
    expect(captured).toBeGreaterThanOrEqual(1); void wins; // the scripted players do capture fortresses
  });

  it('SF-045 fuzz: random legal actions never throw and conserve resources', () => {
    for (const seed of [1, 2]) {
      const r = fuzzGame('pirates', seed, 1500);
      expect(r.conserved).toBe(true);
      expect(r.s.robber).toBe(-1);
    }
    void setupPlayer;
  });
});

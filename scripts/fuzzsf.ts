import { Action, GameState, RESOURCES, SF_SCENARIOS, apply, autoMove, newGame, ScenarioId, actorFor } from '../src/engine';

/** Generic random-candidate fuzzer: tries lots of syntactically valid actions, applies the ones the engine accepts. */
export function fuzzGame(scn: ScenarioId, seed: number, maxSteps = 4000, players = 4) {
  let s = newGame(seed, ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, players), { scenario: scn });
  let rs = seed * 31 + 7; const rnd = () => { rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0; return rs / 4294967296; };
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  let steps = 0, applied = 0;
  const total = () => RESOURCES.map(r => s.bank[r] + s.players.reduce((n, p) => n + p.hand[r], 0));
  const start = total();
  while (s.phase !== 'over' && steps++ < maxSteps) {
    const p = s.current;
    const cands: Action[] = [];
    if (s.phase === 'main' || s.phase === 'roadBuilding') {
      for (let i = 0; i < 6; i++) {
        cands.push({ type: 'placeRoad', edge: Math.floor(rnd() * s.board.edges.length) });
        cands.push({ type: 'placeShip', edge: Math.floor(rnd() * s.board.edges.length) });
        cands.push({ type: 'placeSettlement', vertex: Math.floor(rnd() * s.board.vertices.length) });
        cands.push({ type: 'moveShip', from: Math.floor(rnd() * s.board.edges.length), to: Math.floor(rnd() * s.board.edges.length) });
      }
      cands.push({ type: 'buildCity', vertex: Math.floor(rnd() * s.board.vertices.length) });
      cands.push({ type: 'buyDev' }, { type: 'playKnight' }, { type: 'playRoadBuilding' });
      if (rnd() < 0.15) cands.push({ type: 'endTurn' });
    }
    const auto = autoMove(s, rnd);
    let a: Action | null = null;
    for (const c of cands.sort(() => rnd() - 0.5)) {
      if (s.phase === 'main' || s.phase === 'roadBuilding') { const r = apply(s, c); if (r.ok) { a = c; break; } }
    }
    // give the player resources now and then so building happens
    if (!a && s.phase === 'main' && rnd() < 0.5) { for (const r of RESOURCES) if (s.bank[r] > 0) { s.bank[r]--; s.players[p].hand[r]++; } continue; }
    a = a ?? auto;
    if (!a) break;
    const r = apply(s, a);
    if (!r.ok) throw new Error(`autoMove produced illegal ${JSON.stringify(a)}: ${r.error} (phase ${s.phase})`);
    void actorFor;
    s = r.state; applied++;
  }
  const end = total();
  return { s, steps, applied, conserved: start.every((v, i) => v === end[i]) };
}

if (process.argv[1]?.endsWith('fuzzsf.ts')) {
  for (const id of SF_SCENARIOS) {
    for (let seed = 1; seed <= 3; seed++) {
      try {
        const r = fuzzGame(id, seed);
        const ships = r.s.sf.ships.filter(x => x !== null).length;
        console.log(id, seed, 'phase', r.s.phase, 'turn', r.s.turn, 'applied', r.applied, 'ships', ships, 'bonus', r.s.sf.bonus.join(','), 'gold?', Object.keys(r.s.sf.gold).length, 'conserved', r.conserved);
      } catch (e) { console.log(id, seed, 'ERROR', String(e).slice(0, 300)); }
    }
  }
}

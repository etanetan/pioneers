/** Cloth for Catan (CN3083 p.14-15). Decisions: docs/rules/sf-tribe-cloth.md. */
import { GameState } from '../types';
import { totalVP } from '../game';

/** Called once from newGame: villages = board hexes with `village`, 5 cloth each, general supply 10 (50 tokens total). */
export function initCloth(s: GameState): void {
  const villages = s.board.hexes.filter(h => h.village).map(h => ({ hex: h.id, cloth: 5, traders: [] as number[] }));
  s.sf.cloth = { villages, supply: 50 - 5 * villages.length, held: s.players.map(() => 0) };
}

/** Vertices touching a village hex -> village indices. */
function villageVertices(s: GameState): Map<number, number[]> {
  const m = new Map<number, number[]>();
  s.sf.cloth!.villages.forEach((vl, i) => {
    for (const v of s.board.hexes[vl.hex].vertices) { const a = m.get(v) ?? []; a.push(i); m.set(v, a); }
  });
  return m;
}

/** Vertices reachable from `start` over player p's roads/ships (an opponent building ends a route: reached, not passed), ignoring edge `skip`. */
function reach(s: GameState, p: number, start: number, skip: number): Set<number> {
  const seen = new Set<number>([start]); const stack = [start];
  while (stack.length) {
    const v = stack.pop()!;
    const b = s.buildings[v];
    if (b && b.owner !== p) continue;
    for (const e of s.board.vertices[v].edges) {
      if (e === skip || (s.roads[e] !== p && s.sf.ships[e] !== p)) continue;
      const ed = s.board.edges[e]; const w = ed.a === v ? ed.b : ed.a;
      if (!seen.has(w)) { seen.add(w); stack.push(w); }
    }
  }
  return seen;
}

/** Village indices joined to one of p's buildings by a route of p's roads/ships (at least one piece long). */
function connectedVillages(s: GameState, p: number): Set<number> {
  const out = new Set<number>(); const vv = villageVertices(s);
  s.buildings.forEach((b, v) => {
    if (!b || b.owner !== p) return;
    for (const w of reach(s, p, v, -1)) if (w !== v) for (const i of vv.get(w) ?? []) out.add(i);
  });
  return out;
}

/** After any placement or ship move by player p: establish trade with newly connected villages (take 1 cloth each). */
export function clothAfterBuild(s: GameState, p: number): void {
  const c = s.sf.cloth; if (!c) return;
  for (const i of connectedVillages(s, p)) {
    const vl = c.villages[i];
    if (vl.traders.includes(p)) continue;
    vl.traders.push(p);
    if (vl.cloth > 0) { vl.cloth--; c.held[p]++; s.log.push(`${s.players[p].name} establishes trade with a village and takes 1 cloth.`); }
    else s.log.push(`${s.players[p].name} establishes trade with an empty village.`);
  }
}

/** Production phase: villages whose number was rolled give 1 cloth to each trader (extra from the supply if short; an empty village is silent). */
export function clothProduce(s: GameState, sum: number): void {
  const c = s.sf.cloth; if (!c) return;
  for (const vl of c.villages) {
    if (s.board.hexes[vl.hex].number !== sum || vl.cloth <= 0) continue;
    for (const p of vl.traders) {
      if (vl.cloth > 0) { vl.cloth--; c.held[p]++; }
      else if (c.supply > 0) { c.supply--; c.held[p]++; }
    }
  }
}

/** True if the ship on `edge` is part of a closed route (one of p's buildings <-> a village) and so may not be moved. */
export function clothShipClosed(s: GameState, p: number, edge: number): boolean {
  if (!s.sf.cloth) return false;
  const vv = villageVertices(s); const ed = s.board.edges[edge];
  const a = reach(s, p, ed.a, edge), b = reach(s, p, ed.b, edge);
  const hasB = (r: Set<number>) => [...r].some(v => s.buildings[v]?.owner === p);
  const hasV = (r: Set<number>) => [...r].some(v => vv.has(v));
  if (a.has(ed.b)) return hasB(a) && hasV(a); // edge on a cycle: whole component
  return (hasB(a) && hasV(b)) || (hasB(b) && hasV(a));
}

/** End of a player's turn: 5+ villages without cloth => game ends; most VP wins, tie => most cloth, then lowest seat. */
export function clothEndTurn(s: GameState): void {
  const c = s.sf.cloth; if (!c) return;
  if (c.villages.filter(v => v.cloth === 0).length < 5) return;
  let w = s.players.map(p => p.id);
  const keep = (f: (i: number) => number) => { const m = Math.max(...w.map(f)); w = w.filter(i => f(i) === m); };
  keep(i => totalVP(s, i));
  if (w.length > 1) keep(i => c.held[i]);
  s.phase = 'over'; s.winner = w[0];
  s.log.push(`5 villages are out of cloth: ${s.players[w[0]].name} wins!`);
}

/** VP from cloth (1 per 2 tokens). */
export function clothVP(s: GameState, p: number): number { return Math.floor((s.sf.cloth?.held[p] ?? 0) / 2); }

/** May player p move the pirate? (needs a route to a village) */
export function clothPirateAllowed(s: GameState, p: number): boolean { return connectedVillages(s, p).size > 0; }

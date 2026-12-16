// Engine perf profile.  npx tsx scripts/perf.ts [--golden out.json | --check golden.json] [--bots]
// Plays seeded bot-free fuzz games per scenario and micro-times the hot engine paths.
import { writeFileSync, readFileSync } from 'node:fs';
import { GameState, SF_SCENARIOS, ScenarioId, apply, cloneState, legalShip, shipMoveOptions, longestRoadLength, newGame } from '../src/engine';
import { fuzzGame } from './fuzzsf';

const now = () => Number(process.hrtime.bigint()) / 1e6;
const hash = (x: unknown) => { const t = JSON.stringify(x); let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16) + ':' + t.length; };
const arg = (k: string) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };

const STEPS = 2500;
const golden: Record<string, string> = {};
console.log('== fuzz games (bot-free, 2500 steps) ==');
const games: Record<string, GameState> = {};
for (const id of SF_SCENARIOS) {
  const t0 = now(); let tot = 0;
  for (const seed of [1, 2]) { const r = fuzzGame(id, seed, STEPS); tot += r.applied; golden[`${id}:${seed}`] = hash(r.s); if (seed === 2) games[id] = r.s; }
  console.log(id.padEnd(12), ((now() - t0) / 1000).toFixed(2) + 's', 'applied', tot);
}

function time(label: string, n: number, f: () => void) {
  f(); const t0 = now(); for (let i = 0; i < n; i++) f(); const dt = (now() - t0) / n;
  console.log(label.padEnd(44), dt.toFixed(4) + ' ms');
}
console.log('== micro (per scenario, fuzz state after 700 steps; all 4 players) ==');
for (const id of SF_SCENARIOS) {
  const s0 = fuzzGame(id, 2, 700).s; const s: GameState = cloneState(s0); s.phase = 'main'; s.sf.shipMoved = false; s.sf.shipsNew = []; s.dice = [3, 4];
  for (const p of s.players) for (const r of Object.keys(p.hand)) (p.hand as any)[r] = Math.max((p.hand as any)[r], 3);
  const ships = s.sf.ships.filter(x => x !== null).length;
  console.log('-', id, `(ships ${ships}, roads ${s.roads.filter(x => x !== null).length})`);
  let legalEdge = -1; for (let e = 0; e < s.board.edges.length && legalEdge < 0; e++) if (legalShip(s, s.current, e)) legalEdge = e;
  time('  structuredClone(state) [old apply cost]', 50, () => structuredClone(s));
  time('  cloneState(state)', 200, () => cloneState(s));
  time('  apply(roll)', 200, () => { s.phase = 'roll'; apply(s, { type: 'roll' }); s.phase = 'main'; });
  if (legalEdge >= 0) time('  apply(placeShip) legal', 200, () => { apply(s, { type: 'placeShip', edge: legalEdge }); }); else console.log('  apply(placeShip) legal                     (no legal edge)');
  time('  legalShip over all edges (x4 players)', 100, () => { for (const p of s.players) for (let e = 0; e < s.board.edges.length; e++) legalShip(s, p.id, e); });
  time('  shipMoveOptions (x4 players)', 50, () => { for (const p of s.players) shipMoveOptions(s, p.id); });
  time('  longestRoadLength (x4 players)', 100, () => { for (const p of s.players) longestRoadLength(s, p.id); });
}
// synthetic: 15 roads + 15 ships for one player on a scenario board
{
  const s = newGame(5, ['a', 'b', 'c', 'd'], { scenario: 'newShores' });
  let n = 0;
  for (const e of s.board.edges) { if (n >= 15) break; s.roads[e.id] = 0; n++; }
  n = 0;
  for (const e of s.board.edges) { if (n >= 15) break; if (s.roads[e.id] === null) { s.sf.ships[e.id] = 0; n++; } }
  time('longestRoadLength 15 roads+15 ships', 20, () => longestRoadLength(s, 0));
}
const out = arg('golden'); if (out) writeFileSync(out, JSON.stringify(golden, null, 1));
const chk = arg('check');
if (chk) {
  const g = JSON.parse(readFileSync(chk, 'utf8')); let bad = 0;
  for (const k of Object.keys(g)) if (g[k] !== golden[k]) { bad++; console.log('MISMATCH', k, g[k], golden[k]); }
  console.log(bad ? `GOLDEN MISMATCHES: ${bad}` : `golden OK (${Object.keys(g).length} games identical)`);
}
if (process.argv.includes('--bots')) {
  // required lazily so the engine profile still runs while src/bots is being edited
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { nextBotStep, botRng } = require('../src/bots');
  console.log('== 4-bot smart games ==');
  for (const id of ['base', ...SF_SCENARIOS] as ScenarioId[]) {
    const t0 = now(); let s = newGame(11, ['a', 'b', 'c', 'd'], { scenario: id }); const rnd = botRng(99); let acts = 0;
    const lv = { 0: 'smart', 1: 'smart', 2: 'smart', 3: 'smart' } as any;
    while (s.phase !== 'over' && acts < 4000 && s.turn <= 200) { const st = nextBotStep(s, lv, rnd); if (!st) break; const r = apply(s, st.action); if (!r.ok) break; s = r.state; acts++; }
    console.log(id.padEnd(12), ((now() - t0) / 1000).toFixed(2) + 's', 'actions', acts, 'turn', s.turn, s.phase);
  }
}

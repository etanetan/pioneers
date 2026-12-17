// Diagnostic: how many bot roads are "wasted" (built with no legal settlement site reachable afterwards)?
//   npx tsx scripts/roadwaste.ts [--games 40] [--scenario base|newShores|...] [--ck] [--seed 1] [--mix]
// Also 'nonAdvancing' = no currently-legal site got strictly closer (free-edge distance) and no site was already buildable.
// Wasted road = after the road is placed, the builder has ZERO legal settlement sites (empty vertex, distance rule, land,
// scenario restrictions) within 2 free land edges of its network (own buildings + road/ship ends; paths may not pass
// through opponent buildings) AND the road is not a competitive Longest-Road bid
// (len_after + 2 >= max(5, record + (holder===me ? 0 : 1))). Builds with 5 settlements already are exempt (no use for spots).
import { apply, newGame, longestRoadLength, legalSettlement } from '../src/engine';
import { edgeLand } from '../src/engine/geo';
import { botRng, nextBotStep, BotLevel } from '../src/bots';
import type { GameState, ScenarioId } from '../src/engine/types';

const arg = (k: string, d: string) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const GAMES = Number(arg('games', '40')), SEED0 = Number(arg('seed', '1')), scenario = arg('scenario', 'base') as ScenarioId;
const CK = process.argv.includes('--ck'), MIX = process.argv.includes('--mix');

export function reachableLegalSites(s: GameState, p: number, depth = 2): number {
  const b = s.board; const dist = new Map<number, number>(); const q: number[] = [];
  const seed = (v: number) => { if (!dist.has(v)) { dist.set(v, 0); q.push(v); } };
  s.buildings.forEach((x, v) => { if (x && x.owner === p) seed(v); });
  for (const e of b.edges) if (s.roads[e.id] === p || s.sf?.ships[e.id] === p) { seed(e.a); seed(e.b); }
  for (let i = 0; i < q.length; i++) {
    const v = q[i], d = dist.get(v)!; if (d >= depth) continue;
    const bv = s.buildings[v]; if (bv && bv.owner !== p) continue; // cannot pass through opponents
    for (const e of b.vertices[v].edges) {
      if (s.roads[e] !== null || (s.sf && s.sf.ships[e] !== null) || !edgeLand(b, e)) continue;
      const ed = b.edges[e]; const w = ed.a === v ? ed.b : ed.a;
      if (!dist.has(w)) { dist.set(w, d + 1); q.push(w); }
    }
  }
  let n = 0; for (const v of dist.keys()) if (legalSettlement(s as any, p, v, false)) n++;
  return n;
}

/** Edge-distance from my network to every currently legal settlement site (capped at `cap`; paths avoid opponent buildings). */
export function siteDistances(s: GameState, p: number, cap = 8): Map<number, number> {
  const b = s.board; const dist = new Map<number, number>(); const q: number[] = [];
  const seed = (v: number) => { if (!dist.has(v)) { dist.set(v, 0); q.push(v); } };
  s.buildings.forEach((x, v) => { if (x && x.owner === p) seed(v); });
  for (const e of b.edges) if (s.roads[e.id] === p || s.sf?.ships[e.id] === p) { seed(e.a); seed(e.b); }
  for (let i = 0; i < q.length; i++) {
    const v = q[i], d = dist.get(v)!; if (d >= cap) continue;
    const bv = s.buildings[v]; if (bv && bv.owner !== p) continue;
    for (const e of b.vertices[v].edges) {
      if (s.roads[e] !== null || (s.sf && s.sf.ships[e] !== null) || !edgeLand(b, e)) continue;
      const ed = b.edges[e]; const w = ed.a === v ? ed.b : ed.a;
      if (!dist.has(w)) { dist.set(w, d + 1); q.push(w); }
    }
  }
  const out = new Map<number, number>();
  for (const [v, d] of dist) if (legalSettlement(s as any, p, v, false)) out.set(v, d);
  return out;
}
const tally: Record<string, { roads: number; wasted: number; lr: number; nonAdv: number; avail: number; noSites: number }> = {};
const add = (k: string, w: boolean, lr: boolean, nonAdv = false, avail = false, noSites = false) => { const t = (tally[k] ??= { roads: 0, wasted: 0, lr: 0, nonAdv: 0, avail: 0, noSites: 0 }); t.roads++; if (avail) t.avail++; if (lr) t.lr++; else { if (w) t.wasted++; if (nonAdv) { t.nonAdv++; if (noSites) t.noSites++; } } };
let illegal = 0, games = 0;
for (let g = 0; g < GAMES; g++) {
  const seed = SEED0 + g;
  const levels: BotLevel[] = MIX ? (['smart', 'greedy', 'smart', 'greedy'] as BotLevel[]) : ['smart', 'smart', 'smart', 'smart'];
  let s = newGame(seed, levels.map((l, i) => `${l}${i}`), { scenario, ck: CK });
  const lv: Record<number, BotLevel> = {}; levels.forEach((l, i) => (lv[i] = l));
  const rnd = botRng(seed * 7919 + 13); let n = 0;
  while (s.phase !== 'over' && n < 20000 && s.turn <= 300) {
    const step = nextBotStep(s, lv, rnd); if (!step) { illegal++; break; }
    const before = s; const r = apply(s, step.action); if (!r.ok) { illegal++; break; }
    s = r.state; n++;
    const a = step.action;
    if (a.type === 'placeRoad') {
      const p = before.current; const who = (a as any).player ?? p; void who;
      const owner = s.roads[a.edge]!;
      const ctx = before.phase === 'setup' ? 'setup' : before.phase === 'roadBuilding' ? 'roadbuilding' : 'main';
      const sets = s.buildings.filter(x => x && x.owner === owner).length;
      let w = reachableLegalSites(s, owner) === 0 && sets < 5;
      const len = longestRoadLength(s, owner);
      const rec = s.longestRoad.length; const lr = len + 2 >= Math.max(5, rec + (s.longestRoad.holder === owner ? 0 : 1));
      // advancing: some currently-legal site got strictly closer (in free edges) thanks to this road
      const db = siteDistances(before, owner), da = siteDistances(s, owner);
      const avail = [...db.values()].some(d => d === 0);
      let adv = false; for (const [v, d] of da) { const o = db.get(v); if (o === undefined || d < o) adv = true; }
      const nonAdv = !adv && sets < 5 && !avail;
      const lrx = lr && (w || nonAdv);
      add(`${lv[owner]}/${ctx}`, w, lrx, nonAdv, avail, db.size === 0); add(`${lv[owner]}/ALL`, w, lrx, nonAdv, avail, db.size === 0);
    }
  }
  games++;
}
console.log(`scenario=${scenario} ck=${CK} games=${games} illegal/stall=${illegal}`);
for (const k of Object.keys(tally).sort()) { const t = tally[k]; console.log(`${k.padEnd(22)} roads=${String(t.roads).padStart(5)} wasted=${String(t.wasted).padStart(4)} (${(100 * t.wasted / t.roads).toFixed(1)}%)  nonAdvancing=${t.nonAdv} (${(100 * t.nonAdv / t.roads).toFixed(1)}%) (of which no legal site anywhere within 8: ${t.noSites}) siteAlreadyBuildable=${t.avail} lrExempt=${t.lr}`); }

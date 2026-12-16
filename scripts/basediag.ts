// Base-game composition: npx tsx scripts/basediag.ts N lineup
import { playGame } from '../src/bots/sim';
import type { BotLevel } from '../src/bots';
const N = Number(process.argv[2] ?? 200);
const lineup = (process.argv[3] ?? 'smart,greedy,greedy,greedy').split(',') as BotLevel[];
const acc: Record<string, number[]> = {};
const add = (k: string, i: number, v: number) => { (acc[k] ??= lineup.map(() => 0))[i] += v; };
for (let g = 0; g < N; g++) {
  const r = playGame(1000 + g, lineup);
  const s = r.state;
  s.players.forEach((p, i) => {
    const own = s.buildings.filter(b => b?.owner === i);
    add('vp', i, r.vp[i]); add('win', i, r.winner === i ? 1 : 0);
    add('sett', i, own.filter(b => b!.kind === 'settlement').length); add('city', i, own.filter(b => b!.kind === 'city').length);
    add('LR', i, s.longestRoad.holder === i ? 1 : 0); add('LA', i, s.largestArmy.holder === i ? 1 : 0);
    add('knights', i, p.knightsPlayed); add('roads', i, s.roads.filter(x => x === i).length);
    add('devLeft', i, Object.values(p.dev).reduce((a: number, b) => a + (b as number), 0));
  });
  add('turn', 0, r.turns);
}
for (const [k, v] of Object.entries(acc)) console.log(k.padEnd(8), v.map(x => (x / N).toFixed(2)).join('  '));

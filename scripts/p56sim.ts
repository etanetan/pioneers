// npx tsx scripts/p56sim.ts [games] — 5p/6p base + C&K bots-only sweep
import { playGame } from '../src/bots/sim';
import type { BotLevel } from '../src/bots';
const N = Number(process.argv[2] ?? 6);
const lv = (n: number, i: number): BotLevel[] => Array.from({ length: n }, (_, k) => (['smart', 'greedy', 'random'] as BotLevel[])[(k + i) % 3]);
for (const ck of [false, true]) for (const n of [5, 6]) {
  let fin = 0, ill = 0, fb = 0, turns = 0; const t0 = Date.now();
  for (let g = 0; g < N; g++) {
    const r = playGame(1000 + g, lv(n, g), { ck, maxTurns: 600 });
    if (!r.capped) fin++; ill += r.illegal; fb += r.fallbacks; turns += r.turns;
  }
  console.log(`${ck ? 'C&K' : 'base'} ${n}p: finished ${fin}/${N}, illegal ${ill}, fallbacks ${fb}, avg turns ${(turns / N).toFixed(0)}, ${Date.now() - t0}ms`);
}

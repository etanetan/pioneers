import { playGame } from '../src/bots/sim';
import { BotLevel } from '../src/bots';
import { SCENARIOS56_IDS } from '../src/engine';
const LEVELS: BotLevel[] = ['smart', 'greedy', 'random', 'smart', 'greedy', 'smart'];
const games = Number(process.argv[2] ?? 6);
for (const id of SCENARIOS56_IDS) for (const n of [5, 6]) {
  let fin = 0, illegal = 0, fb = 0, turns = 0, acts = 0; const t0 = Date.now();
  for (let g = 0; g < games; g++) {
    const levels = Array.from({ length: n }, (_, i) => LEVELS[(i + g) % LEVELS.length]);
    const r = playGame(700 + g, levels, { scenario: id, maxTurns: 400 });
    if (!r.capped) fin++; illegal += r.illegal; fb += r.fallbacks; turns += r.turns; acts += r.actions;
  }
  console.log(id, n, `finished ${fin}/${games} illegal ${illegal} fallbacks ${fb} avgTurns ${(turns / games).toFixed(0)} actions ${acts} ${Date.now() - t0}ms`);
}

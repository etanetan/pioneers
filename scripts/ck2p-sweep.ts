import { playGame } from '../src/bots/sim';
import type { BotLevel } from '../src/bots';
const n = Number(process.argv[2] ?? 20);
for (const lv of [['smart','smart'],['greedy','greedy'],['random','random'],['smart','greedy']] as BotLevel[][]) {
  let ill=0, fb=0, cap=0, w=[0,0], turns=0, atk=0, lost=0;
  for (let g=0; g<n; g++) { const r = playGame(500+g, lv, { ck: true, maxTurns: 400 }); ill+=r.illegal; fb+=r.fallbacks; if (r.capped) cap++; else if (r.winner!==null) w[r.winner]++; turns+=r.turns;
    atk += r.state.log.filter(l=>/Barbarians attack/.test(l)).length; lost += r.state.log.filter(l=>/loses a city to the barbarians/.test(l)).length; }
  console.log(lv.join('/'), `illegal ${ill} fallbacks ${fb} capped ${cap}/${n} wins ${w} avgTurns ${(turns/n).toFixed(0)} attacks ${atk} citiesLost ${lost}`);
}

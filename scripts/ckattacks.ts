import { playGame } from '../src/bots/sim';
import { CKP } from '../src/bots/cksmart';
Object.assign(CKP, JSON.parse(process.argv[2] || '{}'));
let first: number[] = [], lost = 0, atk = 0, firstDef: number[] = [], firstTurn: number[] = [], games = 40;
for (let g = 0; g < games; g++) {
  const r = playGame(2000 + g, ['smart', 'smart', 'smart', 'smart'], { ck: true });
  const L = r.state.log; let seen = false;
  L.forEach((l, i) => { const m = /Barbarians attack! Strength (\d+) vs defenders (\d+)/.exec(l); if (m) { atk++; if (!seen) { seen = true; first.push(+m[1]); firstDef.push(+m[2]); firstTurn.push(i); } } if (/loses a city to the barbarians/.test(l)) lost++; });
}
const avg = (a: number[]) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
console.log(`attacks ${atk} (${(atk / games).toFixed(1)}/game), cities lost ${lost}, first attack: strength avg ${avg(first)} vs defenders avg ${avg(firstDef)}; defended-first ${firstDef.filter((d, i) => d >= first[i]).length}/${games}`);

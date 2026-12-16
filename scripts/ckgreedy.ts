import { playGame } from '../src/bots/sim';
import { CKP } from '../src/bots/cksmart';
import { CKG } from '../src/bots/ck';
Object.assign(CKP, JSON.parse(process.argv[4] || '{}'));
Object.assign(CKG, JSON.parse(process.argv[5] || '{}'));
// First-attack defence + cities lost + trade offers, for a given lineup (default 4 greedy)
const lineup: any[] = (process.argv[2] || 'greedy,greedy,greedy,greedy').split(',');
const games = +(process.argv[3] || 40);
let atk = 0, lost = 0, first: number[] = [], firstDef: number[] = [], offers = 0, bad = 0;
for (let g = 0; g < games; g++) {
  const r = playGame(2000 + g, lineup, { ck: true }); bad += r.illegal;
  let seen = false;
  for (const l of r.state.log) {
    const m = /Barbarians attack! Strength (\d+) vs defenders (\d+)/.exec(l);
    if (m) { atk++; if (!seen) { seen = true; first.push(+m[1]); firstDef.push(+m[2]); } }
    if (/loses a city to the barbarians/.test(l)) lost++;
    if (/offers a trade\./.test(l)) offers++;
  }
}
console.log(`${lineup.join(',')}: attacks ${atk}, cities lost ${lost}, defended-first ${firstDef.filter((d, i) => d >= first[i]).length}/${games}, offers ${offers}, illegal ${bad}`);

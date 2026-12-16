// Find capped C&K games and describe the end state.  npx tsx scripts/ckcapped.ts N lineup
import { playGame } from '../src/bots/sim';
import type { BotLevel } from '../src/bots';

const N = Number(process.argv[2] ?? 300);
const lineup = (process.argv[3] ?? 'smart,random,random,random').split(',') as BotLevel[];
let c = 0;
for (let g = 0; g < N; g++) {
  const shift = g % lineup.length; const lu = lineup.map((_, i) => lineup[(i + shift) % lineup.length]);
  const r = playGame(1000 + g, lu, { ck: true });
  if (r.capped || r.illegal || r.fallbacks) {
    c++;
    const s = r.state, ck = s.ck!;
    console.log(`seed ${1000 + g} lineup ${lu} capped=${r.capped} illegal=${r.illegal} fb=${r.fallbacks} turn=${r.turns} actions=${r.actions} vp=${r.vp} phase=${s.phase} cur=${s.current} attacks=${ck.attacks} cities=${s.buildings.filter(b => b?.kind === 'city').length}`);
    console.log('  hands', s.players.map(p => Object.values(p.hand).reduce((a, b) => a + b, 0) + Object.values(p.comm).reduce((a, b) => a + b, 0)), 'progress', ck.hands.map(h => h.length), 'last log:', s.log.slice(-3).join(' | '));
  }
}
console.log('bad games', c);

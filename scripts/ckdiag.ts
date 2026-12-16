// C&K diagnostics: what do bots actually do? npm run -s tsx scripts/ckdiag.ts [games] [lineup csv]
import { playGame } from '../src/bots/sim';
import type { BotLevel } from '../src/bots';

const N = Number(process.argv[2] ?? 40);
const lineup = (process.argv[3] ?? 'smart,smart,smart,smart').split(',') as BotLevel[];
const agg: Record<string, number[]> = {};
const add = (k: string, p: number, v: number) => { (agg[k] ??= lineup.map(() => 0))[p] += v; };
let attacks = 0, games = 0;
for (let g = 0; g < N; g++) {
  const r = playGame(1000 + g, lineup, { ck: true });
  const s = r.state, ck = s.ck!; games++; attacks += ck.attacks;
  s.players.forEach((p, i) => {
    add('vp', i, r.vp[i]);
    add('cities', i, s.buildings.filter(b => b?.owner === i && b.kind === 'city').length);
    add('knights', i, ck.knights.filter(k => k.owner === i).length);
    add('knightLv', i, ck.knights.filter(k => k.owner === i).reduce((n, k) => n + k.level, 0));
    add('trade', i, ck.improvements[i].trade); add('politics', i, ck.improvements[i].politics); add('science', i, ck.improvements[i].science);
    add('metro', i, s.buildings.filter(b => b?.owner === i && b.metropolis).length);
    add('defTok', i, ck.defenderTokens[i]); add('walls', i, ck.walls[i]);
    add('vpCards', i, ck.vpCards[i].length); add('handCards', i, ck.hands[i].length);
    add('win', i, r.winner === i ? 1 : 0);
  });
  const logs = s.log.filter(l => l.includes('loses a city')).length; add('pillaged', 0, logs);
  for (const l of s.log) { const m = /Strength (\d+) vs defenders (\d+)/.exec(l); if (m) { add('attB', 0, +m[1]); add('attD', 0, +m[2]); add('attN', 0, 1); if (+m[1] > +m[2]) add('attLost', 0, 1); } }
}
console.log(`games ${games} attacks/game ${(attacks / games).toFixed(2)} lineup ${lineup.join(',')}`);
for (const [k, v] of Object.entries(agg)) console.log(k.padEnd(10), v.map(x => (x / games).toFixed(2)).join('  '));

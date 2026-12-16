// VP composition of winners vs losers (C&K): npx tsx scripts/ckwin.ts N lineup
import { playGame } from '../src/bots/sim';
import type { BotLevel } from '../src/bots';

const N = Number(process.argv[2] ?? 100);
const lineup = (process.argv[3] ?? 'smart,greedy,greedy,greedy').split(',') as BotLevel[];
const rows: Record<string, number[][]> = { win: [], lose: [] };
for (let g = 0; g < N; g++) {
  const r = playGame(1000 + g, lineup, { ck: true });
  const s = r.state, ck = s.ck!;
  s.players.forEach((_, i) => {
    const own = s.buildings.filter(b => b?.owner === i);
    const row = [r.vp[i], own.filter(b => b!.kind === 'settlement').length, own.filter(b => b!.kind === 'city').length, own.filter(b => b!.metropolis).length,
      ck.defenderTokens[i], ck.vpCards[i].length, s.longestRoad.holder === i ? 1 : 0, ck.merchant?.owner === i ? 1 : 0, ck.knights.filter(k => k.owner === i).length,
      ck.improvements[i].trade + ck.improvements[i].politics + ck.improvements[i].science, ck.walls[i], s.turn];
    rows[r.winner === i ? 'win' : 'lose'].push(row);
  });
}
const names = ['vp', 'sett', 'city', 'metro', 'defTok', 'vpCard', 'LR', 'merch', 'knights', 'impSum', 'walls', 'turn'];
for (const k of ['win', 'lose']) {
  const m = names.map((_, j) => (rows[k].reduce((a, r) => a + r[j], 0) / Math.max(1, rows[k].length)).toFixed(2));
  console.log(k.padEnd(5), rows[k].length, names.map((n, j) => `${n}=${m[j]}`).join(' '));
}

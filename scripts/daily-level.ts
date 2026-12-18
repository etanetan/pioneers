import { buildDaily } from '../src/bots/daily';
import { apply } from '../src/engine';
import { nextBotStep, botRng } from '../src/bots';
const opp = (process.argv[2] ?? 'greedy') as any, N = +(process.argv[3] ?? 10), DAYS = +(process.argv[4] ?? 20);
let wins = 0, runs = 0; const allT: number[] = []; const per: string[] = [];
for (let i = 0; i < DAYS; i++) {
  const d = new Date(Date.UTC(2026, 11, 18 + i)).toISOString().slice(0, 10); const { state, mode } = buildDaily(d); let w = 0; const ts: number[] = [];
  for (let k = 0; k < N; k++) {
    let s = state; const lv: any = {}; s.players.forEach((_, j) => (lv[j] = j === 0 ? (process.argv[5] ?? 'smart') : opp)); const rnd = botRng(99000 + k * 7); let my = 0;
    for (let n = 0; s.phase !== 'over' && n < 30000; n++) { const st = nextBotStep(s, lv, rnd)!; if (st.action.type === 'roll' && s.current === 0) my++; s = (apply(s, st.action) as any).state; }
    runs++; if (s.winner === 0) { w++; wins++; ts.push(my); allT.push(my); }
  }
  per.push(`${d.slice(5)} ${mode.id} ${w}/${N} med ${ts.sort((a, b) => a - b)[ts.length >> 1] ?? '-'}`);
}
allT.sort((a, b) => a - b);
console.log(per.join('\n')); console.log(`opponents=${opp}: seat0 smart wins ${(wins / runs * 100).toFixed(0)}% | turns when won median ${allT[allT.length >> 1]} p90 ${allT[Math.floor(allT.length * .9)]}`);

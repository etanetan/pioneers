import { buildDaily } from '../src/bots/daily';
import { apply, totalVP } from '../src/engine';
import { nextBotStep, botRng } from '../src/bots';
const N = +(process.argv[2] ?? 10), DAYS = +(process.argv[3] ?? 40);
let agg = { dates: 0, won: 0, runs: 0 }; const rows: any[] = [];
for (let i = 0; i < DAYS; i++) {
  const d = new Date(Date.UTC(2026, 11, 17 + i)).toISOString().slice(0, 10);
  const { state, mode } = buildDaily(d);
  let wins = 0, turnsSum = 0;
  for (let k = 0; k < N; k++) {
    let s = state; const lv: any = {}; s.players.forEach((_, j) => (lv[j] = 'smart')); const rnd = botRng(777000 + k * 31);
    let my = 0, n = 0;
    while (s.phase !== 'over' && n++ < 30000) { const st = nextBotStep(s, lv, rnd)!; if (st.action.type === 'roll' && s.current === 0) my++; s = (apply(s, st.action) as any).state; }
    if (s.winner === 0) { wins++; turnsSum += my; }
  }
  const vps = state.players.map(p => totalVP(state, p.id));
  rows.push({ d, m: mode.id, vp: vps.join('/'), tgt: state.vpTarget, wr: wins / N, avgT: wins ? +(turnsSum / wins).toFixed(1) : null });
  agg.dates++; agg.won += wins; agg.runs += N;
}
for (const r of rows) console.log(JSON.stringify(r));
const wrs = rows.map(r => r.wr);
console.log('overall seat0 smart-bot win rate', (agg.won / agg.runs).toFixed(2), '| dates with wr<=0.2:', wrs.filter(x => x <= 0.2).length, '/', rows.length, '| seat0 behind leader by >=3VP:', rows.filter(r => Math.max(...r.vp.split('/').map(Number)) - +r.vp.split('/')[0] >= 3).length);

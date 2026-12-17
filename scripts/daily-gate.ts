import { buildDaily } from '../src/bots/daily';
import { totalVP } from '../src/engine';
const D = +(process.argv[2] ?? 30); let slow = 0, tot = 0; const wrs: number[] = [];
for (let i = 0; i < D; i++) {
  const d = new Date(Date.UTC(2026, 11, 17 + i)).toISOString().slice(0, 10); const t0 = Date.now();
  const r = buildDaily(d); const ms = Date.now() - t0; tot += ms; slow = Math.max(slow, ms); wrs.push(r.winRate);
  console.log(d, r.mode.id, 'round', Math.round(r.state.turn / r.mode.players), 'vp', r.state.players.map(p => totalVP(r.state, p.id)).join('/'), '/', r.state.vpTarget, 'gate wr', r.winRate, ms + 'ms');
}
console.log('avg ms', Math.round(tot / D), 'max ms', slow, 'below gate', wrs.filter(w => w < 0.5).length, '/', D);

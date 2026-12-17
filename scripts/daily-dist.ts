import { buildDaily } from '../src/bots/daily';
import { totalVP } from '../src/engine';
const rows: any[] = [];
for (let i = 0; i < 150; i++) {
  const d = new Date(Date.UTC(2026, 11, 17 + i)).toISOString().slice(0, 10);
  try { const { state, mode, progress } = buildDaily(d); rows.push({ d, m: mode.id, progress: +progress.toFixed(2), turn: state.turn, myRound: Math.round(state.turn / mode.players), vp: state.players.map(p => totalVP(state, p.id)).join('/'), target: state.vpTarget }); }
  catch (e: any) { rows.push({ d, err: e.message }); }
}
const ok = rows.filter(r => !r.err);
console.log('errors', rows.length - ok.length, rows.filter(r => r.err).slice(0, 3));
const rs = ok.map(r => r.myRound).sort((a, b) => a - b); console.log('start round min/med/max', rs[0], rs[rs.length >> 1], rs[rs.length - 1]);
const gap = ok.map(r => Math.max(...r.vp.split('/').map(Number)) / r.target); console.log('leader share of target min/avg/max', Math.min(...gap).toFixed(2), (gap.reduce((a, b) => a + b, 0) / gap.length).toFixed(2), Math.max(...gap).toFixed(2));
for (const r of ok.slice(0, 8)) console.log(JSON.stringify(r));

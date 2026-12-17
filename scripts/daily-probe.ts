import { buildDaily, DAILY_MODES, dailyMode } from '../src/bots/daily';
import { playGame } from '../src/bots/sim';
import { totalVP, apply } from '../src/engine';
import { nextBotStep, botRng } from '../src/bots';
const dates = process.argv.slice(2);
for (const d of dates) {
  const t0 = Date.now();
  const { state, mode } = buildDaily(d);
  // all-bot playout from the daily start: how many seat-0 turns to win, who wins
  let s = state; const lv: any = {}; s.players.forEach((_, i) => (lv[i] = 'smart')); const rnd = botRng(5);
  let myTurns = 0, n = 0;
  while (s.phase !== 'over' && n++ < 30000) { const st = nextBotStep(s, lv, rnd)!; if (st.action.type === 'roll' && s.current === 0) myTurns++; s = (apply(s, st.action) as any).state; }
  console.log(d, mode.id, 'start turn', state.turn, 'vp', state.players.map(p => totalVP(state, p.id)).join('/'), '| botplay winner', s.winner, 'seat0 turns', myTurns, 'end vp', s.players.map(p => totalVP(s, p.id)).join('/'), Date.now() - t0, 'ms');
}

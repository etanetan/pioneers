import { buildDaily } from '../src/bots/daily';
import { apply, totalVP } from '../src/engine';
import { nextBotStep, botRng } from '../src/bots';
const d = process.argv[2], N = +(process.argv[3] ?? 40);
const { state, mode, variant, salt, winRate } = buildDaily(d);
console.log(d, mode.label, 'variant', variant, 'salt', salt, 'gate', winRate, 'turn', state.turn, 'vp', state.players.map(p => totalVP(state, p.id)).join('/'), 'target', state.vpTarget);
for (const p of state.players) console.log(p.name, 'hand', JSON.stringify(p.hand));
let wins = 0, turns: number[] = [], bw = [0, 0, 0, 0];
for (let k = 0; k < N; k++) {
  let s = state; const lv: any = {}; s.players.forEach((_, j) => (lv[j] = 'smart')); const rnd = botRng(424242 + k * 13); let my = 0;
  for (let n = 0; s.phase !== 'over' && n < 30000; n++) { const st = nextBotStep(s, lv, rnd)!; if (st.action.type === 'roll' && s.current === 0) my++; s = (apply(s, st.action) as any).state; }
  bw[s.winner!]++; if (s.winner === 0) { wins++; turns.push(my); }
}
console.log('smart bot seat0 wins', wins, '/', N, 'winners by seat', bw.join('/'), 'turns when won', turns.sort((a, b) => a - b).join(','));

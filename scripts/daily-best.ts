import { bestLine } from '../src/bots/dailybest';
import { replayTo } from '../src/engine';
const d = process.argv[2]; const t = Date.now(); const b = bestLine(d);
console.log(d, 'ms', Date.now() - t, 'won', b.won, 'myTurns', b.myTurns, 'lines won', b.linesWon + '/' + b.linesTried, 'vp', b.vp.join('/'), 'actions', b.replay.actions.length, 'startAt', b.startAt);
const end = replayTo(b.replay); console.log('replay reproduces winner', end.winner === b.winner);
for (const s of b.steps) console.log(`T${s.turn} [${s.from}-${s.to}] roll ${s.roll}:`, s.lines.join(' | '));

import { playGame } from '../src/bots/sim';
import type { BotLevel } from '../src/bots';
const seed = Number(process.argv[2]); const lineup = process.argv[3].split(',') as BotLevel[];
const r = playGame(seed, lineup, { ck: true });
const s = r.state, ck = s.ck!;
console.log('turn', r.turns, 'vp', r.vp);
s.players.forEach((p, i) => {
  const own = s.buildings.map((b, v) => (b?.owner === i ? `${b.kind[0]}${b.metropolis ? 'M' : ''}${b.wall ? 'w' : ''}@${v}` : '')).filter(Boolean);
  console.log(i, lineup[i], 'bld', own.join(' '), 'roads', s.roads.filter(x => x === i).length, 'hand', JSON.stringify(p.hand), 'comm', JSON.stringify(p.comm), 'imp', JSON.stringify(ck.improvements[i]), 'knights', ck.knights.filter(k => k.owner === i).map(k => `${k.level}${k.active ? 'a' : ''}`).join(','), 'tok', ck.defenderTokens[i], 'cards', ck.hands[i].join(','));
});
console.log('barb', ck.barbarian, 'robber', s.robber, 'bank', JSON.stringify(s.bank));
console.log(s.log.filter(l => /Barbarians|loses|Defender|metropolis|share/.test(l)).slice(-12).join('\n'));
{
  const me = lineup.indexOf('smart');
  const pips = (n: number | null) => (n ? 6 - Math.abs(7 - n) : 0);
  s.buildings.forEach((b, v) => { if (b?.owner === me) console.log('smart bld', v, b.kind, s.board.vertices[v].hexes.map(h => `${s.board.hexes[h].terrain}${s.board.hexes[h].number ?? ''}${h === s.robber ? '*' : ''}`).join(' ')); });
  console.log('smart pips', s.buildings.reduce((a, b, v) => a + (b?.owner === me ? s.board.vertices[v].hexes.reduce((x, h) => x + pips(s.board.hexes[h].number), 0) : 0), 0));
  console.log('smart log tail', s.log.filter(l => l.includes('smart')).slice(-25).join('\n'));
}

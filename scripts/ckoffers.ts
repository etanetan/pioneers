import { apply, newGame } from '../src/engine';
import { botRng, nextBotStep } from '../src/bots';
// C&K trade proposals by smart bots: total, commodity-involving, accepted; stalls/illegal
const COMM = ['paper', 'cloth', 'coin'];
let props = 0, comm = 0, commAcc = 0, bad = 0;
for (let g = 0; g < 40; g++) {
  const seed = 2000 + g, lv: any = { 0: 'smart', 1: 'smart', 2: 'smart', 3: 'smart' };
  let s = newGame(seed, ['a', 'b', 'c', 'd'], { ck: true }); const rnd = botRng(seed * 7919 + 13);
  let open: { c: boolean } | null = null;
  for (let i = 0; i < 20000 && s.phase !== 'over'; i++) {
    const st = nextBotStep(s, lv, rnd); if (!st) { bad++; break; }
    const a: any = st.action; const r = apply(s, a); if (!r.ok) { bad++; break; }
    if (a.type === 'proposeTrade') { props++; const c = [...Object.keys(a.give), ...Object.keys(a.get)].some(k => COMM.includes(k)); if (c) comm++; open = { c }; }
    if (a.type === 'confirmTrade' && open?.c) commAcc++;
    if (a.type === 'confirmTrade' || a.type === 'cancelTrade') open = null;
    s = r.state;
  }
}
console.log({ props, commodityProposals: comm, commodityConfirmed: commAcc, stallOrIllegal: bad });

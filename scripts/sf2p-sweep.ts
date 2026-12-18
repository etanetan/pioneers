import { playGame } from '../src/bots/sim';
import type { BotLevel } from '../src/bots';
import { SF_SCENARIOS, CK_LOBBY_SCENARIOS } from '../src/engine';
// usage: tsx scripts/sf2p-sweep.ts [games] [scenario...]   -- 2-player Seafarers (and +C&K where allowed) bot sweep
const n = Number(process.argv[2] ?? 6);
const only = process.argv.slice(3);
const scs = (SF_SCENARIOS as string[]).filter(s => !only.length || only.includes(s));
for (const sc of scs) for (const ck of [false, true]) {
  if (ck && !(CK_LOBBY_SCENARIOS as string[]).includes(sc)) continue;
  for (const lv of [['smart','smart'],['greedy','greedy'],['random','random'],['smart','greedy']] as BotLevel[][]) {
    let ill=0, fb=0, cap=0, thr=0, w=[0,0], turns=0, fin=0, vp=0;
    for (let g=0; g<n; g++) {
      try { const r = playGame(700+g, lv, { scenario: sc as any, ck, maxTurns: 500 } as any); ill+=r.illegal; fb+=r.fallbacks; if (r.capped) cap++; else if (r.winner!==null) { w[r.winner]++; fin++; } turns+=r.turns; }
      catch (e) { thr++; if (thr === 1) console.log('  THROW', sc, ck, lv.join('/'), g, String((e as Error).message).slice(0, 160)); }
    }
    console.log(sc.padEnd(11), ck ? 'ck' : '  ', lv.join('/').padEnd(14), `illegal ${ill} fb ${fb} capped ${cap}/${n} threw ${thr} wins ${w} avgTurns ${(turns/n).toFixed(0)}`);
  }
}

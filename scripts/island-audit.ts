import { nextBotStep, botRng } from '../src/bots';
import type { BotLevel } from '../src/bots';
import { newGame, apply, SF_SCENARIOS } from '../src/engine';
import { vertexRegion } from '../src/engine/geo';
// usage: tsx scripts/island-audit.ts [games]  -- every island bonus must go to a player with no other building on that island
const n = Number(process.argv[2] ?? 6);
for (const sc of (SF_SCENARIOS as string[]).filter(x => ['newShores', 'fourIslands', 'desert'].includes(x))) for (const np of [3, 4]) {
  let bad = 0, awards = 0, ex = '';
  for (let g = 0; g < n; g++) {
    let s: any = newGame(900 + g, ['smart', 'smart', 'greedy', 'greedy'].slice(0, np).map((l, i) => l + i), { scenario: sc as any, ck: process.argv[3] === 'ck' });
    const lv: any = {}; for (let i = 0; i < np; i++) lv[i] = i < 2 ? 'smart' : 'greedy';
    const rnd = botRng(g * 31 + 5); let k = 0;
    while (s.phase !== 'over' && k++ < 12000 && s.turn <= 200) {
      const st = nextBotStep(s, lv, rnd); if (!st) break;
      const before = s.sf.bonus.slice(), prevB = { ...s.buildings };
      const r = apply(s, st.action); if (!r.ok) break; const t = r.state as any;
      for (let p = 0; p < np; p++) {
        const gain = t.sf.bonus[p] - before[p];
        if (gain >= s.sf.islandBonus && s.sf.islandBonus > 0 && st.action.type === 'placeSettlement' && s.phase !== 'setup') {
          awards++;
          const reg = vertexRegion(t.board, (st.action as any).vertex);
          const others = Object.entries(prevB).filter(([v, b]: any) => b && b.owner === p && vertexRegion(t.board, Number(v)) === reg);
          if (others.length) { bad++; ex ||= `seed ${900 + g} p${p} region ${reg} v${(st.action as any).vertex} turn ${s.turn} already had ${others.map(o => o[0]).join(',')}`; }
        }
      }
      s = t;
    }
  }
  console.log(sc.padEnd(11), np, `awards ${awards} BAD ${bad}`, ex);
}

import { apply, newGame } from '../src/engine';
import { botRng, nextBotStep } from '../src/bots';
import { ckBarbarianStrength } from '../src/engine/ck';
let rows: string[] = [];
for (let g = 0; g < 12; g++) {
  const seed = 2000 + g, lv: any = { 0: 'smart', 1: 'smart', 2: 'smart', 3: 'smart' };
  let s = newGame(seed, ['a', 'b', 'c', 'd'], { ck: true }); const rnd = botRng(seed * 7919 + 13);
  let lastB = 0, done = false;
  for (let i = 0; i < 20000 && !done && s.phase !== 'over'; i++) {
    const st = nextBotStep(s, lv, rnd); if (!st) break; const r = apply(s, st.action); if (!r.ok) break; s = r.state;
    if (s.ck!.barbarian === 6 && lastB !== 6) {
      const k = s.ck!.knights; const per = s.players.map(p => { const mine = k.filter(x => x.owner === p.id); const c=s.buildings.filter(b=>b&&b.owner===p.id&&b.kind==='city').length; return `c${c} ${mine.filter(x => x.active).reduce((n, x) => n + x.level, 0)}/${mine.reduce((n, x) => n + x.level, 0)}(g${p.hand.grain} o${p.hand.ore} w${p.hand.wool})`; });
      rows.push(`seed ${seed} turn ${s.turn} barb ${ckBarbarianStrength(s)} active/owned: ${per.join('  ')}`);
    }
    if (s.ck!.barbarian === 0 && lastB > 0) done = true;
    lastB = s.ck!.barbarian;
  }
}
console.log(rows.join('\n'));

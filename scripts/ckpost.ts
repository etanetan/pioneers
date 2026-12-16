// Attack post-mortem: for each barbarian attack that beats the defenders, print per-player active/potential strength and grain.
import { apply, newGame, GameState } from '../src/engine';
import { botRng, nextBotStep, BotLevel } from '../src/bots';

const N = Number(process.argv[2] ?? 20);
const lineup = (process.argv[3] ?? 'smart,smart,smart,smart').split(',') as BotLevel[];
let lost = 0, total = 0; const reasons: Record<string, number> = {};
for (let g = 0; g < N; g++) {
  const seed = 1000 + g;
  let s: GameState = newGame(seed, lineup.map((l, i) => `${l}${i}`), { ck: true });
  const lv: Record<number, BotLevel> = {}; lineup.forEach((l, i) => (lv[i] = l));
  const rnd = botRng(seed * 7919 + 13);
  let n = 0;
  while (s.phase !== 'over' && n++ < 20000 && s.turn <= 300) {
    const st = nextBotStep(s, lv, rnd); if (!st) break;
    const before = s;
    const r = apply(s, st.action); if (!r.ok) break;
    s = r.state;
    if (s.ck!.attacks > before.ck!.attacks) {
      total++;
      const ck = before.ck!; const cities = before.buildings.filter(b => b?.kind === 'city').length;
      const act = lineup.map((_, i) => ck.knights.filter(k => k.owner === i && k.active).reduce((a, k) => a + k.level, 0));
      const pot = lineup.map((_, i) => ck.knights.filter(k => k.owner === i).reduce((a, k) => a + k.level, 0));
      const sum = act.reduce((a, b) => a + b, 0);
      if (cities > sum) {
        lost++;
        const gr = before.players.map(p => p.hand.grain);
        const potSum = pot.reduce((a, b) => a + b, 0);
        const key = potSum < cities ? 'insufficient-potential' : 'potential-ok-not-activated';
        reasons[key] = (reasons[key] ?? 0) + 1;
        if (lost <= 12) console.log(`seed ${seed} turn ${before.turn} B=${cities} active=${act} potential=${pot} grain=${gr} cur=${before.current} [${key}]`);
      }
    }
  }
}
console.log({ total, lost, reasons });

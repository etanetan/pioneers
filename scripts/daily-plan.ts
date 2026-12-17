// Precompute winnable daily starts: npx tsx scripts/daily-plan.ts [days=120] [startDate=today]. Re-run monthly; merges into src/bots/daily-plan.json.
import fs from 'node:fs';
import { searchDaily, DAILY_CFG, todayKey } from '../src/bots/daily';
const days = +(process.argv[2] ?? 120), start = process.argv[3] ?? todayKey();
const file = 'src/bots/daily-plan.json'; const plan = JSON.parse(fs.readFileSync(file, 'utf8')); let bad = 0;
for (let i = 0; i < days; i++) {
  const d = new Date(Date.parse(start + 'T00:00:00Z') + i * 86400000).toISOString().slice(0, 10);
  if (plan[d] && plan[d].wr >= 0.5) continue;
  if (plan[d]) DAILY_CFG.variants = 90; // retry a failed date harder
  let r = searchDaily(d); DAILY_CFG.variants = 24;
  for (let salt = 1; r.winRate < 0.5 && salt <= 4; salt++) { const r2 = searchDaily(d, salt); if (r2.winRate > r.winRate) r = r2; } // reroll the board for hopeless dates
  plan[d] = { variant: r.variant, turn: r.turn, wr: r.winRate, ...(r.salt ? { salt: r.salt } : {}) };
  if (r.winRate < 0.5) bad++;
  console.log(d, r.mode.id, 'variant', r.variant, 'turn', r.turn, 'wr', r.winRate);
  fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(plan).sort()), null, 0).replace(/\},"/g, '},\n"'));
}
console.log('done; below gate:', bad);

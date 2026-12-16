// Seeded self-play benchmark.  npm run bench [-- --games 500]
import { playGame } from '../src/bots/sim';
import type { BotLevel } from '../src/bots';

const arg = (k: string, d: string) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const GAMES = Number(arg('games', '500'));
const SEED0 = Number(arg('seed', '1000'));
const only = arg('only', '');
const CK = process.argv.includes('--ck');

interface Matchup { name: string; focus: BotLevel; lineup: BotLevel[]; focusSeats: number; note: string }
const CKM: Matchup[] = [
  { name: 'ck smart vs 3 greedy', focus: 'smart', lineup: ['smart', 'greedy', 'greedy', 'greedy'], focusSeats: 1, note: 'C&K smart win % (fair 25%)' },
  { name: 'ck smart vs 3 random', focus: 'smart', lineup: ['smart', 'random', 'random', 'random'], focusSeats: 1, note: 'C&K smart win % (target ~100%)' },
  { name: 'ck 2 smart vs 2 greedy', focus: 'smart', lineup: ['smart', 'greedy', 'smart', 'greedy'], focusSeats: 2, note: 'C&K smart-team share (fair 50%)' },
  { name: 'ck 4 smart', focus: 'smart', lineup: ['smart', 'smart', 'smart', 'smart'], focusSeats: 4, note: 'stall/illegal check (win % meaningless)' },
];
const BASE: Matchup[] = [
  { name: 'smart vs 3 random', focus: 'smart', lineup: ['smart', 'random', 'random', 'random'], focusSeats: 1, note: 'smart win % (fair share 25%, target ~100%)' },
  { name: 'greedy vs 3 random', focus: 'greedy', lineup: ['greedy', 'random', 'random', 'random'], focusSeats: 1, note: 'greedy win % (sanity)' },
  { name: '2 smart vs 2 greedy', focus: 'smart', lineup: ['smart', 'greedy', 'smart', 'greedy'], focusSeats: 2, note: 'smart-team win share (fair 50%, target >60%)' },
  { name: 'smart vs 3 greedy', focus: 'smart', lineup: ['smart', 'greedy', 'greedy', 'greedy'], focusSeats: 1, note: 'smart win % (fair share 25%)' },
];

const MATCHUPS = CK ? CKM : BASE;
const t0 = Date.now();
const rows: string[] = [];
let totalIllegal = 0, totalFallbacks = 0, totalCapped = 0, totalGames = 0;
for (const m of MATCHUPS) {
  if (only && !m.name.includes(only)) continue;
  let focusWins = 0, draws = 0, capped = 0, turns = 0;
  for (let g = 0; g < GAMES; g++) {
    const shift = g % m.lineup.length; // rotate seats so seat/first-player advantage cancels
    const lineup = m.lineup.map((_, i) => m.lineup[(i + shift) % m.lineup.length]);
    const r = playGame(SEED0 + g, lineup, CK ? { ck: true } : {});
    totalGames++; totalIllegal += r.illegal; totalFallbacks += r.fallbacks; turns += r.turns;
    if (r.capped) { capped++; totalCapped++; }
    if (r.winner === null) draws++;
    else if (lineup[r.winner] === m.focus) focusWins++;
  }
  const pct = (100 * focusWins / GAMES).toFixed(1);
  rows.push(`| ${m.name} | ${pct}% | ${focusWins}/${GAMES} | ${draws} | ${capped} | ${(turns / GAMES).toFixed(0)} | ${m.note} |`);
  console.log(rows[rows.length - 1]);
}
console.log(`\nGames: ${totalGames}, seeds ${SEED0}..${SEED0 + GAMES - 1}, illegal/stall: ${totalIllegal}, fallbacks: ${totalFallbacks}, capped: ${totalCapped}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
console.log('\n| matchup | focus win % | wins | draws | capped | avg turns | note |\n|---|---|---|---|---|---|---|\n' + rows.join('\n'));

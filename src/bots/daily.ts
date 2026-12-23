import { GameState, ScenarioId, apply, newGame, totalVP } from '../engine';
import { BotLevel, botRng, nextBotStep } from './index';
import plan from './daily-plan.json';

/** Daily game: same mode, board, bots and dice for everyone on a given date (US Eastern). You take seat 0 mid-game and race for the fewest turns. */
export interface DailyMode { id: string; label: string; scenario: ScenarioId; ck: boolean; players: number; vp?: number }
export const DAILY_MODES: DailyMode[] = [
  { id: 'base3', label: 'Classic · 3 players', scenario: 'base', ck: false, players: 3 },
  { id: 'base4', label: 'Classic · 4 players', scenario: 'base', ck: false, players: 4 },
  { id: 'ck3', label: 'Cities & Knights · 3 players', scenario: 'base', ck: true, players: 3 },
  { id: 'sf3', label: 'Seafarers: New Shores · 3 players', scenario: 'newShores', ck: false, players: 3 },
  { id: 'ck4', label: 'Cities & Knights · 4 players', scenario: 'base', ck: true, players: 4 },
  { id: 'sf4', label: 'Seafarers: Four Islands · 4 players', scenario: 'fourIslands', ck: false, players: 4 },
  { id: 'cksf3', label: 'Cities & Knights + Seafarers · 3 players', scenario: 'newShores', ck: true, players: 3 },
];
/** How far in the game you land varies by date: the bots play until the leader holds this share of the VP target (50-80%), so some days
 *  are mid-game, some are a late-game sprint. Min rounds and a round cap keep odd days sane. */
export const DAILY_PROGRESS_MIN = 0.4, DAILY_PROGRESS_MAX = 0.6;
export const DAILY_MIN_ROUNDS = 6, DAILY_MAX_ROUNDS = 40;
/** Never start the human when someone is already within this many VP of winning. */
export const DAILY_MAX_LEAD_GAP = 2;
export const dailyProgress = (date: string): number => DAILY_PROGRESS_MIN + ((hash(`progress-${date}`) % 1000) / 1000) * (DAILY_PROGRESS_MAX - DAILY_PROGRESS_MIN);

export const DAILY_BOT_LEVEL: BotLevel = 'smart';

export function isDateKey(d: unknown): d is string { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d); }
/** The daily rolls over at midnight US Eastern (handles DST). */
export const DAILY_TZ = 'America/New_York';
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: DAILY_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const todayKey = (now = Date.now()): string => ymd.format(new Date(now));

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h ^ (h >>> 15)) >>> 0;
}
/** `salt` rerolls the board/dice for a date whose original seed was too hard to make winnable (recorded in data/daily-plan.json). */
export const dailySeed = (date: string, salt = 0): number => (hash(`pioneers-daily-${date}${salt ? `-s${salt}` : ''}`) % 2147483646) + 1;
/** Mode rotates by day number so consecutive days always differ. */
export function dailyMode(date: string): DailyMode {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
  return DAILY_MODES[day % DAILY_MODES.length];
}

export const DAILY_NAMES = ['You', 'Ada (bot)', 'Bram (bot)', 'Cleo (bot)'];

/** Winnability gate: a smart bot playing your seat must win at least this share of playouts from the start position (different bot RNGs). */
/** Live-search breadth; scripts/daily-plan.ts raises `variants` for dates the first pass couldn't make winnable. */
export const DAILY_CFG = { variants: 24 };
export const DAILY_MIN_WINRATE = 0.7, DAILY_PLAYOUTS = 32, DAILY_MAX_TRIES = 4, DAILY_MAX_DEFICIT = 2;

/** Share of playouts a smart bot wins from seat 0 (proxy for "winnable with good play"). Opponents are smart bots too. */
export function dailyWinRate(s0: GameState, playouts = DAILY_PLAYOUTS, stopAt = Infinity, seat0: BotLevel = DAILY_BOT_LEVEL): number {
  const lv: Record<number, BotLevel> = {}; s0.players.forEach((_, i) => (lv[i] = i === 0 ? seat0 : DAILY_BOT_LEVEL));
  let wins = 0;
  for (let k = 0; k < playouts; k++) {
    let s = s0; const rnd = botRng(1000 + k * 17);
    for (let n = 0; s.phase !== 'over' && n < 30000; n++) {
      const step = nextBotStep(s, lv, rnd); if (!step) break;
      const r = apply(s, step.action); if (!r.ok) break; s = r.state;
    }
    if (s.winner === 0) wins++;
    if (wins >= stopAt) break;
  }
  return wins / playouts;
}

/** Margin for human error: besides a smart bot winning >= DAILY_MIN_WINRATE, a sloppier "greedy" bot in your seat must still win >= DAILY_MIN_SLOPPY_WINRATE.
 *  Returned as one number: min(smart, greedy * MIN/MIN_SLOPPY), so `>= DAILY_MIN_WINRATE` means both gates pass. */
export const DAILY_MIN_SLOPPY_WINRATE = 0.4;
export function dailyGate(s0: GameState): number {
  const smart = dailyWinRate(s0, DAILY_PLAYOUTS, Math.ceil(DAILY_MIN_WINRATE * DAILY_PLAYOUTS));
  if (smart < DAILY_MIN_WINRATE) return smart;
  const sloppy = dailyWinRate(s0, DAILY_PLAYOUTS, Math.ceil(DAILY_MIN_SLOPPY_WINRATE * DAILY_PLAYOUTS), 'greedy');
  return Math.min(smart, sloppy * (DAILY_MIN_WINRATE / DAILY_MIN_SLOPPY_WINRATE));
}

/** Precomputed by scripts/daily-plan.ts: date -> which warm-up variant and which turn counter gave a winnable start. Dates not in the plan are searched live (slow, seconds). */
export type Plan = Record<string, { variant: number; turn: number; wr: number; salt?: number }>;
const cache = new Map<string, ReturnType<typeof buildDailyUncached>>();
/** Build the day's starting position (memoised per date). */
export function buildDaily(date: string) { let r = cache.get(date); if (!r) { r = buildDailyUncached(date, (plan as Plan)[date], 0, !(plan as Plan)[date]); cache.set(date, r); if (cache.size > 8) cache.delete(cache.keys().next().value!); } return r; }

/** Live search, ignoring the precomputed plan (used by scripts/daily-plan.ts). */
export const searchDaily = (date: string, salt = 0) => buildDailyUncached(date, undefined, salt);

/** Bots play every seat until the date's target depth; from there, the first seat-0 turn where a smart bot would win >= DAILY_MIN_WINRATE of the time becomes your start.
 *  The warm-up is replayed with a different bot RNG ("variant") when a start isn't winnable, so the board and dice stay the same but the position changes.
 *  If no variant passes, the most winnable start found is used. Deterministic in `date`. */
function buildDailyUncached(date: string, known?: { variant: number; turn: number; wr: number; salt?: number }, saltIn = 0, quick = false): { state: GameState; mode: DailyMode; seed: number; progress: number; winRate: number; variant: number; turn: number; salt: number } {
  const salt = known?.salt ?? saltIn, mode = dailyMode(date), seed = dailySeed(date, salt), progress = dailyProgress(date);
  let best: { s: GameState; wr: number; variant: number } | null = null, closest: { s: GameState; gap: number } | null = null;
  for (let variant = known ? known.variant : 0; variant < (known ? known.variant + 1 : DAILY_CFG.variants); variant++) {
    const names = DAILY_NAMES.slice(0, mode.players);
    let s = newGame(seed, names, { scenario: mode.scenario, ck: mode.ck, rollForFirst: true, fixedDice: seed });
    const lv: Record<number, BotLevel> = {}; names.forEach((_, i) => (lv[i] = DAILY_BOT_LEVEL));
    const rnd = botRng(seed * 7919 + 13 + variant * 104729);
    let setupDone = false, tries = 0, accepted = false, seen = -1;
    for (let i = 0; i < 20000 && !accepted; i++) {
      if (s.phase === 'over') break; // a bot won between your turns: this variant ends here
      if (s.phase !== 'setup' && s.phase !== 'ports') setupDone = true;
      if (setupDone && s.phase === 'roll' && s.current === 0) {
        const vps = s.players.map(p => totalVP(s, p.id)), lead = Math.max(...vps);
        if (known) { if (s.turn === known.turn) { best = { s, wr: known.wr, variant }; accepted = true; break; } }
        // one look per turn: a Knight played before rolling returns to the same turn's roll phase, but a rebuild from the plan always lands on the first one
        else if (s.turn !== seen) {
        seen = s.turn;
        const forced = lead >= s.vpTarget - DAILY_MAX_LEAD_GAP || s.turn > mode.players * DAILY_MAX_ROUNDS;
        const eligible = s.turn > mode.players * DAILY_MIN_ROUNDS && lead >= Math.ceil(progress * s.vpTarget);
        if (eligible || forced) {
          // cheap prefilter: you must not start well behind the leader; then confirm with playouts
          if (!closest || vps[0] - lead > closest.gap) closest = { s, gap: vps[0] - lead };
          if (vps[0] >= lead - DAILY_MAX_DEFICIT) {
            const wr = quick ? DAILY_MIN_WINRATE : dailyGate(s); tries++; // quick = date not in the plan: no playouts (those take minutes), just the VP prefilter
            if (!best || wr > best.wr) best = { s, wr, variant };
            if (wr >= DAILY_MIN_WINRATE) accepted = true;
          }
          if (forced || tries >= DAILY_MAX_TRIES) break;
        }
        }
      }
      const step = nextBotStep(s, lv, rnd);
      if (!step) throw new Error('daily: bots stalled');
      const r = apply(s, step.action);
      if (!r.ok) throw new Error(`daily: ${r.error}`);
      s = r.state;
    }
    if (accepted) break;
  }
  // A stale precomputed plan (bot behaviour changed since it was made) never reaches its recorded turn: search live instead of failing.
  if (known && !best) return buildDailyUncached(date, undefined, saltIn, true);
  const pick = best ?? (closest ? { s: closest.s, wr: 0, variant: 0 } : null);
  if (!pick) throw new Error('daily: no start position');
  pick.s.log = pick.s.log.slice(-30);
  return { state: pick.s, mode, seed, progress, winRate: pick.wr, variant: pick.variant, turn: pick.s.turn, salt };
}

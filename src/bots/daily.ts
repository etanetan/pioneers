import { GameState, ScenarioId, apply, newGame, totalVP } from '../engine';
import { BotLevel, botRng, nextBotStep } from './index';

/** Daily game: same mode, board, bots and dice for everyone on a given date (UTC). You take seat 0 mid-game and race for the fewest turns. */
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
export const DAILY_PROGRESS_MIN = 0.5, DAILY_PROGRESS_MAX = 0.8;
export const DAILY_MIN_ROUNDS = 6, DAILY_MAX_ROUNDS = 40;
/** Never start the human when someone is already within this many VP of winning. */
export const DAILY_MAX_LEAD_GAP = 2;
export const dailyProgress = (date: string): number => DAILY_PROGRESS_MIN + ((hash(`progress-${date}`) % 1000) / 1000) * (DAILY_PROGRESS_MAX - DAILY_PROGRESS_MIN);

export const DAILY_BOT_LEVEL: BotLevel = 'smart';

export function isDateKey(d: unknown): d is string { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d); }
export const todayKey = (now = Date.now()): string => new Date(now).toISOString().slice(0, 10);

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h ^ (h >>> 15)) >>> 0;
}
export const dailySeed = (date: string): number => (hash(`pioneers-daily-${date}`) % 2147483646) + 1;
/** Mode rotates by day number so consecutive days always differ. */
export function dailyMode(date: string): DailyMode {
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
  return DAILY_MODES[day % DAILY_MODES.length];
}

export const DAILY_NAMES = ['You', 'Ada (bot)', 'Bram (bot)', 'Cleo (bot)'];

/** Build the day's starting position: bots play every seat until seat 0 is about to roll after the warm-up. Deterministic in `date`. */
export function buildDaily(date: string): { state: GameState; mode: DailyMode; seed: number; progress: number } {
  const mode = dailyMode(date), seed = dailySeed(date), progress = dailyProgress(date);
  const names = DAILY_NAMES.slice(0, mode.players);
  let s = newGame(seed, names, { scenario: mode.scenario, ck: mode.ck, rollForFirst: true, fixedDice: seed });
  const lv: Record<number, BotLevel> = {}; names.forEach((_, i) => (lv[i] = DAILY_BOT_LEVEL));
  const rnd = botRng(seed * 7919 + 13);
  let setupDone = false, n = 0, snap: GameState | null = null;
  for (let i = 0; i < 20000; i++) {
    if (s.phase === 'over') { if (!snap) throw new Error('daily: game ended during warm-up'); s = snap; break; } // a bot won between your turns: start from your last turn instead
    if (s.phase !== 'setup' && s.phase !== 'ports') setupDone = true;
    if (setupDone && s.phase === 'roll' && s.current === 0) {
      snap = s;
      const lead = Math.max(...s.players.map(p => totalVP(s, p.id)));
      if (s.turn > mode.players * DAILY_MIN_ROUNDS && lead >= Math.ceil(progress * s.vpTarget)) break;
      if (lead >= s.vpTarget - DAILY_MAX_LEAD_GAP || s.turn > mode.players * DAILY_MAX_ROUNDS) break; // too close to the end / too slow: start now
    }
    const step = nextBotStep(s, lv, rnd);
    if (!step) throw new Error('daily: bots stalled');
    const r = apply(s, step.action);
    if (!r.ok) throw new Error(`daily: ${r.error}`);
    s = r.state; n++;
  }
  s.log = s.log.slice(-30);
  return { state: s, mode, seed, progress };
}

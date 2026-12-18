import { Action, GameState, apply, newGame, totalVP } from '../engine';
import type { ReplayLog } from '../engine';
import { BotLevel, botRng, nextBotStep } from './index';
import { DAILY_BOT_LEVEL, DAILY_NAMES, buildDaily, dailySeed } from './daily';

/** Daily "best line": what a strong player could have done from today's start WITHOUT knowing the dice. Dice-blind by construction:
 *  the bot only sees the board state. We play LINES blind smart-bot lines (different tie-break seeds) against today's real, fixed dice and
 *  show the fastest winner. (Picking the fastest is the one bit of hindsight: it is "a line that works", not a guaranteed-optimal one.) */
export const BEST_LINES = 16;

export interface BestStep { turn: number; from: number; to: number; roll: number | null; lines: string[] }
export interface BestLine {
  replay: ReplayLog; startAt: number; steps: BestStep[];
  seats: { name: string; bot?: string }[]; winner: number | null;
  myTurns: number; won: boolean; vp: number[]; linesTried: number; linesWon: number;
}

const cache = new Map<string, BestLine>();

export function bestLine(date: string): BestLine {
  const hit = cache.get(date); if (hit) return hit;
  const { state: start, mode, seed, variant, turn, salt } = buildDaily(date);
  const names = DAILY_NAMES.slice(0, mode.players);
  const opts = { scenario: mode.scenario, ck: mode.ck, rollForFirst: true, fixedDice: dailySeed(date, salt) };
  if (dailySeed(date, salt) !== seed) throw new Error('dailybest: seed mismatch');

  // 1. re-run the bots' warm-up (same variant rng as buildDaily) to recover its action list up to your first turn
  const lv: Record<number, BotLevel> = {}; names.forEach((_, i) => (lv[i] = DAILY_BOT_LEVEL));
  let s: GameState = newGame(seed, names, opts); const warm: Action[] = []; const rnd = botRng(seed * 7919 + 13 + variant * 104729);
  for (let i = 0; i < 20000; i++) {
    if (s.phase === 'roll' && s.current === 0 && s.turn === turn) break;
    const st = nextBotStep(s, lv, rnd); if (!st) throw new Error('dailybest: warm-up stalled');
    const r = apply(s, st.action); if (!r.ok) throw new Error('dailybest: warm-up rejected');
    s = r.state; warm.push(st.action);
  }
  if (JSON.stringify(s.players.map(p => p.hand)) !== JSON.stringify(start.players.map(p => p.hand)) || s.turn !== start.turn) throw new Error('dailybest: warm-up did not reproduce the start');

  // 2. blind lines from the start; keep the best
  type Line = { actions: Action[]; end: GameState; myTurns: number };
  let best: Line | null = null, won = 0;
  const score = (l: Line) => (l.end.winner === 0 ? 1000 - l.myTurns : totalVP(l.end, 0));
  for (let k = 0; k < BEST_LINES; k++) {
    let cur = start; const acts: Action[] = []; const rr = botRng(5000 + k * 31); let my = 0;
    for (let n = 0; cur.phase !== 'over' && n < 30000; n++) {
      const st = nextBotStep(cur, lv, rr); if (!st) break;
      if (st.action.type === 'roll' && cur.current === 0) my++;
      const r = apply(cur, st.action); if (!r.ok) break; cur = r.state; acts.push(st.action);
    }
    const line = { actions: acts, end: cur, myTurns: my };
    if (cur.winner === 0) won++;
    if (!best || score(line) > score(best)) best = line;
  }
  if (!best) throw new Error('dailybest: no line');

  // 3. per-turn summary of YOUR decisions (log lines that start with your name), grouped by your turns
  const steps: BestStep[] = []; let cur = start, open: BestStep | null = null;
  const noise = /^(rolls |offers a trade|cancels the offer)/;
  best.actions.forEach((a, idx) => {
    const before = cur.log.length, mine = cur.current === 0 && (cur.phase === 'roll' || cur.phase === 'main' || !!open);
    if (a.type === 'roll' && cur.current === 0) { open = { turn: steps.length + 1, from: warm.length + idx, to: warm.length + idx + 1, roll: null, lines: [] }; steps.push(open); }
    const r = apply(cur, a); if (!r.ok) throw new Error('dailybest: line rejected'); cur = r.state;
    if (open && mine) {
      for (const l of cur.log.slice(before)) if (l.startsWith(`${cur.players[0].name} `)) { const t = l.slice(cur.players[0].name.length + 1); if (!noise.test(t)) open.lines.push(t); }
      if (a.type === 'roll' && cur.dice) open.roll = cur.dice[0] + cur.dice[1];
      open.to = warm.length + idx + 1;
    }
    if (a.type === 'endTurn' && cur.current !== 0) open = null;
  });
  const replay: ReplayLog = { v: 1, seed, names, opts, actions: [...warm, ...best.actions] };
  const out: BestLine = {
    replay, startAt: warm.length, steps, seats: names.map((n, i) => ({ name: n, bot: i ? DAILY_BOT_LEVEL : undefined })),
    winner: best.end.winner ?? null, myTurns: best.myTurns, won: best.end.winner === 0, vp: best.end.players.map(p => totalVP(best!.end, p.id)), linesTried: BEST_LINES, linesWon: won,
  };
  cache.set(date, out); if (cache.size > 6) cache.delete(cache.keys().next().value!);
  return out;
}

import { GameState, ScenarioId, apply, newGame, totalVP } from '../engine';
import { BotLevel, botRng, nextBotStep } from './index';

export interface SimResult {
  winner: number | null; turns: number; actions: number;
  /** all non-primary moves (random legal move or autoMove instead of the bot's own choice) */
  fallbacks: number;
  /** subset of `fallbacks` that needed the engine's autoMove */
  autoFallbacks: number;
  capped: boolean; illegal: number; vp: number[]; state: GameState;
}
export interface SimOpts { maxTurns?: number; maxActions?: number; vpTarget?: number; scenario?: ScenarioId; ck?: boolean; classicSbp?: boolean }

/** Play one full game with bots in every seat. Deterministic given (seed, levels, scenario). */
export function playGame(seed: number, levels: BotLevel[], opts: SimOpts = {}): SimResult {
  const scenario = opts.scenario ?? 'base';
  const maxTurns = opts.maxTurns ?? 300, maxActions = opts.maxActions ?? (scenario === 'base' && !opts.ck ? 6000 : 20000);
  let s = newGame(seed, levels.map((l, i) => `${l}${i}`), { vpTarget: opts.vpTarget, scenario, ck: opts.ck, classicSbp: opts.classicSbp });
  const lv: Record<number, BotLevel> = {}; levels.forEach((l, i) => (lv[i] = l));
  const rnd = botRng(seed * 7919 + 13);
  let actions = 0, fallbacks = 0, autoFallbacks = 0, illegal = 0;
  while (s.phase !== 'over' && actions < maxActions && s.turn <= maxTurns) {
    const step = nextBotStep(s, lv, rnd);
    if (!step) { illegal++; break; } // stall: nobody could move
    if (step.fallback) { fallbacks++; if (step.auto) autoFallbacks++; }
    const r = apply(s, step.action);
    if (!r.ok) { illegal++; break; }
    s = r.state; actions++;
  }
  const vp = s.players.map(p => totalVP(s, p.id));
  const capped = s.phase !== 'over';
  let winner = s.winner;
  if (capped) { const m = Math.max(...vp); const top = vp.map((v, i) => (v === m ? i : -1)).filter(i => i >= 0); winner = top.length === 1 ? top[0] : null; }
  return { winner, turns: s.turn, actions, fallbacks, autoFallbacks, capped, illegal, vp, state: s };
}

import type { Action, GameState } from './types';
import { apply, newGame } from './game';
import type { GameOptions } from './game';

/**
 * Replay log: games are seeded and `apply` is pure, so (seed, names, options, ordered actions) reproduces every state.
 * Actors are implicit (`actorFor(state, action)`), so no player ids are stored. The log is only served once the game is over.
 */
export interface ReplayLog { v: 1; seed: number; names: string[]; opts: GameOptions; actions: Action[] }

/** Hard cap on stored actions per room (Redis value size); longer games simply have no replay. */
export const MAX_REPLAY_ACTIONS = 6000;

export function newReplay(seed: number, names: string[], opts: GameOptions): ReplayLog {
  return { v: 1, seed, names: [...names], opts: JSON.parse(JSON.stringify(opts)), actions: [] };
}

/** Build the state after the first `upto` actions (default: all). Throws if an action is rejected (corrupt log). */
export function replayTo(log: ReplayLog, upto: number = log.actions.length, from?: { index: number; state: GameState }): GameState {
  let s: GameState; let i: number;
  if (from && from.index <= upto) { s = from.state; i = from.index; } else { s = newGame(log.seed, log.names, log.opts); i = 0; }
  for (; i < upto; i++) {
    const r = apply(s, log.actions[i]);
    if (!r.ok) throw new Error(`replay action ${i} (${log.actions[i].type}) rejected: ${r.error}`);
    s = r.state;
  }
  return s;
}

/** Keyframed random access for scrubbing: states every `every` actions are cached so a seek costs at most `every` applies. */
export class ReplayCursor {
  private frames = new Map<number, GameState>();
  constructor(public log: ReplayLog, private every = 25) {}
  get length() { return this.log.actions.length; }
  at(i: number): GameState {
    i = Math.max(0, Math.min(this.length, i));
    const hit = this.frames.get(i); if (hit) return hit;
    let k = i - (i % this.every); while (k > 0 && !this.frames.has(k)) k -= this.every;
    const base = k > 0 ? { index: k, state: this.frames.get(k)! } : undefined;
    // walk forward, caching keyframes on the way
    let s = replayTo(this.log, base ? k : 0, base); let at = base ? k : 0;
    if (!base) this.frames.set(0, s);
    while (at < i) {
      const r = apply(s, this.log.actions[at]);
      if (!r.ok) throw new Error(`replay action ${at} rejected: ${r.error}`);
      s = r.state; at++;
      if (at % this.every === 0 || at === i) this.frames.set(at, s);
    }
    return s;
  }
}

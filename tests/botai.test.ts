/**
 * Bot AI quality (BOTAI-*): Cities & Knights behaviours of the smart bot, legality/stall sweeps over seeded games,
 * and conservative strength thresholds against greedy/random bots. Fixtures put scenery on an empty board; the
 * behaviour under test goes through `decide`/`nextBotStep` + the real reducer.
 */
import { describe, it, expect } from 'vitest';
import { apply, newGame, GameState, Action, Hand, CommHand, ProgressCard, vertexLand } from '../src/engine';
import { decide, botRng, BotLevel, legalActions } from '../src/bots';
import { ckRespondPick } from '../src/bots/ck';
import { trackPlan } from '../src/bots/cksmart';
import { playGame } from '../src/bots/sim';

type S = GameState;
const NAMES = ['A', 'B', 'C', 'D'];
const must = (s: S, a: Action): S => { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; };

/** Cities & Knights game with an empty board in player 0's Action phase. */
function blank(seed = 11): S {
  const s = newGame(seed, NAMES, { ck: true });
  s.buildings = s.buildings.map(() => null); s.roads = s.roads.map(() => null);
  s.phase = 'main'; s.current = 0; s.turn = 9; s.dice = null;
  s.setup = { index: 8, step: 'settlement', lastVertex: null };
  return s;
}
const setHand = (s: S, p: number, h: Partial<Hand>, c: Partial<CommHand> = {}) => {
  s.players[p].hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0, ...h };
  s.players[p].comm = { paper: 0, cloth: 0, coin: 0, ...c };
};
function chain(s: S, n: number): number[] {
  const ok = (v: number) => vertexLand(s.board, v) && s.board.vertices[v].hexes.length === 3;
  const dfs = (path: number[]): number[] | null => {
    if (path.length === n + 1) return path;
    for (const w of s.board.vertices[path[path.length - 1]].neighbors) { if (path.includes(w) || !ok(w)) continue; const r = dfs([...path, w]); if (r) return r; }
    return null;
  };
  for (const v of s.board.vertices) if (ok(v.id)) { const r = dfs([v.id]); if (r) return r; }
  throw new Error('no chain');
}
const edgeOf = (s: S, a: number, b: number) => s.board.vertices[a].edges.find(e => { const ed = s.board.edges[e]; return (ed.a === a && ed.b === b) || (ed.a === b && ed.b === a); })!;
/** Player 0: a city at the chain start, roads along it. Returns the chain. */
function withCity(s: S, p = 0, len = 3): number[] {
  const path = chain(s, len);
  s.buildings[path[0]] = { owner: p, kind: 'city' };
  for (let i = 0; i + 1 < path.length; i++) s.roads[edgeOf(s, path[i], path[i + 1])] = p;
  return path;
}
const smart = (s: S, p = 0, seed = 1): Action => decide(s, p, 'smart', botRng(seed))!;

describe('BOTAI C&K: knights', () => {
  it('BOTAI-01 smart recruits a knight when the barbarians are closing in and it has none', () => {
    const s = blank(); withCity(s); setHand(s, 0, { wool: 1, ore: 1 }); s.ck!.barbarian = 5;
    expect(smart(s).type).toBe('recruitKnight');
  });
  it('BOTAI-02 smart activates its knights before the attack (highest level first), not while the ship is far away', () => {
    const s = blank(); const path = withCity(s); setHand(s, 0, { grain: 2 });
    s.ck!.knights.push({ owner: 0, vertex: path[1], level: 1, active: false }, { owner: 0, vertex: path[2], level: 2, active: false });
    s.ck!.barbarian = 6;
    const a = smart(s); expect(a).toMatchObject({ type: 'activateKnight', vertex: path[2] });
    s.ck!.barbarian = 0;
    expect(smart(s).type).not.toBe('activateKnight');
  });
  it('BOTAI-03 smart promotes (instead of recruiting a second piece) when a knight is short of the fair share', () => {
    const s = blank(); const path = withCity(s); setHand(s, 0, { wool: 1, ore: 1 });
    s.ck!.knights.push({ owner: 0, vertex: path[1], level: 1, active: false }); s.ck!.barbarian = 5;
    expect(smart(s).type).toBe('promoteKnight'); // one level-1 knight, share is 2+: promote it (one piece to activate)
  });
  it('BOTAI-04 an active knight chases the robber off the bot\'s own hex', () => {
    const s = blank(); const path = withCity(s);
    const hex = s.board.vertices[path[0]].hexes.find(h => s.board.hexes[h].number !== null)!;
    s.ck!.robberActive = true; s.robber = hex;
    s.ck!.knights.push({ owner: 0, vertex: path[1], level: 2, active: true });
    s.ck!.knights[0].activatedTurn = 1;
    // the knight must stand next to the robber hex
    const k = s.ck!.knights[0]; k.vertex = s.board.hexes[hex].vertices.find(v => v !== path[0] && !s.buildings[v] && vertexLand(s.board, v))!;
    const legal = legalActions(s, 0);
    expect(legal.some(a => a.type === 'chaseRobber')).toBe(true);
    expect(smart(s).type).toBe('chaseRobber');
  });
});

describe('BOTAI C&K: improvements, cards, walls', () => {
  it('BOTAI-05 smart spends commodities on city improvements (science track first)', () => {
    const s = blank(); withCity(s); setHand(s, 0, {}, { paper: 1, cloth: 1, coin: 1 });
    expect(smart(s)).toMatchObject({ type: 'improveCity', track: 'science' });
  });
  it('BOTAI-06 the track plan focuses on one track and drops tracks that can no longer win a metropolis', () => {
    const s = blank(); withCity(s);
    expect(trackPlan(s, 0)[0]).toBe('science');
    s.ck!.improvements[0].science = 4; s.ck!.improvements[1].science = 5;
    s.buildings[chain(s, 3)[1]] = { owner: 1, kind: 'city', metropolis: 'science' };
    expect(trackPlan(s, 0)).not.toContain('science');
  });
  it('BOTAI-07 smart turns surplus resources into the commodity of its improvement track', () => {
    const s = blank(); withCity(s); setHand(s, 0, { lumber: 5, brick: 1 });
    expect(smart(s)).toMatchObject({ type: 'bankTrade', give: 'lumber', get: 'paper' });
  });
  it('BOTAI-08 smart plays a useful progress card (Mining on a mountain city) as a free action', () => {
    const s = blank(); const path = withCity(s); setHand(s, 0, {});
    const mtn = s.board.hexes.find(h => h.terrain === 'ore' && h.number !== null)!;
    s.buildings[path[0]] = null; s.buildings[mtn.vertices[0]] = { owner: 0, kind: 'city' };
    s.ck!.hands[0] = ['mining' as ProgressCard];
    expect(smart(s)).toMatchObject({ type: 'playProgress', card: 'mining' });
  });
  it('BOTAI-09 over the 4-card limit the bot discards its least valuable card (and draws science first)', () => {
    const s = blank(); withCity(s);
    s.ck!.hands[0] = ['merchantFleet', 'crane', 'medicine', 'mining', 'diplomacy'] as ProgressCard[];
    s.phase = 'respond'; s.ck!.queue = [{ kind: 'discardCard', player: 0 }];
    const a = ckRespondPick(s, 0, 'smart', legalActions(s, 0), botRng(2)) as Extract<Action, { type: 'ckRespond' }>;
    expect(a.card).toBe('merchantFleet');
    s.ck!.queue = [{ kind: 'draw', player: 0 }];
    const d = ckRespondPick(s, 0, 'smart', legalActions(s, 0), botRng(2)) as Extract<Action, { type: 'ckRespond' }>;
    expect(d.deck).toBe('science');
  });
  it('BOTAI-10 smart builds a city wall when a 7 would cost it cards', () => {
    const s = blank(); withCity(s); setHand(s, 0, { brick: 3, lumber: 3 }); // 6 cards, limit 7, nothing buildable
    expect(smart(s)).toMatchObject({ type: 'buildWall' });
  });
  it('BOTAI-11 every smart decision in a real C&K game is a legal action (4 smart, 5 seeds)', () => {
    for (let seed = 300; seed < 305; seed++) {
      let s = newGame(seed, NAMES, { ck: true }); const rnd = botRng(seed); let n = 0;
      while (s.phase !== 'over' && n++ < 4000) {
        const actor = [s.current]; void actor;
        for (let p = 0; p < 4; p++) {
          const a = decide(s, p, 'smart', rnd); if (!a) continue;
          const r = apply(s, a); expect(r.ok, `${seed}: ${a.type}`).toBe(true); if (r.ok) { s = r.state; break; }
        }
      }
    }
  });
});

describe('BOTAI seeded sweeps: no illegal moves, stalls or runaway games', () => {
  const lineups: [string, BotLevel[]][] = [
    ['4 smart', ['smart', 'smart', 'smart', 'smart']],
    ['smart + 3 greedy', ['smart', 'greedy', 'greedy', 'greedy']],
    ['smart + 3 random', ['smart', 'random', 'random', 'random']],
    ['2 smart + 2 greedy', ['smart', 'greedy', 'smart', 'greedy']],
  ];
  for (const [name, base] of lineups) {
    it(`BOTAI-12 C&K ${name}: 20 seeded games, 0 illegal / 0 fallbacks / 0 capped`, () => {
      for (let g = 0; g < 20; g++) {
        const shift = g % 4; const lineup = base.map((_, i) => base[(i + shift) % 4]);
        const r = playGame(5000 + g, lineup, { ck: true });
        expect({ g, illegal: r.illegal, fallbacks: r.fallbacks, capped: r.capped }).toEqual({ g, illegal: 0, fallbacks: 0, capped: false });
        expect(r.state.ck!.hands.every(h => h.length <= 4 + 1)).toBe(true);
      }
    }, 120_000);
  }
  it('BOTAI-13 base game 4 smart: 20 seeded games finish legally', () => {
    for (let g = 0; g < 20; g++) {
      const r = playGame(6000 + g, ['smart', 'smart', 'smart', 'smart']);
      expect({ g, illegal: r.illegal, fallbacks: r.fallbacks, capped: r.capped }).toEqual({ g, illegal: 0, fallbacks: 0, capped: false });
    }
  }, 120_000);
  it('BOTAI-14 bot games are deterministic for a seed', () => {
    const a = playGame(77, ['smart', 'greedy', 'smart', 'random'], { ck: true });
    const b = playGame(77, ['smart', 'greedy', 'smart', 'random'], { ck: true });
    expect({ w: a.winner, t: a.turns, v: a.vp, n: a.actions }).toEqual({ w: b.winner, t: b.turns, v: b.vp, n: b.actions });
  });
});

describe('BOTAI strength (conservative thresholds, seats rotated)', () => {
  const winRate = (games: number, seed0: number, lineup: BotLevel[], focus: BotLevel, ck: boolean) => {
    let wins = 0;
    for (let g = 0; g < games; g++) {
      const shift = g % lineup.length; const lu = lineup.map((_, i) => lineup[(i + shift) % lineup.length]);
      const r = playGame(seed0 + g, lu, ck ? { ck: true } : {});
      if (r.winner !== null && lu[r.winner] === focus) wins++;
    }
    return wins / games;
  };
  it('BOTAI-15 base: smart beats 3 greedy well above its 25% fair share (>= 45% over 80 games)', () => {
    expect(winRate(80, 7000, ['smart', 'greedy', 'greedy', 'greedy'], 'smart', false)).toBeGreaterThanOrEqual(0.45);
  }, 120_000);
  it('BOTAI-16 C&K: smart beats 3 greedy well above its 25% fair share (>= 45% over 80 games)', () => {
    expect(winRate(80, 7000, ['smart', 'greedy', 'greedy', 'greedy'], 'smart', true)).toBeGreaterThanOrEqual(0.45);
  }, 180_000);
  it('BOTAI-17 smart beats 3 random in both modes (>= 90% over 40 games each)', () => {
    expect(winRate(40, 8000, ['smart', 'random', 'random', 'random'], 'smart', false)).toBeGreaterThanOrEqual(0.9);
    expect(winRate(40, 8000, ['smart', 'random', 'random', 'random'], 'smart', true)).toBeGreaterThanOrEqual(0.9);
  }, 180_000);
});

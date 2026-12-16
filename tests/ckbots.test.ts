/** C&K bots: greedy knight timing (activate/recruit earlier, bank-trade the missing card) and smart commodity trade proposals. */
import { describe, it, expect } from 'vitest';
import { apply, newGame, GameState } from '../src/engine';
import { decide, nextBotStep, botRng } from '../src/bots';
import { proposeCkTrade, commodityWorth, CK_PROPOSE_MIN_LEVEL } from '../src/bots/trade';
import { playGame } from '../src/bots/sim';
import { CKG } from '../src/bots/ck';

/** C&K game, seat 0 to act in main with one city and an empty hand. */
function ckMain(seed = 5): GameState {
  const s = newGame(seed, ['A', 'B', 'C', 'D'], { ck: true });
  s.phase = 'main'; s.current = 0; s.turn = 5; s.setup = { index: 8, step: 'settlement', lastVertex: null };
  s.buildings = s.buildings.map(() => null);
  const v = s.board.vertices[0].id; s.buildings[v] = { owner: 0, kind: 'city' };
  for (const p of s.players) { for (const k of Object.keys(p.hand)) (p.hand as any)[k] = 0; for (const k of Object.keys(p.comm)) (p.comm as any)[k] = 0; }
  s.ck!.knights = []; s.ck!.barbarian = 3;
  return s;
}

describe('greedy C&K knight timing', () => {
  it('activates an idle knight well before the last ship steps', () => {
    const s = ckMain(); const ck = s.ck!;
    ck.knights = [{ vertex: s.board.vertices[3].id, owner: 0, level: 1, active: false } as any];
    s.players[0].hand.grain = 1; ck.barbarian = 2;
    const a = decide(s, 0, 'greedy', () => 0.5);
    expect(a?.type).toBe('activateKnight');
  });
  it('bank-trades a spare resource for the grain it lacks to activate', () => {
    const s = ckMain(); const ck = s.ck!;
    ck.knights = [{ vertex: s.board.vertices[3].id, owner: 0, level: 1, active: false } as any];
    s.players[0].hand.brick = 4; ck.barbarian = 3;
    const a = decide(s, 0, 'greedy', () => 0.5);
    expect(a).toMatchObject({ type: 'bankTrade', give: 'brick', get: 'grain' });
  });
  it('loses far fewer cities to the barbarians than the old late timing (4 greedy, seeded)', () => {
    const lost = () => { let n = 0; for (let g = 0; g < 10; g++) n += playGame(2000 + g, ['greedy', 'greedy', 'greedy', 'greedy'], { ck: true }).state.log.filter(l => /loses a city to the barbarians/.test(l)).length; return n; };
    const now = lost();
    const keep = { ...CKG }; Object.assign(CKG, { activateAt: 99, recruitAt: 99, knightTrade: 0 });
    const before = lost(); Object.assign(CKG, keep);
    expect(before).toBeGreaterThan(10);
    expect(now).toBeLessThan(before * 0.7);
  });
});

describe('smart C&K trade proposals', () => {
  it('asks for the commodity one short of a decisive improvement level, paying with a spare card', () => {
    const s = ckMain(); const ck = s.ck!;
    ck.improvements[0].science = CK_PROPOSE_MIN_LEVEL - 1; // next level = 4 needs 4 paper
    s.players[0].comm.paper = CK_PROPOSE_MIN_LEVEL - 1; s.players[0].comm.coin = 3;
    const a = proposeCkTrade(s, 0, () => 0.1);
    expect(a).toMatchObject({ type: 'proposeTrade', get: { paper: 1 } });
    const give = (a as any).give; expect(Object.keys(give).length).toBe(1);
    expect(apply(s, a!).ok).toBe(true);
  });
  it('does not propose for low levels, with an open offer, out of turn or twice in a turn', () => {
    const s = ckMain(); const ck = s.ck!;
    ck.improvements[0].science = 1; s.players[0].comm.paper = 1; s.players[0].comm.coin = 3;
    expect(proposeCkTrade(s, 0, () => 0.1)).toBeNull();
    ck.improvements[0].science = 3; s.players[0].comm.paper = 3;
    const a = proposeCkTrade(s, 0, () => 0.1); expect(a).not.toBeNull();
    s.current = 1; expect(proposeCkTrade(s, 0, () => 0.1)).toBeNull(); s.current = 0;
    const r = apply(s, a!); if (!r.ok) throw new Error(r.error);
    expect(proposeCkTrade(r.state, 0, () => 0.1)).toBeNull(); // trade open + already proposed
  });
  it('commodityWorth values the commodity the next level needs above a spare one and rejects unaffordable swaps', () => {
    const s = ckMain(); s.ck!.improvements[0].politics = 1; s.ck!.improvements[0].trade = 1; s.players[0].comm.coin = 1; s.players[0].comm.cloth = 3;
    expect(commodityWorth(s, 0, { coin: 1 }, { cloth: 1 })).toBeGreaterThan(0);
    expect(commodityWorth(s, 0, { cloth: 1 }, { coin: 1 })).toBeLessThan(0);
    expect(commodityWorth(s, 0, { cloth: 1 }, { paper: 1 })).toBe(-Infinity);
  });
  it('4 smart bots with commodity offers finish C&K games with no stall or illegal move', () => {
    for (let g = 0; g < 6; g++) {
      const r = playGame(3000 + g, ['smart', 'smart', 'smart', 'smart'], { ck: true });
      expect(r.illegal).toBe(0); expect(r.capped).toBe(false); expect(r.fallbacks).toBe(0);
    }
    void nextBotStep; void botRng;
  });
});

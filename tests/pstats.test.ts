import { describe, it, expect } from 'vitest';
import { newGame, viewFor } from '@/engine';
import { publicStats } from '@/lib/pstats';

const mk = (ck = false) => {
  const s = newGame(5, ['A', 'B', 'C'], { ck }) as any;
  s.phase = 'main'; s.current = 0;
  s.players[1].hand = { brick: 2, lumber: 1, wool: 0, grain: 3, ore: 0 };
  s.players[1].dev = { knight: 1, victoryPoint: 2, roadBuilding: 0, yearOfPlenty: 0, monopoly: 0 };
  s.players[1].newDev = { knight: 0, victoryPoint: 1, roadBuilding: 0, yearOfPlenty: 0, monopoly: 0 };
  return s;
};

describe('publicStats', () => {
  it('shows only counts for other players, no breakdown/hidden VP', () => {
    const s = mk();
    for (const viewer of [0, 2, null]) {
      const p = publicStats(viewFor(s, viewer), 1);
      expect(p.cards).toBe(6); expect(p.devCount).toBe(4);
      expect(p.hand).toBeNull(); expect(p.dev).toBeNull(); expect(p.totalVp).toBeNull(); expect(p.hiddenVp).toBe(0);
      expect(JSON.stringify(p)).not.toMatch(/victoryPoint|brick|grain/);
    }
  });
  it('own seat gets the breakdown and total incl. hidden VP cards', () => {
    const s = mk(); const v = viewFor(s, 1);
    const p = publicStats(v, 1);
    expect(p.hand).toMatchObject({ brick: 2, grain: 3 });
    expect(p.hiddenVp).toBe(3); expect(p.totalVp).toBe(v.players[1].vp + 3);
    expect(p.dev).toMatchObject({ knight: 1, victoryPoint: 3 });
  });
  it('counts pieces and C&K commodities as counts only', () => {
    const s = mk(true); s.players[1].comm = { paper: 2, cloth: 0, coin: 1 };
    const p = publicStats(viewFor(s, 0), 1);
    expect(p.ck?.comm).toBe(3); expect(p.hand).toBeNull();
    expect(p.pieces.find(x => x.key === 'settlement')!.max).toBe(5);
  });
});

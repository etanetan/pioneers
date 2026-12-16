import { describe, it, expect } from 'vitest';
import { newGame, CK_DECK_LISTS } from '../src/engine';
import { CARD_INFO, ckSpots, ckTap, ckPickText } from '../src/lib/ckui';

describe('C&K UI logic', () => {
  it('every progress card has card text and a deck matching the engine lists', () => {
    for (const [deck, list] of Object.entries(CK_DECK_LISTS)) for (const [c] of list) expect(CARD_INFO[c].deck).toBe(deck);
  });
  it('picks highlight nothing without a pick; a wall pick turns taps into buildWall', () => {
    const g = newGame(7, ['a', 'b', 'c'], { ck: true });
    expect(ckSpots(g, 0, null).vertex.size).toBe(0);
    expect(ckTap(g, 0, { kind: 'wall' }, { v: 5 }).act).toEqual({ type: 'buildWall', vertex: 5 });
    expect(ckPickText({ kind: 'wall' })).toMatch(/cit/);
  });
  it('invention needs two taps', () => {
    const g = newGame(7, ['a', 'b', 'c'], { ck: true });
    const r = ckTap(g, 0, { kind: 'card', card: 'invention' }, { h: 3 });
    expect(r.act).toBeUndefined();
    expect(ckTap(g, 0, r.pick!, { h: 4 }).act).toEqual({ type: 'playProgress', card: 'invention', args: { hexes: [3, 4] } });
  });
});

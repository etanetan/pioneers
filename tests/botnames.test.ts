import { describe, expect, it } from 'vitest';
import { BOT_NAME_POOL, botNamesFor, roomBotNames } from '../src/lib/botnames';

describe('bot names', () => {
  it('pool has at least 20 distinct short names', () => {
    expect(new Set(BOT_NAME_POOL).size).toBe(BOT_NAME_POOL.length);
    expect(BOT_NAME_POOL.length).toBeGreaterThanOrEqual(20);
    expect(BOT_NAME_POOL.every(n => n.length <= 6)).toBe(true);
  });
  it('picks are deterministic per room code and distinct', () => {
    const a = botNamesFor('ABC123', 5), b = botNamesFor('ABC123', 5);
    expect(a).toEqual(b); expect(new Set(a).size).toBe(5);
    expect(botNamesFor('XYZ789', 3)).toHaveLength(3);
  });
  it('different room codes give different sets', () => {
    const sets = new Set(Array.from({ length: 20 }, (_, i) => botNamesFor('ROOM' + i, 3).join(',')));
    expect(sets.size).toBeGreaterThan(5);
  });
  it('roomBotNames pads to the requested count with unused names', () => {
    const n = roomBotNames('ABC123', 5);
    expect(n).toHaveLength(5); expect(new Set(n).size).toBe(5);
    expect(roomBotNames('ABC123', 2, ['Zo', 'Bo', 'Lo'])).toEqual(['Zo', 'Bo']);
  });
});

import { describe, expect, it } from 'vitest';
import { chatFromOthers, unreadChat } from '../src/lib/chat';
import { handAvailable, handDensity, handWidth } from '../src/lib/handfit';

describe('chat unread badge', () => {
  const chat = [{ seat: 0 }, { seat: 1 }, { seat: 2 }, { seat: 1 }];
  it('counts only messages from other players', () => {
    expect(chatFromOthers(chat, 0)).toBe(3);
    expect(chatFromOthers(chat, null)).toBe(4);
  });
  it('ignores game-log growth: unread depends on chat only', () => {
    expect(unreadChat(chat, 0, 3)).toBe(0);
    expect(unreadChat(chat, 0, 1)).toBe(2);
    expect(unreadChat([], 0, 0)).toBe(0);
    expect(unreadChat(chat, 0, 99)).toBe(0);
  });
});

describe('hand tray density', () => {
  it('picks a tier by card-kind count', () => {
    expect([0, 4, 5, 6, 7, 8, 9, 10].map(handDensity)).toEqual(['', '', 'snug', 'snug', 'tight', 'tight', 'tiny', 'tiny']);
  });
  it('a maximal hand (5 resources + 5 dev kinds) fits between the log/zoom and the action panel at 1280px+', () => {
    expect(handWidth(5, 5)).toBeLessThanOrEqual(handAvailable(1280));
    expect(handWidth(5, 5)).toBeLessThanOrEqual(handAvailable(1440));
  });
  it('every tier up to the max stays within the 1280px budget', () => {
    for (let r = 0; r <= 5; r++) for (let d = 0; d <= 5; d++) expect(handWidth(r, d)).toBeLessThanOrEqual(handAvailable(1280));
  });
});

import { describe, expect, it } from 'vitest';
import { chatFromOthers, unreadChat } from '../src/lib/chat';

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

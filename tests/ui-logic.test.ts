import { describe, expect, it } from 'vitest';
import { chatFromOthers, unreadChat } from '../src/lib/chat';
import { handAvailable, handDensity, handWidth } from '../src/lib/handfit';
import { FREE_KIND_HINT, freeKindOf, needsKindChooser, splitFreeSpots } from '../src/lib/sfui';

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

describe('X-035 Seafarers free placing: Road | Ship chooser', () => {
  // 1 = road-only (land|land), 2 = ship-only (sea|sea), 3 = coastal (legal for both)
  const spots = () => ({ road: [1, 3], ship: [2, 3] });
  it('shows BOTH edge sets at once, each edge with exactly one kind; a coastal edge follows the selected kind', () => {
    const { road, ship } = spots();
    expect(splitFreeSpots(road, ship, 'road')).toEqual({ roads: new Set([1, 3]), ships: new Set([2]) });
    expect(splitFreeSpots(road, ship, 'ship')).toEqual({ roads: new Set([1]), ships: new Set([2, 3]) });
    // a sea-only edge is ALWAYS a ship spot on a direct tap, even while Road is selected
    for (const chosen of ['road', 'ship'] as const) expect(splitFreeSpots(road, ship, chosen).ships.has(2)).toBe(true);
    // a land-only edge is always a road spot
    for (const chosen of ['road', 'ship'] as const) expect(splitFreeSpots(road, ship, chosen).roads.has(1)).toBe(true);
  });
  it('auto-selects the only legal kind and shows the chooser only when both kinds are legal', () => {
    expect(freeKindOf('road', true, true)).toBe('road');
    expect(freeKindOf('ship', true, true)).toBe('ship');
    expect(freeKindOf('road', false, true)).toBe('ship');   // no road edge fits -> ship, no chooser
    expect(freeKindOf('ship', true, false)).toBe('road');   // no ship edge fits -> road, no chooser
    expect(freeKindOf('ship', false, true)).toBe('ship');
    expect(needsKindChooser(true, true)).toBe(true);
    expect(needsKindChooser(false, true)).toBe(false);
    expect(needsKindChooser(true, false)).toBe(false);
    expect(needsKindChooser(false, false)).toBe(false);
  });
  it('hint fits the phone hint bar (<= 56 chars) and names both buttons', () => {
    expect(FREE_KIND_HINT).toBe('Place a road or a ship — tap Road or Ship, then an edge');
    expect(FREE_KIND_HINT.length).toBeLessThanOrEqual(56);
  });
});

import { describe, it, expect, vi } from 'vitest';

// Simulate a broken bot brain: the hub must still keep the game moving (autoMove fallback after 3 stalls).
vi.mock('../src/bots', async orig => ({ ...(await orig<typeof import('../src/bots')>()), nextBotStep: () => null }));

import { Store } from '../server/db';
import { FAST_PACE, Hub } from '../server/hub';
import { autoMove, actorFor } from '../src/engine';

describe('bot stall protection', () => {
  it('BOT-STALL hub falls back to autoMove after repeated bot stalls (never hangs)', () => {
    const store = new Store(':memory:'); const hub = new Hub(store, undefined, FAST_PACE);
    const host = store.createGuest('Hugh');
    const room = hub.create(host, { maxPlayers: 3, bots: 2, botLevel: 'smart' });
    expect(hub.start(room, host, 5)).toBeNull();
    let ticks = 0, botMoves = 0;
    const startLog = room.state!.log.length;
    // human (seat 0) is passive here: we only tick bots
    while (ticks++ < 200 && room.state!.setup.index < 2) { // the human seat only plays its own setup turns; bots must be force-moved
      const s = room.state!;
      if (hub.botStep(room)) { botMoves++; continue; }
      if (s.phase === 'setup' && actorFor(s, { type: 'roll' }) === 0) {
        const a = autoMove(s)!; if (hub.act(room, host, a)) break;
      }
    }
    expect(botMoves).toBeGreaterThan(0);
    expect(room.state!.log.length).toBeGreaterThanOrEqual(startLog);
  });
});

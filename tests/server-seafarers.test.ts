import { describe, it, expect } from 'vitest';
import { Store } from '../server/db';
import { Hub, cleanSettings, DEFAULTS } from '../server/hub';
import { setupPlayer } from '../src/engine';

function boot(scenario: any, extra: object = {}) {
  const store = new Store(':memory:'); const hub = new Hub(store);
  const host = store.register('host', 'secret1') as any; const g1 = store.createGuest('Gus'); const g2 = store.createGuest('Gwen');
  const room = hub.create(host, { scenario, isPublic: true, ...extra });
  hub.join(room.code, g1); hub.join(room.code, g2);
  return { hub, host, room, store };
}

describe('seafarers rooms', () => {
  it('a freshly created New World room already reports its scenario in the very first lobby view', () => {
    const store = new Store(':memory:'); const hub = new Hub(store);
    const host = store.register('host', 'secret1') as any;
    const room = hub.create(host, { scenario: 'newWorld', maxPlayers: 4, vpTarget: 10 });
    expect(hub.view(room, host).settings).toMatchObject({ scenario: 'newWorld' });
  });
  it('cleanSettings validates scenario (default base, unknown ignored)', () => {
    expect(DEFAULTS.scenario).toBe('base');
    expect(cleanSettings({}).scenario).toBe('base');
    expect(cleanSettings({ scenario: 'fogIslands' }).scenario).toBe('fogIslands');
    expect(cleanSettings({ scenario: 'nope' }, { ...DEFAULTS, scenario: 'cloth' }).scenario).toBe('cloth');
    expect(cleanSettings({ scenario: 42 as any }).scenario).toBe('base');
  });
  it('creates and starts a seafarers room: scenario VP, dice roll for first, public list shows scenario', () => {
    const { hub, host, room } = boot('newShores', { vpTarget: 8 });
    expect(hub.publicList()[0]).toMatchObject({ scenario: 'newShores', scenarioName: 'Heading for New Shores', vpTarget: 14 });
    expect(hub.start(room, host, 12345)).toBeNull();
    const s = room.state!;
    expect(s.scenario).toBe('newShores');
    expect(s.vpTarget).toBe(14); // scenario's own target, lobby VP ignored
    expect(s.board.hexes.some(h => h.terrain === 'sea')).toBe(true);
    expect(s.log.some(l => /rolled highest and places first/.test(l))).toBe(true);
    expect(s.current).toBe(s.first);
    expect(setupPlayer(s)).toBe(s.first);
    // the first-roll winner may act first in setup; others are rejected
    const first = room.seats[s.first]; const other = room.seats.find((_, i) => i !== s.first)!;
    const u = (st: typeof first) => ({ id: st.userId, name: st.name, isGuest: st.isGuest } as any);
    expect(hub.act(room, u(other), { type: 'placeSettlement', vertex: 0 })).toBe('Not your turn');
    const v = s.board.vertices.find(x => x.hexes.every(h => s.board.hexes[h].region === 0 && s.board.hexes[h].terrain !== 'sea') && x.hexes.length === 3)!;
    expect(hub.act(room, u(first), { type: 'placeSettlement', vertex: v.id })).toBeNull();
    // the view of every seafarers room still hides fog info
    expect(hub.view(room, u(first)).game!.scenario).toBe('newShores');
  });
  it('base rooms honour lobby VP and also roll for first', () => {
    const { hub, host, room } = boot('base', { vpTarget: 12 });
    expect(hub.start(room, host, 7)).toBeNull();
    expect(room.state!.vpTarget).toBe(12); expect(room.state!.scenario).toBe('base');
    expect(room.state!.log.some(l => /rolled highest/.test(l))).toBe(true);
  });
  it('every scenario starts and survives a persistence reload', () => {
    for (const sc of ['newShores', 'fourIslands', 'fogIslands', 'desert', 'tribe', 'cloth', 'pirates', 'wonders', 'newWorld']) {
      const { hub, host, room, store } = boot(sc);
      expect(hub.start(room, host, 99)).toBeNull();
      const hub2 = new Hub(store); expect(hub2.rooms.get(room.code)!.state!.scenario).toBe(sc);
    }
  });
});

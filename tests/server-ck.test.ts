import { describe, it, expect } from 'vitest';
import { Store } from '../server/db';
import { Hub, cleanSettings, DEFAULTS } from '../server/hub';

function boot(extra: object = {}) {
  const store = new Store(':memory:'); const hub = new Hub(store);
  const host = store.register('host', 'secret1') as any; const g1 = store.createGuest('Gus'); const g2 = store.createGuest('Gwen');
  const room = hub.create(host, { isPublic: true, ...extra });
  hub.join(room.code, g1); hub.join(room.code, g2);
  return { hub, host, room };
}

describe('Cities & Knights rooms', () => {
  it('settings: only 3-4 players on the base board, forced to 13 VP', () => {
    expect(DEFAULTS.ck ?? false).toBe(false);
    expect(cleanSettings({ ck: true }).ck).toBe(true);
    expect(cleanSettings({ ck: true }).vpTarget).toBe(13);
    expect(cleanSettings({ ck: true, maxPlayers: 2 }).ck).toBe(true); // 2p house rule
    expect(cleanSettings({ ck: true, maxPlayers: 2 }).vpTarget).toBe(13);
    expect(cleanSettings({ ck: false, maxPlayers: 2 }, { ...DEFAULTS, ck: true, vpTarget: 13, maxPlayers: 2 }).vpTarget).toBe(15);
    expect(cleanSettings({ ck: true, scenario: 'fogIslands' }).ck).toBe(false);
    expect(cleanSettings({ ck: false }, { ...DEFAULTS, ck: true, vpTarget: 13 }).vpTarget).toBe(10);
  });
  it('a C&K room starts with ck state and 13 VP and lists as Cities & Knights', () => {
    const { hub, host, room } = boot({ ck: true });
    expect(hub.publicList()[0]).toMatchObject({ scenarioName: 'Cities & Knights', vpTarget: 13 });
    expect(hub.start(room, host, 4242)).toBeNull();
    expect(room.state!.ck).toBeTruthy(); expect(room.state!.vpTarget).toBe(13);
  });
  it('a plain room is unaffected', () => {
    const { hub, host, room } = boot();
    expect(hub.start(room, host, 4242)).toBeNull(); expect(room.state!.ck).toBeFalsy();
  });
});

import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { Store } from '../server/db';
import { Hub, type Room } from '../server/hub';
import { MemoryBackend } from '../server/memory-backend';
import { createRoomOp, roomOp } from '../server/room-service';
import { autoMove } from '../src/engine';

function boot(settings: object = {}, humans = 2) {
  const store = new Store(':memory:'); const hub = new Hub(store);
  const host = store.register('rm_host', 'secret1') as any;
  const others = Array.from({ length: humans - 1 }, (_, i) => store.register(`rm_p${i}`, 'secret1') as any);
  const room = hub.create(host, { isPublic: false, ...settings });
  others.forEach(u => hub.join(room.code, u));
  const watcher = store.createGuest('Watcher');
  return { store, hub, host, others, room, watcher };
}
const finishGame = (hub: Hub, room: Room, winner = 0) => { room.state!.phase = 'over'; room.state!.winner = winner; (hub as any).finish(room); };

describe('spectators', () => {
  it('an unseated viewer (and a signed-out one) gets a redacted board: no hands, dev cards, deck or rng', () => {
    const { hub, host, room, watcher } = boot({ bots: 1 }, 2);
    expect(hub.start(room, host, 7)).toBeNull();
    for (const viewer of [watcher, null]) {
      const v = hub.view(room, viewer);
      expect(v.mySeat).toBeNull();
      expect(v.status).toBe('playing');
      const g = v.game!;
      expect(g.players.length).toBe(3);
      for (const p of g.players) { expect(p.hand).toBeUndefined(); expect(p.dev).toBeUndefined(); expect(p.newDev).toBeUndefined(); expect(typeof p.handCount).toBe('number'); }
      const json = JSON.stringify(v);
      expect(json).not.toContain('devDeck"'); expect(json).not.toContain('"rng"'); expect(json).not.toContain('"seed"');
      expect(g.devDeckCount).toBeGreaterThan(0);
    }
  });

  it('spectators cannot act, chat, start, change settings or rematch', () => {
    const { hub, host, room, watcher } = boot({ bots: 1 }, 2);
    hub.start(room, host, 7);
    const before = JSON.stringify(room.state);
    expect(hub.act(room, watcher, autoMove(room.state!)!)).toBe('You are not in this game');
    expect(hub.chat(room, watcher, 'hi')).toBe('Join the game to chat');
    expect(hub.start(room, watcher)).toBe('Only the host can start');
    expect(hub.setSettings(room, watcher, { vpTarget: 12 })).toBe('Only the host can change settings');
    expect(hub.rematch(room, watcher)).toBe('Only players can start a rematch');
    expect(JSON.stringify(room.state)).toBe(before);
    expect(room.chat.length).toBe(0);
  });

  it('a spectator cannot join a started game via the hub', () => {
    const { hub, host, room, watcher } = boot({ bots: 1 }, 2);
    hub.start(room, host, 7);
    expect(hub.join(room.code, watcher)).toBe('Game already started');
  });

  it('roomOp: signed-out and unseated callers can read a started game; actions are rejected and change nothing', async () => {
    const b = new MemoryBackend();
    const hu = await b.createGuest('HostX'); const wu = await b.createGuest('WatchX');
    const code = (await createRoomOp(b, hu, { maxPlayers: 3, bots: 2 })).body.code as string;
    await roomOp(b, code, hu, { t: 'start' }, { fast: false });
    const anon = await roomOp(b, code, null, null);
    expect(anon.status).toBe(200); expect(anon.body.room.mySeat).toBeNull(); expect(anon.body.room.game.players[0].hand).toBeUndefined();
    const v0 = anon.body.v;
    const bad = await roomOp(b, code, wu, { t: 'action', action: { type: 'endTurn' } });
    expect(bad.body.error).toBe('You are not in this game');
    expect((await roomOp(b, code, null, { t: 'action', action: { type: 'endTurn' } })).body.error).toMatch(/Sign in/);
    expect((await roomOp(b, code, wu, { t: 'chat', text: 'x' })).body.error).toBe('Join the game to chat');
    const after = await roomOp(b, code, null, null);
    expect(after.body.v).toBeGreaterThanOrEqual(v0);
    expect(after.body.room.chat.length).toBe(0);
  });
});

describe('rematch', () => {
  it('resets an over room to a lobby: seats rotated, settings/host/bots kept, game cleared, stats recorded once per game', () => {
    const { hub, store, host, others, room } = boot({ maxPlayers: 4, bots: 1, botLevel: 'greedy', vpTarget: 12, turnTimer: 60 }, 3);
    hub.start(room, host, 11);
    expect(room.seats.length).toBe(4);
    const hostId = host.id;
    room.chat.push({ name: 'x', seat: 0, text: 'gg', at: 1, logIndex: 0 });
    // not over yet
    expect(hub.rematch(room, host)).toBe('Game is not over yet');
    finishGame(hub, room, 0);
    expect(room.status).toBe('over');
    expect(store.user(host.id)).toMatchObject({ games: 1, wins: 1 });
    expect(store.user(others[0].id)).toMatchObject({ games: 1, wins: 0 });

    expect(hub.rematch(room, others[1])).toBeNull(); // any seated human
    expect(room.status).toBe('lobby'); expect(room.state).toBeNull(); expect(room.deadline).toBeNull(); expect(room.chat).toEqual([]);
    expect(room.recorded).toBe(false);
    expect(room.host).toBe(hostId);
    expect(room.settings).toMatchObject({ bots: 1, botLevel: 'greedy', vpTarget: 12, turnTimer: 60, maxPlayers: 4 });
    expect(room.seats.map(s => s.userId)).toEqual([others[0].id, others[1].id, host.id]); // bot seat dropped, humans rotated by one
    expect(room.seats.every(s => !s.bot)).toBe(true);
    // a second tap is a no-op: no state change, stats untouched
    const v = room.v;
    expect(hub.rematch(room, host)).toBeNull();
    expect(room.v).toBe(v);
    expect(store.user(host.id)!.games).toBe(1);

    // host starts again: bots are re-added with their level, new game, first seat differs (rotated order)
    expect(hub.start(room, host, 12)).toBeNull();
    expect(room.status).toBe('playing'); expect(room.seats.length).toBe(4);
    expect(room.seats[3]).toMatchObject({ bot: 'greedy' });
    expect(room.state!.players[0].name).toBe('rm_p0');
    // finishing game 2 records exactly one more game each
    finishGame(hub, room, 1);
    expect(store.user(host.id)).toMatchObject({ games: 2, wins: 1 }); // won game 1 only
    expect(store.user(others[0].id)).toMatchObject({ games: 2, wins: 0 });
    expect(store.user(others[1].id)).toMatchObject({ games: 2, wins: 1 });
    (hub as any).finish(room); // finish is idempotent
    expect(store.user(host.id)!.games).toBe(2);
  });

  it('works for a Seafarers scenario room (scenario + its settings survive; new map on restart)', () => {
    const { hub, host, room } = boot({ scenario: 'fogIslands', maxPlayers: 3 }, 3);
    hub.start(room, host, 21);
    const seed1 = room.state!.board.hexes.map(h => h.terrain).join(',');
    finishGame(hub, room, 2);
    expect(hub.rematch(room, host)).toBeNull();
    expect(room.settings.scenario).toBe('fogIslands');
    expect(room.state).toBeNull();
    expect(hub.start(room, host, 22)).toBeNull();
    expect(room.state!.scenario).toBe('fogIslands');
    expect(room.state!.board.hexes.map(h => h.terrain).join(',')).not.toBe(seed1);
    expect(room.status).toBe('playing');
  });

  it('spectators and non-members cannot rematch; lobby view for everyone after reset', () => {
    const { hub, host, room, watcher } = boot({ bots: 1 }, 2);
    hub.start(room, host, 3); finishGame(hub, room, 0);
    expect(hub.rematch(room, watcher)).toBe('Only players can start a rematch');
    expect(room.status).toBe('over');
    hub.rematch(room, host);
    const v = hub.view(room, watcher);
    expect(v.status).toBe('lobby'); expect(v.game).toBeNull();
  });

  it('roomOp plumbing: {t:rematch} resets via the serialized room and records stats once', async () => {
    const b = new MemoryBackend();
    const hu = await b.createGuest('RmHost'); const p2 = await b.createGuest('RmTwo'); const w = await b.createGuest('RmWatch');
    const code = (await createRoomOp(b, hu, { maxPlayers: 3, bots: 1 })).body.code as string;
    await roomOp(b, code, p2, { t: 'join' });
    await roomOp(b, code, hu, { t: 'start' });
    // force over through the stored JSON
    const { json } = await b.getRoomWithSeen(code); const r = JSON.parse(json!);
    r.status = 'over'; r.state.phase = 'over'; r.state.winner = 0; r.recorded = true;
    await b.saveRoom(code, JSON.stringify(r));
    expect((await roomOp(b, code, null, { t: 'rematch' })).body.error).toMatch(/Sign in/);
    expect((await roomOp(b, code, w, { t: 'rematch' })).body.error).toBe('Only players can start a rematch');
    const ok = await roomOp(b, code, p2, { t: 'rematch' });
    expect(ok.body.error).toBeUndefined();
    expect(ok.body.room.status).toBe('lobby'); expect(ok.body.room.game).toBeNull();
    expect(ok.body.room.seats.map((s: any) => s.name)).toEqual(['RmTwo', 'RmHost']);
    expect(ok.body.room.settings.bots).toBe(1);
    // watcher polling sees the lobby
    expect((await roomOp(b, code, w, null)).body.room.status).toBe('lobby');
  });

  it('POST route whitelist accepts rematch (401 signed-out, not 400 Unknown message)', async () => {
    delete process.env.KV_REST_API_URL; delete process.env.KV_REST_API_TOKEN;
    const { POST } = await import('../src/app/api/room/[code]/route');
    const req = (t: string) => new NextRequest('http://localhost/api/room/ABCDEF', { method: 'POST', body: JSON.stringify({ t }) });
    const ctx = { params: Promise.resolve({ code: 'ABCDEF' }) };
    expect((await POST(req('rematch'), ctx)).status).toBe(401);
    expect((await POST(req('bogus'), ctx)).status).toBe(400);
  });
});

import { describe, it, expect } from 'vitest';
import { FAST_PACE, Hub, type Room } from '../server/hub';
import { MemStore, replayOp, roomOp } from '../server/room-service';
import { MemoryBackend } from '../server/memory-backend';
import { ReplayCursor, actorFor, autoMove, replayTo, MAX_REPLAY_ACTIONS } from '../src/engine';

const host = { id: 1, name: 'Hugh', isGuest: true } as any;

/** Play a whole game: seat 0 is the (auto-moving) human, everyone else is a bot. */
function playOut(settings: object, seed: number) {
  const hub = new Hub(new MemStore(), undefined, FAST_PACE);
  const room = hub.create(host, settings);
  expect(hub.start(room, host, seed)).toBeNull();
  let guard = 0;
  while (room.status === 'playing' && guard++ < 60000) {
    if (hub.botStep(room)) continue;
    const a = autoMove(room.state!);
    if (!a) break;
    if (actorFor(room.state!, a) === 0 ? hub.act(room, host, a) : (hub as any).applyAction(room, a)) break;
  }
  return { hub, room };
}

describe('replay log', () => {
  const cases: [string, object, number][] = [
    ['base 3p', { maxPlayers: 3, bots: 2, botLevel: 'smart' }, 11],
    ['base 4p greedy', { maxPlayers: 4, bots: 3, botLevel: 'greedy' }, 12],
    ['seafarers newShores', { maxPlayers: 3, bots: 2, botLevel: 'smart', scenario: 'newShores' }, 13],
    ['seafarers fogIslands (hidden tiles)', { maxPlayers: 3, bots: 2, botLevel: 'smart', scenario: 'fogIslands' }, 14],
    ['C&K', { maxPlayers: 3, bots: 2, botLevel: 'smart', ck: true }, 15],
    ['5 players (SBP)', { maxPlayers: 5, bots: 4, botLevel: 'greedy' }, 16],
  ];
  for (const [name, settings, seed] of cases) {
    it(`reproduces the final state exactly: ${name}`, () => {
      const { room } = playOut(settings, seed);
      expect(room.status).toBe('over');
      expect(room.replay).toBeTruthy();
      console.log(name, room.status, room.replay!.actions.length, JSON.stringify(room.replay).length);
      const log = room.replay!;
      expect(log.actions.length).toBeGreaterThan(20);
      // survives the Redis JSON round trip
      const parsed = JSON.parse(JSON.stringify(log));
      const end = replayTo(parsed);
      expect(end).toEqual(room.state);
      // cursor: random access matches a straight replay
      const cur = new ReplayCursor(parsed, 10);
      const mid = Math.floor(log.actions.length / 2);
      expect(cur.at(mid)).toEqual(replayTo(parsed, mid));
      expect(cur.at(log.actions.length)).toEqual(room.state);
      expect(cur.at(3)).toEqual(replayTo(parsed, 3));
      expect(JSON.stringify(log).length).toBeLessThan(900_000); // stays far below Redis' value cap
    }, 120_000);
  }

  it('is served only after the game is over, and never inside the polled RoomView', async () => {
    const b = new MemoryBackend();
    const u = await b.createGuest('Hugh');
    const created: any = await (await import('../server/room-service')).createRoomOp(b, u, { maxPlayers: 3, bots: 2 });
    const code = created.body.code;
    expect((await replayOp(b, code)).status).toBe(403); // lobby
    const st = await roomOp(b, code, u, { t: 'start' }, { fast: true });
    expect(st.body.room.status).toBe('playing');
    expect(JSON.stringify(st.body)).not.toContain('"replay"');
    const mid = await replayOp(b, code);
    expect(mid.status).toBe(403);
    expect(JSON.stringify(mid.body)).not.toContain('actions');
    // force the game over and fetch
    const { json } = await b.getRoomWithSeen(code);
    const room: Room = JSON.parse(json!); room.status = 'over'; room.state!.phase = 'over'; room.state!.winner = 0;
    await b.saveRoom(code, JSON.stringify(room));
    const done = await replayOp(b, code);
    expect(done.status).toBe(200);
    expect(done.body.replay.seed).toBeTypeOf('number');
    expect(done.body.replay.actions.length).toBeGreaterThan(0);
  });

  it('rematch clears the log; an over-long log is dropped instead of bloating the room', () => {
    const hub = new Hub(new MemStore(), undefined, FAST_PACE);
    const room = hub.create(host, { maxPlayers: 3, bots: 2 });
    hub.start(room, host, 3);
    room.replay!.actions.length = MAX_REPLAY_ACTIONS;
    expect(hub.act(room, host, autoMove(room.state!)!)).toBeNull();
    expect(room.replay).toBeNull();
    room.status = 'over'; hub.rematch(room, host);
    expect(room.replay).toBeNull();
  });
});

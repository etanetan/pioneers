import { describe, it, expect, vi, afterEach } from 'vitest';
import { RedisBackend } from '../server/redis-backend';
import { createRoomOp, roomOp } from '../server/room-service';
import { FakeRedis } from './fake-redis';

afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const fr = new FakeRedis(); vi.stubGlobal('fetch', fr.fetch);
  const b = new RedisBackend('http://fake', 'tok');
  const host = await b.createGuest('Hosty'); const g = await b.createGuest('Guesty');
  const code = (await createRoomOp(b, host, { maxPlayers: 2, vpTarget: 10 })).body.code as string;
  await roomOp(b, code, g, { t: 'join' });
  return { fr, b, host, g, code };
}

describe('redis command budget per request (FakeRedis)', () => {
  it('measures idle poll / action cost', async () => {
    const { fr, b, host, g, code } = await setup();
    const now0 = Date.now();
    const first = await roomOp(b, code, host, null, { now: now0 });
    // idle lobby poll, presence fresh (touch skipped)
    fr.reset();
    await roomOp(b, code, host, null, { clientV: first.body.v, clientP: first.body.p, now: now0 + 700 });
    const lobbyPoll = { cmds: fr.cmds, http: fr.http };
    await roomOp(b, code, host, { t: 'start' }, { now: now0 + 800 });
    await roomOp(b, code, g, null, { now: now0 + 900 });
    const p = await roomOp(b, code, host, null, { now: now0 + 1000 });
    fr.reset();
    const idle = await roomOp(b, code, host, null, { clientV: p.body.v, clientP: p.body.p, now: now0 + 1700 });
    const gamePoll = { cmds: fr.cmds, http: fr.http, unchanged: !!idle.body.unchanged };
    // every 4s the presence touch is added
    fr.reset();
    await roomOp(b, code, host, null, { clientV: p.body.v, clientP: p.body.p, now: now0 + 6000 });
    const touchPoll = { cmds: fr.cmds, http: fr.http };
    fr.reset();
    await roomOp(b, code, host, { t: 'chat', text: 'hi' }, { now: now0 + 6100 });
    const post = { cmds: fr.cmds, http: fr.http };
    console.log('REDIS-COST', JSON.stringify({ lobbyPoll, gamePoll, touchPoll, post }));
    // budget: lock-free idle poll = 1 pipeline (GET room + HGETALL seen); before hardening it was 4 commands / 3 HTTP calls
    expect(gamePoll).toEqual({ cmds: 2, http: 1, unchanged: true });
    expect(lobbyPoll).toEqual({ cmds: 2, http: 1 });
    expect(touchPoll.cmds).toBeLessThanOrEqual(4);
    expect(post.http).toBeGreaterThan(1);
  });
});

import { describe, it, expect, vi } from 'vitest';
import { MemoryBackend } from '../server/memory-backend';
import { createRoomOp, roomOp, publicRoomsOp, myRoomsOp, hideMyRoomOp } from '../server/room-service';
import { autoMove, actorFor, type GameState } from '../src/engine';

// These tests exercise the Vercel API layer (room-service + an async Backend) without Next.js or Redis.
// The MemoryBackend uses an in-process global store; every test uses its own room code.

async function newUser(backend: MemoryBackend, name: string) {
  const u = await backend.createGuest(name);
  const token = await backend.newSession(u);
  return { u, token };
}
async function stateOf(backend: MemoryBackend, code: string): Promise<{ room: any; state: GameState }> {
  const { json } = await backend.getRoomWithSeen(code);
  const room = JSON.parse(json!);
  return { room, state: room.state };
}

describe('api auth (MemoryBackend)', () => {
  it('guest, register, login, session, logout, stats', async () => {
    const b = new MemoryBackend();
    const g = await b.createGuest('Gus');
    expect(g.isGuest).toBe(true);
    const t = await b.newSession(g);
    expect((await b.sessionUser(t))?.id).toBe(g.id);
    await b.endSession(t);
    expect(await b.sessionUser(t)).toBeNull();

    expect(typeof await b.register('al', 'secret1')).toBe('string');
    expect(typeof await b.register('api_alice', '123')).toBe('string');
    const u = await b.register('api_alice', 'secret1');
    expect(typeof u).toBe('object');
    expect(typeof await b.register('API_ALICE', 'secret1')).toBe('string'); // case-insensitive
    expect(await b.login('api_alice', 'nope')).toBeNull();
    expect((await b.login('api_alice', 'secret1'))?.name).toBe('api_alice');
    expect(await b.login('Gus', 'x')).toBeNull(); // guests cannot log in

    await b.recordResult((u as any).id, true);
    await b.recordResult(g.id, true); // guest stats are not recorded
    const fresh = await b.user((u as any).id);
    expect(fresh).toMatchObject({ games: 1, wins: 1 });
    expect((await b.user(g.id))?.games).toBe(0);
  });
});

describe('api rooms (serverless roomOp)', () => {
  it('create -> invite join -> lobby listing -> start -> action + hidden hands', async () => {
    const b = new MemoryBackend();
    const host = await newUser(b, 'HostA'); const g1 = await newUser(b, 'GuestOne'); const g2 = await newUser(b, 'GuestTwo');
    const created = await createRoomOp(b, host.u, { maxPlayers: 3, vpTarget: 8, isPublic: true });
    const code = created.body.code as string;
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
    expect((await publicRoomsOp(b)).body.rooms.some((r: any) => r.code === code)).toBe(true);

    // a non-member sees the lobby but no seat
    const peek = await roomOp(b, code, g1.u, null);
    expect(peek.body.room.mySeat).toBeNull();
    expect(peek.body.room.seats.length).toBe(1);

    // a message from a signed-out client is rejected (the route maps this to 401; roomOp reports it in body.error)
    expect((await roomOp(b, code, null, { t: 'join' } as any)).body.error).toMatch(/Sign in/);
    expect((await roomOp(b, code, g1.u, { t: 'join' })).body.room.mySeat).toBe(1);
    expect((await roomOp(b, code, g1.u, { t: 'join' })).body.room.mySeat).toBe(1); // idempotent reconnect
    expect((await roomOp(b, code, g2.u, { t: 'join' })).body.room.mySeat).toBe(2);
    expect((await myRoomsOp(b, g1.u)).body.rooms.some((r: any) => r.code === code)).toBe(true);
    // now full and no longer listed publicly
    expect((await publicRoomsOp(b)).body.rooms.some((r: any) => r.code === code)).toBe(false);

    // only host may start
    expect((await roomOp(b, code, g1.u, { t: 'start' })).body.error).toMatch(/host/);
    const started = await roomOp(b, code, host.u, { t: 'start' });
    expect(started.body.error).toBeUndefined();
    expect(started.body.room.status).toBe('playing');
    expect(started.body.room.game).toBeTruthy();

    // first player is decided by a dice roll; find who acts first and send their setup move
    const { state } = await stateOf(b, code);
    const action = autoMove(state)!;
    const need = actorFor(state, action);
    const users = [host.u, g1.u, g2.u];
    const wrong = users.find((_, i) => i !== need)!;
    expect((await roomOp(b, code, wrong, { t: 'action', action })).body.error).toBe('Not your turn');
    const ok = await roomOp(b, code, users[need], { t: 'action', action });
    expect(ok.body.error).toBeUndefined();

    // hidden info: g1's view never contains another player's hand or the rng
    const view = JSON.stringify(ok.body.room);
    expect(view).not.toContain('devDeck"'); expect(view).not.toContain('"rng"');
    const pIdx = ok.body.room.mySeat;
    expect(ok.body.room.game.players[pIdx].hand).toBeTruthy();
    for (const p of ok.body.room.game.players) if (p.id !== pIdx) expect(p.hand).toBeUndefined();
  });

  it('polling: unchanged payloads are skipped, chat bumps version, presence shows online seats', async () => {
    const b = new MemoryBackend();
    const host = await newUser(b, 'HostP'); const g1 = await newUser(b, 'GuestP');
    const code = (await createRoomOp(b, host.u, { maxPlayers: 3 })).body.code;
    await roomOp(b, code, g1.u, { t: 'join' }); // touches g1's last-seen at the real current time
    const base = Date.now() + 20_000; // 20s later: g1's last-seen is stale -> offline
    const first = await roomOp(b, code, host.u, null, { now: base });
    expect(first.body.room).toBeTruthy();
    expect(first.body.room.seats[0].online).toBe(true);
    expect(first.body.room.seats[1].online).toBe(false);

    // same version + same presence -> {unchanged:true} with no room payload
    const again = await roomOp(b, code, host.u, null, { now: base + 1000, clientV: first.body.v, clientP: first.body.p });
    expect(again.body).toEqual({ v: first.body.v, p: first.body.p, unchanged: true });

    // g1 polls within the online window -> presence changes, so a full view is returned even though v is unchanged
    const g1poll = await roomOp(b, code, g1.u, null, { now: base + 5000 });
    expect(g1poll.body.p).toBe('11');
    expect(g1poll.body.room.seats[1].online).toBe(true);
    const stale = await roomOp(b, code, host.u, null, { now: base + 6000, clientV: first.body.v, clientP: first.body.p });
    expect(stale.body.unchanged).toBeUndefined();
    expect(stale.body.p).toBe('11');

    // chat is a write: version bumps, message visible
    const chat = await roomOp(b, code, host.u, { t: 'chat', text: ' hi there ' }, { now: base + 7000 });
    expect(chat.body.v).toBeGreaterThan(first.body.v);
    expect(chat.body.room.chat.at(-1).text).toBe('hi there');
  });

  it('bots advance on polls without any timers; turn timer auto-plays when expired', async () => {
    const b = new MemoryBackend();
    const host = await newUser(b, 'HostB'); const fast = { fast: true }; // fast pace (delay 0): bots act right away
    const code = (await createRoomOp(b, host.u, { maxPlayers: 4, bots: 3, botLevel: 'smart' })).body.code;
    const started = await roomOp(b, code, host.u, { t: 'start' }, fast);
    expect(started.body.room.settings.bots).toBe(3);
    // Seat 0 is the human; seats 1-3 are bots. Between human moves, bots must play on polls alone
    // (or in the same request as the human's action) — no setInterval anywhere.
    const botActed = (state: GameState, from: number) => state.log.slice(from).some((l: string) => /\(bot\)/.test(l));
    let guard = 0, botProgress = false;
    while (guard++ < 60 && !botProgress) {
      const { state } = await stateOf(b, code);
      if (state.phase === 'over') break;
      const action = autoMove(state)!;
      const need = actorFor(state, action);
      const before = state.log.length;
      if (need === 0) {
        const r = await roomOp(b, code, host.u, { t: 'action', action }, fast);
        expect(r.body.error).toBeUndefined();
        const after = (await stateOf(b, code)).state;
        if (botActed(after, before)) botProgress = true; // bots acted after the human move
      } else {
        // bot's turn: polling alone must advance the game
        const r = await roomOp(b, code, host.u, null, fast);
        expect(r.body.error).toBeUndefined();
        const after = (await stateOf(b, code)).state;
        if (botActed(after, before)) botProgress = true;
      }
    }
    expect(botProgress).toBe(true);

    // Turn timer expiry (no bots): an expired deadline auto-plays one move via autoMove.
    const h2 = await newUser(b, 'HostT'); const g1 = await newUser(b, 'GuestT'); const g2 = await newUser(b, 'GuestT2');
    const code2 = (await createRoomOp(b, h2.u, { maxPlayers: 3, turnTimer: 60 })).body.code;
    await roomOp(b, code2, g1.u, { t: 'join' }); await roomOp(b, code2, g2.u, { t: 'join' });
    const t0 = 1_000_000;
    await roomOp(b, code2, h2.u, { t: 'start' }, { now: t0 });
    const before = await stateOf(b, code2);
    expect(before.room.deadline).toBe(t0 + 60_000);
    // before expiry: nothing happens
    await roomOp(b, code2, h2.u, null, { now: t0 + 59_000 });
    expect(JSON.stringify((await stateOf(b, code2)).state.buildings)).toBe(JSON.stringify(before.state.buildings));
    // after expiry: autoMove is applied and the timer is rescheduled
    await roomOp(b, code2, h2.u, null, { now: t0 + 61_000 });
    const after = await stateOf(b, code2);
    expect(JSON.stringify(after.state.buildings)).not.toBe(JSON.stringify(before.state.buildings));
    expect(after.room.deadline).toBe(t0 + 61_000 + 60_000);
  });

  it('leaving mid-game hands the seat to a bot; last human leaving deletes the room', async () => {
    const b = new MemoryBackend();
    const a = await newUser(b, 'LeaverA'); const c = await newUser(b, 'StayerC');
    const code = (await createRoomOp(b, a.u, { maxPlayers: 3, bots: 1 })).body.code;
    await roomOp(b, code, c.u, { t: 'join' });
    expect((await roomOp(b, code, a.u, { t: 'start' })).body.error).toBeFalsy();
    const left = await roomOp(b, code, a.u, { t: 'leave' });
    expect(left.body.gone).toBeFalsy();
    const view = (await roomOp(b, code, c.u, null)).body.room;
    expect(view.status).toBe('playing');
    expect(view.seats.filter((s: any) => s.bot).length).toBe(2);
    expect(view.hostSeat).not.toBeNull();
    expect((await roomOp(b, code, c.u, { t: 'leave' })).body.gone).toBe(true);
  });

  it('leave deletes an empty room; missing room is 404/gone; bad codes are rejected', async () => {
    const b = new MemoryBackend();
    const host = await newUser(b, 'HostL');
    const code = (await createRoomOp(b, host.u, {})).body.code;
    const left = await roomOp(b, code, host.u, { t: 'leave' });
    expect(left.body.gone).toBe(true);
    expect((await roomOp(b, code, host.u, null)).status).toBe(404);
    expect((await roomOp(b, 'nope', host.u, null)).status).toBe(400);
    expect((await roomOp(b, code, null, { t: 'chat', text: 'x' })).status).toBe(404);
    const live = (await createRoomOp(b, host.u, {})).body.code;
    expect((await roomOp(b, live, null, { t: 'chat', text: 'x' })).body.error).toMatch(/Join/);
  });

  it('lost guest cookie: an unseated guest with the same name can reclaim the offline guest seat; seated/online seats and accounts are protected', async () => {
    const b = new MemoryBackend();
    const host = await newUser(b, 'Jules');
    const created = await createRoomOp(b, host.u, { maxPlayers: 3, bots: 2 });
    const code = created.body.code as string;
    await roomOp(b, code, host.u, { t: 'start' }, { now: 1_000_000 });

    // a fresh guest with the same display name (simulates a lost cookie) is unseated but may rejoin
    const t0 = 1_000_000;
    const lost = await newUser(b, 'Jules');
    // while the real owner is still polling, the seat is protected
    let peek = await roomOp(b, code, lost.u, null, { now: t0 + 5000 });
    expect(peek.body.room.mySeat).toBeNull();
    expect(peek.body.room.canRejoin).toBe(false);
    expect((await roomOp(b, code, lost.u, { t: 'rejoin' }, { now: t0 + 5000 })).body.error).toMatch(/No seat/);
    // once the old session has gone quiet (no poll for ONLINE_MS) the seat can be taken back by name
    peek = await roomOp(b, code, lost.u, null, { now: t0 + 21_000 });
    expect(peek.body.room.canRejoin).toBe(true);
    const rj = await roomOp(b, code, lost.u, { t: 'rejoin' }, { now: t0 + 21_000 });
    expect(rj.body.error).toBeUndefined();
    expect(rj.body.room.mySeat).toBe(0);
    // idempotent afterwards, and the reclaimed seat works like a normal seat
    expect((await roomOp(b, code, lost.u, { t: 'rejoin' }, { now: t0 + 21_500 })).body.room.mySeat).toBe(0);
    expect((await roomOp(b, code, lost.u, { t: 'chat', text: 'back' }, { now: t0 + 22_000 })).body.error).toBeUndefined();
    // the old guest id is now a bystander, not a seat
    const oldView = await roomOp(b, code, host.u, null, { now: t0 + 22_000 });
    expect(oldView.body.room.mySeat).toBeNull();

    // account seats are never reclaimable by name
    const acct = await b.register('AcctOwner', 'secret1');
    const c2 = (await createRoomOp(b, acct as any, { maxPlayers: 3 })).body.code as string;
    await roomOp(b, c2, acct as any, { t: 'start' }, { now: 2_000_000 });
    const impostor = await newUser(b, 'AcctOwner');
    const v2 = await roomOp(b, c2, impostor.u, null, { now: 2_100_000 });
    expect(v2.body.room.canRejoin).toBe(false);
    expect((await roomOp(b, c2, impostor.u, { t: 'rejoin' }, { now: 2_100_000 })).body.error).toMatch(/No seat/);
  });
});

describe('your games: per-user remove', () => {
  it('hides the room only for the caller, survives re-saves, room stays', async () => {
    const b = new MemoryBackend();
    const a = await newUser(b, 'Ann'); const c = await newUser(b, 'Cy');
    const r = await createRoomOp(b, a.u, { bots: 1, maxPlayers: 3 } as any);
    const code = r.body.code as string;
    await roomOp(b, code, c.u, { t: 'join' } as any);
    expect((await myRoomsOp(b, a.u)).body.rooms.map((x: any) => x.code)).toContain(code);
    expect((await hideMyRoomOp(b, a.u, 'bad')).status).toBe(400);
    expect((await hideMyRoomOp(b, a.u, code.toLowerCase())).status).toBe(200);
    expect((await myRoomsOp(b, a.u)).body.rooms.map((x: any) => x.code)).not.toContain(code);
    await roomOp(b, code, c.u, { t: 'chat', text: 'hi' } as any); // re-saves the room
    expect((await myRoomsOp(b, a.u)).body.rooms.map((x: any) => x.code)).not.toContain(code);
    expect((await myRoomsOp(b, c.u)).body.rooms.map((x: any) => x.code)).toContain(code);
    expect((await roomOp(b, code, a.u, null)).status).toBe(200);
    await hideMyRoomOp(b, c.u, code);
    expect((await myRoomsOp(b, a.u)).body.rooms).toEqual([]);
  });
  it('redis backend: hideMine drops from my index and keeps hidden after save', async () => {
    const { RedisBackend } = await import('../server/redis-backend');
    const { FakeRedis } = await import('./fake-redis');
    const fr = new FakeRedis(); vi.stubGlobal('fetch', fr.fetch);
    try {
      const b = new RedisBackend('http://fake', 'tok');
      const room = JSON.stringify({ code: 'ABCDEF', status: 'playing', seats: [{ userId: 1 }, { userId: 2 }], settings: {} });
      await b.saveRoom('ABCDEF', room);
      expect((await b.listMine(1)).length).toBe(1);
      await b.hideMine(1, 'ABCDEF');
      expect(await b.listMine(1)).toEqual([]);
      await b.saveRoom('ABCDEF', room);
      expect(await b.listMine(1)).toEqual([]);
      expect((await b.listMine(2)).length).toBe(1);
      expect(fr.ttl.get('p:hide:1')).toBeGreaterThan(0);
    } finally { vi.unstubAllGlobals(); }
  });
});

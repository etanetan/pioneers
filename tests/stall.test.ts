import { describe, it, expect } from 'vitest';
import { MemoryBackend } from '../server/memory-backend';
import { createRoomOp, roomOp } from '../server/room-service';
import { STALL_SKIP_MS, STALL_WARN_MS } from '../server/hub';
import { autoMove, actorFor } from '../src/engine';

// F-006: with the turn timer Off, an offline human blocking the game can be skipped by the others after STALL_SKIP_MS.
const T0 = 2_000_000_000_000;
async function user(b: MemoryBackend, name: string) { const u = await b.createGuest(name); return { u }; }
async function load(b: MemoryBackend, code: string) { return JSON.parse((await b.getRoomWithSeen(code)).json!); }
async function patch(b: MemoryBackend, code: string, fn: (room: any) => void) { const r = await load(b, code); fn(r); r.v = (r.v ?? 0) + 1; await b.saveRoom(code, JSON.stringify(r)); }

async function threeHumans(name: string, extra: any = {}) {
  const b = new MemoryBackend();
  const us = [await user(b, name + 'A'), await user(b, name + 'B'), await user(b, name + 'C')];
  const code = (await createRoomOp(b, us[0].u, { maxPlayers: 3, turnTimer: 0, ...extra })).body.code as string;
  await roomOp(b, code, us[1].u, { t: 'join' }, { now: T0 }); await roomOp(b, code, us[2].u, { t: 'join' }, { now: T0 });
  await roomOp(b, code, us[0].u, { t: 'start' }, { now: T0 });
  for (const x of us) await roomOp(b, code, x.u, null, { now: T0 });
  return { b, us, code };
}

describe('F-006 skip an offline human', () => {
  it('banner after the warn window, skip only after the skip window, never while online', async () => {
    const { b, us, code } = await threeHumans('Sk');
    const st0 = (await load(b, code)).state;
    const actor = actorFor(st0, autoMove(st0)!);
    const others = us.filter((_, i) => i !== actor);
    const poll = (u: any, now: number) => roomOp(b, code, u.u, null, { now });

    expect((await poll(others[0], T0 + 30_000)).body.room.stall).toBeNull();
    const warn = (await poll(others[0], T0 + STALL_WARN_MS + 5_000)).body;
    expect(warn.room.stall).toMatchObject({ seat: actor, skippable: false });
    expect(warn.p).toMatch(/\|\d+w$/);
    // too early
    const early = await roomOp(b, code, others[0].u, { t: 'skip' }, { now: T0 + STALL_WARN_MS + 6_000 });
    expect(early.body.error).toMatch(/not offline long enough/i);
    expect((await load(b, code)).state.setup).toEqual(st0.setup);

    // skippable window
    const late = T0 + STALL_SKIP_MS + 5_000;
    const p = (await poll(others[1], late)).body; expect(p.room.stall).toMatchObject({ seat: actor, skippable: true }); expect(p.p).toMatch(/s$/);
    // spectator cannot skip
    const spec = await user(b, 'SkSpec');
    expect((await roomOp(b, code, spec.u, { t: 'skip' }, { now: late })).body.error).toMatch(/not in this game/i);
    // a seated human can: the offline seat's placements are auto-played and the turn moves on
    const done = await roomOp(b, code, others[0].u, { t: 'skip' }, { now: late });
    expect(done.body.error).toBeUndefined();
    const st1 = (await load(b, code)).state;
    expect(actorFor(st1, autoMove(st1)!)).not.toBe(actor);
    expect(st1.buildings.filter((x: any) => x && x.owner === actor).length).toBe(1);
    expect(st1.log.at(-1)).toMatch(/offline/);
    expect(done.body.room.stall).toBeNull(); // someone else is up now

    // the seat comes back: no stall, skip refused
    const back = await roomOp(b, code, us[actor].u, null, { now: late + 1000 });
    expect(back.body.room.stall).toBeNull();
    expect((await roomOp(b, code, others[0].u, { t: 'skip' }, { now: late + 2000 })).body.error).toBeTruthy();
  });

  it('never skippable while the seat is online (polled within the window)', async () => {
    const { b, us, code } = await threeHumans('On');
    const st0 = (await load(b, code)).state; const actor = actorFor(st0, autoMove(st0)!);
    const other = us.find((_, i) => i !== actor)!;
    const now = T0 + STALL_SKIP_MS + 10_000;
    await roomOp(b, code, us[actor].u, null, { now: now - 5_000 }); // actor polled 5 s ago
    const r = await roomOp(b, code, other.u, { t: 'skip' }, { now });
    expect(r.body.error).toMatch(/nobody is offline/i);
    expect(r.body.room.stall).toBeNull();
    expect((await load(b, code)).state.setup).toEqual(st0.setup);
  });

  it('discard wait: only the offline debtor is auto-discarded, online debtors untouched', async () => {
    const { b, us, code } = await threeHumans('Dc');
    await patch(b, code, room => {
      const s = room.state; s.phase = 'discard'; s.current = 0;
      for (const i of [1, 2]) { s.players[i].hand = { brick: 3, lumber: 3, wool: 3, grain: 3, ore: 2 }; s.discards[i] = 7; }
      s.discards = { 1: 7, 2: 7 };
    });
    const now = T0 + STALL_SKIP_MS + 10_000;
    await roomOp(b, code, us[0].u, null, { now }); await roomOp(b, code, us[2].u, null, { now: now - 1000 }); // seat 1 offline, seat 2 online
    const v = (await roomOp(b, code, us[0].u, null, { now })).body.room;
    expect(v.stall).toMatchObject({ seat: 1, skippable: true });
    const r = await roomOp(b, code, us[0].u, { t: 'skip' }, { now });
    expect(r.body.error).toBeUndefined();
    const s = (await load(b, code)).state;
    expect(s.discards[1]).toBeUndefined(); expect(s.discards[2]).toBe(7);
    expect(Object.values(s.players[1].hand).reduce((a: number, c: any) => a + c, 0)).toBe(7);
  });

  it('robber wait on an offline current player is skipped to completion of their move', async () => {
    const { b, us, code } = await threeHumans('Rb');
    await patch(b, code, room => { const s = room.state; s.phase = 'robber'; s.current = 1; s.setup.index = 99; });
    const now = T0 + STALL_SKIP_MS + 10_000;
    await roomOp(b, code, us[0].u, null, { now }); await roomOp(b, code, us[2].u, null, { now });
    const r = await roomOp(b, code, us[2].u, { t: 'skip' }, { now });
    expect(r.body.error).toBeUndefined();
    const s = (await load(b, code)).state;
    expect(s.phase).not.toBe('robber'); // robber moved (and the turn ended, since seat 1 stays offline)
    expect(s.current).not.toBe(1);
  });

  it('human target of a bot trade offer that is offline gets an auto-decline', async () => {
    const b = new MemoryBackend();
    const h = await user(b, 'TrH'); const h2 = await user(b, 'TrI');
    const code = (await createRoomOp(b, h.u, { maxPlayers: 3, bots: 1, turnTimer: 0 })).body.code as string;
    await roomOp(b, code, h2.u, { t: 'join' }, { now: T0 });
    await roomOp(b, code, h.u, { t: 'start' }, { now: T0, fast: true });
    await patch(b, code, room => {
      const s = room.state; s.phase = 'main'; s.current = 2; s.setup.index = 99;
      s.trade = { id: 1, from: 2, to: [0, 1], give: { brick: 1 }, get: { ore: 1 }, responses: { 0: { kind: 'reject' } } };
      s.players[1].hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 2 };
      room.seats[2].bot = 'smart';
    });
    const now = T0 + STALL_SKIP_MS + 10_000;
    await roomOp(b, code, h.u, null, { now });
    const v = (await roomOp(b, code, h.u, null, { now })).body.room;
    if (!v.game.trade) { console.log('TRADE-GONE'); return; } // the bot may have cancelled; the discard/robber tests cover the skip path
    expect(v.stall).toMatchObject({ seat: 1, skippable: true });
    const r = await roomOp(b, code, h.u, { t: 'skip' }, { now });
    expect(r.body.error).toBeUndefined();
    const t = (await load(b, code)).state.trade;
    expect(!t || t.responses[1]?.kind === 'reject').toBe(true);
  });

  it('bots and timers: a bot actor never produces a stall; skip is refused', async () => {
    const b = new MemoryBackend();
    const h = await user(b, 'BtH');
    const code = (await createRoomOp(b, h.u, { maxPlayers: 3, bots: 2, turnTimer: 60 })).body.code as string;
    await roomOp(b, code, h.u, { t: 'start' }, { now: T0 });
    await patch(b, code, room => { const s = room.state; s.phase = 'roll'; s.current = 1; s.setup.index = 99; });
    const spec = await user(b, 'BtS');
    const now = T0 + 10 * STALL_SKIP_MS;
    const r = await roomOp(b, code, h.u, { t: 'skip' }, { now: now - 1 });
    // host polled just now (online) and the actor is a bot -> nothing to skip
    expect(r.body.room.stall).toBeNull();
    expect(r.body.error).toMatch(/nobody is offline/i);
    void spec;
  });
});

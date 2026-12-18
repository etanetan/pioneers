import { describe, it, expect } from 'vitest';
import { MemoryBackend } from '../server/memory-backend';
import { createRoomOp, roomOp } from '../server/room-service';

describe('pre-game map reshuffle vote', () => {
  it('needs every human; new board; blocked after first placement', async () => {
    const b = new MemoryBackend();
    const mk = async (n: string) => { const u = await b.createGuest(n); return u; };
    const h = await mk('H'), g1 = await mk('G1');
    const created = await createRoomOp(b, h, { maxPlayers: 3, vpTarget: 8, bots: 1 } as any);
    const code = created.body.room?.code ?? created.body.code;
    await roomOp(b, code, g1, { t: 'join' });
    expect((await roomOp(b, code, h, { t: 'start' })).body.error).toBeUndefined();
    const view = async (u: any) => (await roomOp(b, code, u, null)).body.room;
    const board0 = JSON.stringify((await view(h)).game.board);
    expect((await view(h)).reshuffle).toEqual({ votes: [], needed: 2 });
    let r = (await roomOp(b, code, h, { t: 'reshuffle' })).body.room;
    expect(r.reshuffle.votes.length).toBe(1);
    expect(JSON.stringify(r.game.board)).toBe(board0);
    r = (await roomOp(b, code, h, { t: 'reshuffle' })).body.room; // toggle off
    expect(r.reshuffle.votes.length).toBe(0);
    await roomOp(b, code, h, { t: 'reshuffle' });
    r = (await roomOp(b, code, g1, { t: 'reshuffle' })).body.room;
    expect(JSON.stringify(r.game.board)).not.toBe(board0);
    expect(r.reshuffle.votes).toEqual([]);
  });
});

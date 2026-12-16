import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { RedisBackend, ROOM_TTL } from '../server/redis-backend';
import { MemoryBackend } from '../server/memory-backend';
import { createRoomOp, roomOp, publicRoomsOp, myRoomsOp } from '../server/room-service';
import { guard, originOk, resetLocalLimits } from '../server/guard';
import { pollDelay } from '../src/lib/api';
import { FakeRedis } from './fake-redis';
// @ts-expect-error plain .mjs config
import nextConfig from '../next.config.mjs';

afterEach(() => vi.unstubAllGlobals());

const req = (headers: Record<string, string> = {}) => new Request('https://pioneers.example/api/x', { method: 'POST', headers });

async function redisSetup() {
  const fr = new FakeRedis(); vi.stubGlobal('fetch', fr.fetch);
  const b = new RedisBackend('http://fake', 'tok');
  return { fr, b };
}

describe('HARD-TTL room expiry + index cleanup (Redis)', () => {
  it('sets room/mine TTLs by status and refreshes them on save', async () => {
    const { fr, b } = await redisSetup();
    const host = await b.createGuest('H'); const g = await b.createGuest('G');
    const code = (await createRoomOp(b, host, { maxPlayers: 2, isPublic: true })).body.code as string;
    expect(fr.ttl.get(`p:room:${code}`)).toBe(ROOM_TTL.lobby);
    expect(fr.ttl.get(`p:mine:${host.id}`)).toBeGreaterThan(0);
    await roomOp(b, code, g, { t: 'join' });
    await roomOp(b, code, host, { t: 'start' });
    expect(fr.ttl.get(`p:room:${code}`)).toBe(ROOM_TTL.playing);
    fr.ttl.set(`p:room:${code}`, 5); // pretend it has nearly expired
    await roomOp(b, code, host, { t: 'chat', text: 'hello' });
    expect(fr.ttl.get(`p:room:${code}`)).toBe(ROOM_TTL.playing); // refreshed by the save
    expect(ROOM_TTL.lobby).toBeLessThan(ROOM_TTL.playing);
    expect(ROOM_TTL.over).toBeLessThan(ROOM_TTL.playing);
  });
  it('lazily drops pub/mine index entries whose room expired', async () => {
    const { fr, b } = await redisSetup();
    const host = await b.createGuest('H');
    const code = (await createRoomOp(b, host, { maxPlayers: 3, isPublic: true })).body.code as string;
    const keep = (await createRoomOp(b, host, { maxPlayers: 3, isPublic: true })).body.code as string;
    expect((await publicRoomsOp(b)).body.rooms.length).toBe(2);
    fr.expire(`p:room:${code}`); // TTL elapsed
    expect((await publicRoomsOp(b)).body.rooms.map((r: any) => r.code)).toEqual([keep]);
    expect([...fr.kv.get('p:pub')]).toEqual([keep]);
    expect((await myRoomsOp(b, host)).body.rooms.map((r: any) => r.code)).toEqual([keep]);
    expect([...fr.kv.get(`p:mine:${host.id}`)]).toEqual([keep]);
  });
  it('memory backend prunes dead index entries too', async () => {
    const b = new MemoryBackend(); const host = await b.createGuest('Mh');
    const code = (await createRoomOp(b, host, { maxPlayers: 3, isPublic: true })).body.code as string;
    await b.deleteRoom(code);
    expect(await b.listPublic()).toEqual([]);
  });
});

describe('HARD-RL rate limiting', () => {
  beforeEach(() => resetLocalLimits());
  it('Redis hit() is INCR + EXPIRE NX (window starts at first hit)', async () => {
    const { fr, b } = await redisSetup();
    expect(await b.hit('t', 60)).toBe(1); expect(await b.hit('t', 60)).toBe(2);
    expect(fr.ttl.get('p:rl:t')).toBe(60);
  });
  it('guard returns 429 + Retry-After after max hits (shared and local)', async () => {
    const b = new MemoryBackend();
    for (const shared of [true, false]) {
      const lim = [{ key: `k${shared}:${Math.random()}`, max: 3, windowSec: 60, shared }];
      for (let i = 0; i < 3; i++) expect(await guard(req(), b, lim)).toBeNull();
      const res = await guard(req(), b, lim);
      expect(res!.status).toBe(429);
      expect(res!.headers.get('retry-after')).toBe('60');
      expect((await res!.json()).error).toMatch(/too many requests/i);
    }
  });
  it('limiter outage fails open', async () => {
    const b = new MemoryBackend(); b.hit = async () => { throw new Error('down'); };
    expect(await guard(req(), b, [{ key: 'x', max: 1, windowSec: 5, shared: true }])).toBeNull();
  });
  it('login route: 11th attempt in the window is 429 and never reaches the password check', async () => {
    const { POST } = await import('../src/app/api/login/route');
    const { NextRequest } = await import('next/server');
    const ip = `9.9.9.${Math.floor(Math.random() * 200)}`;
    const mk = () => new NextRequest('https://pioneers.example/api/login', { method: 'POST', headers: { 'x-forwarded-for': ip, 'content-type': 'application/json' }, body: JSON.stringify({ username: 'nobody' + Math.random().toString(36).slice(2, 8), password: 'wrongpw' }) });
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await POST(mk())).status);
    expect(codes.slice(0, 10).every(c => c === 401)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
  });
});

describe('HARD-CSRF origin check', () => {
  it('accepts same-origin / no-header, rejects cross-site', () => {
    const h = { host: 'pioneers.example' };
    expect(originOk(req({ ...h, origin: 'https://pioneers.example', 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(originOk(req(h))).toBe(true); // curl / scripts
    expect(originOk(req({ ...h, origin: 'https://evil.example' }))).toBe(false);
    expect(originOk(req({ ...h, origin: 'null' }))).toBe(false);
    expect(originOk(req({ ...h, 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(originOk(req({ ...h, 'sec-fetch-site': 'same-site' }))).toBe(false);
    expect(originOk(req({ ...h, origin: 'https://pioneers.example', 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(originOk(req({ host: 'localhost:3103', origin: 'http://localhost:3000' }))).toBe(true);
    expect(originOk(req({ host: '127.0.0.1:3103', origin: 'http://localhost:3103' }))).toBe(true);
    expect(originOk(req({ host: 'pioneers.example', origin: 'http://localhost:3000' }))).toBe(false);
    expect(originOk(req({ host: 'pioneers.example', 'x-forwarded-host': 'real.example', origin: 'https://real.example' }))).toBe(true);
  });
  it('mutating routes answer 403 for a cross-site POST', async () => {
    const { NextRequest } = await import('next/server');
    const mods: Record<string, any> = {
      guest: await import('../src/app/api/guest/route'), register: await import('../src/app/api/register/route'),
      login: await import('../src/app/api/login/route'), logout: await import('../src/app/api/logout/route'),
      rooms: await import('../src/app/api/rooms/route'), 'room/ABCDEF': await import('../src/app/api/room/[code]/route'),
    };
    for (const [path, mod] of Object.entries(mods)) {
      const r = new NextRequest(`https://pioneers.example/api/${path}`, { method: 'POST', headers: { origin: 'https://evil.example', 'x-forwarded-for': '7.7.7.7', 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x', t: 'chat' }) });
      const res = await mod.POST(r, { params: Promise.resolve({ code: 'ABCDEF' }) });
      expect([path, res.status]).toEqual([path, 403]);
    }
  });
});

describe('HARD-IDEM idempotent POSTs', () => {
  it('a repeated request id is applied once (memory + redis)', async () => {
    const { b: rb } = await redisSetup();
    for (const b of [new MemoryBackend(), rb]) {
      const host = await b.createGuest('Hi'); const g = await b.createGuest('Gi');
      const code = (await createRoomOp(b, host, { maxPlayers: 2 })).body.code as string;
      await roomOp(b, code, g, { t: 'join' });
      const rid = 'rid-' + Math.random().toString(36).slice(2, 12);
      const a = await roomOp(b, code, host, { t: 'chat', text: 'once', rid });
      const c = await roomOp(b, code, host, { t: 'chat', text: 'once', rid });
      expect(a.body.dup).toBeUndefined(); expect(c.body.dup).toBe(true);
      const msgs = (await roomOp(b, code, host, null)).body.room.chat.filter((m: any) => m.text === 'once');
      expect(msgs.length).toBe(1);
      // without a rid there is no dedupe
      await roomOp(b, code, host, { t: 'chat', text: 'twice' }); await roomOp(b, code, host, { t: 'chat', text: 'twice' });
      expect((await roomOp(b, code, host, null)).body.room.chat.filter((m: any) => m.text === 'twice').length).toBe(2);
    }
  });
});

describe('HARD-POLL lock-free polls', () => {
  it('idle polls take no lock; a poll that must advance (expired turn timer) still writes under the lock', async () => {
    const { fr, b } = await redisSetup();
    const host = await b.createGuest('Hb');
    const code = (await createRoomOp(b, host, { maxPlayers: 3, bots: 1, botLevel: 'greedy', turnTimer: 10 })).body.code as string;
    const t0 = 1_800_000_000_000;
    const first = await roomOp(b, code, host, null, { now: t0 });
    fr.reset();
    const idle = await roomOp(b, code, host, null, { clientV: first.body.v, clientP: first.body.p, now: t0 + 700 });
    expect(idle.body.unchanged).toBe(true);
    expect(fr.log.map(l => l[0])).toEqual(['GET', 'HGETALL']);
    await roomOp(b, code, host, { t: 'settings', settings: { maxPlayers: 2 } }, { now: t0 + 800 });
    const st = await roomOp(b, code, host, { t: 'start' }, { now: t0 + 900 });
    expect(st.body.error).toBeUndefined();
    // the timer auto-plays via polls once the deadline passes: that write must persist (version bump) under the lock
    const v = st.body.v; let bumped = false;
    for (let i = 1; i <= 40 && !bumped; i++) {
      fr.reset();
      const r = await roomOp(b, code, host, null, { clientV: v, clientP: st.body.p, now: t0 + 900 + i * 3000 });
      if (r.body.v !== v) { bumped = true; expect(fr.log.some(l => l[0] === 'SET' && l[1] === `p:lock:${code}`)).toBe(true); }
    }
    expect(bumped).toBe(true);
  });
});

describe('HARD-POLL adaptive client interval', () => {
  const room = (o: any) => ({ status: 'playing', mySeat: 0, botDue: null, deadline: null, game: { phase: 'main', current: 0, trade: null }, ...o }) as any;
  it('fast on my turn / bots / timer, slow when idle', () => {
    expect(pollDelay(null)).toBe(700);
    expect(pollDelay(room({}))).toBe(700);
    expect(pollDelay(room({ game: { phase: 'main', current: 1, trade: null } }))).toBe(1200);
    expect(pollDelay(room({ game: { phase: 'main', current: 1, trade: {} } }))).toBe(700); // trade offer may need my answer
    expect(pollDelay(room({ game: { phase: 'discard', current: 1, trade: null } }))).toBe(700);
    expect(pollDelay(room({ game: { phase: 'main', current: 1, trade: null }, botDue: 5 }))).toBe(700);
    expect(pollDelay(room({ game: { phase: 'main', current: 1, trade: null }, deadline: 5 }))).toBe(700);
    expect(pollDelay(room({ mySeat: null }))).toBe(2000);
    expect(pollDelay(room({ status: 'lobby' }))).toBe(1500);
    expect(pollDelay(room({ status: 'over' }))).toBe(3000);
  });
});

describe('HARD-HDR security headers', () => {
  it('next.config serves CSP, nosniff, frame deny, referrer policy', async () => {
    const [{ headers }] = await (nextConfig as any).headers();
    const m = Object.fromEntries(headers.map((h: any) => [h.key, h.value]));
    expect(m['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(m['Content-Security-Policy']).toContain("default-src 'self'");
    expect(m['X-Content-Type-Options']).toBe('nosniff');
    expect(m['X-Frame-Options']).toBe('DENY');
    expect(m['Referrer-Policy']).toBeTruthy();
  });
});

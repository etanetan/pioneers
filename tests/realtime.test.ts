import { describe, expect, it, vi } from 'vitest';
import { pollDelay, PUSH_IDLE_MS } from '../src/lib/api';
import { publishRoom, realtimeEnabled, roomTokenRequest } from '../server/realtime';
import { GET as tokenGET } from '../src/app/api/ably-token/route';
import { NextRequest } from 'next/server';

const room = (o: any) => ({ status: 'playing', mySeat: 0, game: { phase: 'main', current: 1, trade: null }, botDue: null, deadline: null, ...o }) as any;

describe('push-aware polling', () => {
  it('idle rooms heartbeat slowly only while the push channel is live, and stay under the 15s presence window', () => {
    expect(PUSH_IDLE_MS).toBeLessThan(15000);
    expect(pollDelay(room({}), true)).toBe(PUSH_IDLE_MS);
    expect(pollDelay(room({ status: 'lobby' }), true)).toBe(PUSH_IDLE_MS);
    expect(pollDelay(room({ mySeat: null }), true)).toBe(PUSH_IDLE_MS);
    expect(pollDelay(room({}), false)).toBe(1200); // no push: unchanged behaviour
  });
  it('bots and turn timers still need fast polls (the server only advances them on requests)', () => {
    expect(pollDelay(room({ botDue: 5 }), true)).toBe(700);
    expect(pollDelay(room({ deadline: 5 }), true)).toBe(700);
    expect(pollDelay(null, true)).toBe(700);
  });
});

describe('realtime without ABLY_API_KEY', () => {
  it('is a no-op and the token route answers 503 (clients keep polling)', async () => {
    delete process.env.ABLY_API_KEY;
    expect(realtimeEnabled()).toBe(false);
    await expect(publishRoom('ABC123', 1)).resolves.toBeUndefined();
    expect(await roomTokenRequest('ABC123')).toBeNull();
    const res = await tokenGET(new NextRequest('http://localhost/api/ably-token?code=ABC123'));
    expect(res.status).toBe(503);
    const bad = await tokenGET(new NextRequest('http://localhost/api/ably-token?code=nope'));
    expect(bad.status).toBe(400);
  });
});

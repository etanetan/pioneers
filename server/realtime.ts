import { randomBytes } from 'node:crypto';
import { createHttpClient, type PubSubHttpClient } from '@ably/pubsub-server';

/**
 * Hosted realtime (Ably) is only a "this room changed" wake-up: the server publishes {v} after every room save and
 * subscribed clients fetch the new view from the normal API right away. Game state never travels over Ably, so
 * hidden hands stay private. With no ABLY_API_KEY (local dev, tests) everything here is a no-op and clients just poll.
 */
let rest: PubSubHttpClient | null | undefined;
function client(): PubSubHttpClient | null {
  if (rest === undefined) { const key = process.env.ABLY_API_KEY; rest = key ? createHttpClient({ key }) : null; }
  return rest;
}
export const realtimeEnabled = () => client() !== null;
export const roomChannel = (code: string) => `room:${code}`;

/** Fire-and-wait (capped) so a serverless function is not frozen before the publish leaves. Never throws. */
export async function publishRoom(code: string, v: number): Promise<void> {
  const c = client(); if (!c) return;
  try {
    await Promise.race([c.channels.get(roomChannel(code)).publish('v', { v }), new Promise<void>(r => setTimeout(r, 1500))]);
  } catch (e) { console.error('[realtime] publish failed', e); }
}

/** Subscribe-only token for one room channel. Clients never see the API key. */
export async function roomTokenRequest(code: string): Promise<object | null> {
  const c = client(); if (!c) return null;
  // The device SDK refuses unidentified clients, so every token carries a throwaway clientId.
  return c.auth.createTokenRequest({ clientId: `c-${randomBytes(8).toString('hex')}`, capability: JSON.stringify({ [roomChannel(code)]: ['subscribe'] }), ttl: 60 * 60 * 1000 });
}

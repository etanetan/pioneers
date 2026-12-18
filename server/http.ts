import { NextRequest, NextResponse } from 'next/server';
import type { Backend } from './backend';
import { publicUser } from './backend';
import type { User } from './store';
import { RedisBackend } from './redis-backend';
import { MemoryBackend } from './memory-backend';

let cached: Backend | null = null;

/** Upstash Redis when KV_REST_API_URL/TOKEN are set (Vercel only; prod creds live in .env.prod, which Next does not auto-load, so local dev/tests use memory); in-memory fallback otherwise. */
export function getBackend(): Backend {
  if (cached) return cached;
  const url = process.env.KV_REST_API_URL, token = process.env.KV_REST_API_TOKEN;
  cached = url && token ? new RedisBackend(url, token) : new MemoryBackend();
  return cached;
}

export async function userFrom(req: NextRequest, backend: Backend = getBackend()): Promise<User | null> {
  try {
    const token = req.cookies.get('pid')?.value;
    return token ? await backend.sessionUser(token) : null;
  } catch { return null; }
}

export const jsonRes = (body: unknown, status = 200) => NextResponse.json(body, { status });

export function setSession(res: NextResponse, token: string) {
  res.cookies.set('pid', token, { httpOnly: true, path: '/', sameSite: 'lax', maxAge: 60 * 60 * 24 * 90, secure: process.env.NODE_ENV === 'production' });
}
export function clearSession(res: NextResponse) {
  res.cookies.set('pid', '', { httpOnly: true, path: '/', sameSite: 'lax', maxAge: 0 });
}

export async function readJson(req: Request): Promise<any> {
  try { const b = (await req.text()).slice(0, 20000); return b ? JSON.parse(b) : {}; } catch { return {}; }
}

export function fail(e: unknown) {
  console.error('[api]', e);
  return NextResponse.json({ error: 'Server error, try again' }, { status: 500 });
}

export { publicUser };

import { NextResponse } from 'next/server';
import type { Backend } from './backend';

/** Client address as seen behind Vercel's proxy (x-forwarded-for is set/overwritten by the edge). */
export function clientIp(req: Request): string {
  const h = req.headers;
  const xff = h.get('x-forwarded-for')?.split(',')[0]?.trim();
  return (xff || h.get('x-real-ip') || 'local').slice(0, 64);
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
const hostname = (h: string) => h.replace(/:\d+$/, '');

/**
 * CSRF guard for mutating routes. Browsers always send Origin on cross-origin POSTs and Sec-Fetch-Site on modern engines;
 * either one pointing elsewhere is rejected. Requests with neither header (curl, scripts) are not a CSRF vector and pass.
 * localhost/127.0.0.1 origins are accepted against any localhost host (dev servers on different ports).
 */
export function originOk(req: Request): boolean {
  const sfs = req.headers.get('sec-fetch-site');
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') return false;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  let o: URL;
  try { o = new URL(origin); } catch { return false; }
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '';
  if (o.host === host) return true;
  return LOCAL.test(o.hostname) && LOCAL.test(hostname(host));
}

// Per-instance counters for the generous limits (polls, in-game POSTs): zero Redis commands, best effort across lambdas.
const local = new Map<string, { n: number; until: number }>();
function localHit(key: string, windowSec: number): number {
  const now = Date.now(); let h = local.get(key);
  if (!h || h.until <= now) {
    if (local.size > 5000) for (const [k, v] of local) if (v.until <= now) local.delete(k);
    local.set(key, h = { n: 0, until: now + windowSec * 1000 });
  }
  return ++h.n;
}
export function resetLocalLimits() { local.clear(); }

export function tooMany(retryAfter: number): NextResponse {
  const res = NextResponse.json({ error: `Too many requests. Please wait ${retryAfter}s and try again.`, retryAfter, limited: true }, { status: 429 });
  res.headers.set('Retry-After', String(retryAfter));
  return res;
}

export interface Limit { key: string; max: number; windowSec: number; shared?: boolean }

/** Origin check (when `mutating`) + rate limits. Returns an error response to send, or null to proceed. `shared` limits use Redis (INCR+EXPIRE NX); the rest are per-instance. */
export async function guard(req: Request, backend: Backend, limits: Limit[], mutating = false): Promise<NextResponse | null> {
  if (mutating && !originOk(req)) return NextResponse.json({ error: 'Cross-site request blocked' }, { status: 403 });
  for (const l of limits) {
    let n = 0;
    try { n = l.shared ? await backend.hit(l.key, l.windowSec) : localHit(l.key, l.windowSec); } catch { n = 0; } // limiter outage must not take the game down
    if (n > l.max) return tooMany(l.windowSec);
  }
  return null;
}

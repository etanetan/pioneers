import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes } from '@/../server/http';
import { roomTokenRequest } from '@/../server/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/ably-token?code=ABC123 -> Ably token request that can only SUBSCRIBE to room:ABC123 (503 = realtime off, client keeps polling).
export async function GET(req: NextRequest) {
  try {
    const code = String(req.nextUrl.searchParams.get('code') ?? '').toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) return jsonRes({ error: 'Bad game code' }, 400);
    const blocked = await guard(req, getBackend(), [{ key: `ably:${clientIp(req)}`, max: 60, windowSec: 60 }]);
    if (blocked) return blocked;
    const t = await roomTokenRequest(code);
    return t ? jsonRes(t) : jsonRes({ error: 'Realtime off' }, 503);
  } catch (e) { return fail(e); }
}

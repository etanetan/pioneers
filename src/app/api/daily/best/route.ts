import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, userFrom } from '@/../server/http';
import { dailyBestOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// GET /api/daily/best?code=ABC123 -> a strong dice-blind line from your daily start (only after you finished that game)
export async function GET(req: NextRequest) {
  try {
    const backend = getBackend();
    const blocked = await guard(req, backend, [{ key: `dailybest:${clientIp(req)}`, max: 20, windowSec: 60 }]);
    if (blocked) return blocked;
    const me = await userFrom(req, backend);
    if (!me) return jsonRes({ error: 'Sign in or pick a name first' }, 401);
    const r = await dailyBestOp(backend, me, req.nextUrl.searchParams.get('code') ?? '');
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

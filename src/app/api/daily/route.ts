import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, userFrom } from '@/../server/http';
import { dailyBoardOp, dailyOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const backend = getBackend();
    const csrf = await guard(req, backend, [], true);
    if (csrf) return csrf;
    const me = await userFrom(req, backend);
    if (!me) return jsonRes({ error: 'Sign in or pick a name first' }, 401);
    const blocked = await guard(req, backend, [{ key: `daily:${me.id}`, max: 20, windowSec: 600, shared: true }], true);
    if (blocked) return blocked;
    const r = await dailyOp(backend, me);
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

export async function GET(req: NextRequest) {
  try {
    const backend = getBackend();
    const blocked = await guard(req, backend, [{ key: `dailyboard:${clientIp(req)}`, max: 120, windowSec: 60 }]);
    if (blocked) return blocked;
    const me = await userFrom(req, backend);
    const r = await dailyBoardOp(backend, me, req.nextUrl.searchParams.get('date'));
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

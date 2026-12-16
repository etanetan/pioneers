import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, readJson, userFrom } from '@/../server/http';
import { createRoomOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const backend = getBackend();
    const csrf = await guard(req, backend, [], true);
    if (csrf) return csrf;
    const me = await userFrom(req, backend);
    if (!me) return jsonRes({ error: 'Sign in or pick a name first' }, 401);
    const blocked = await guard(req, backend, [{ key: `create:${me.id}`, max: 20, windowSec: 600, shared: true }], true);
    if (blocked) return blocked;
    const r = await createRoomOp(backend, me, await readJson(req));
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

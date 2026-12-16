import type { NextRequest } from 'next/server';
import { fail, getBackend, jsonRes, readJson, userFrom } from '@/../server/http';
import { createRoomOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const backend = getBackend();
    const me = await userFrom(req, backend);
    if (!me) return jsonRes({ error: 'Sign in or pick a name first' }, 401);
    const r = await createRoomOp(backend, me, await readJson(req));
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

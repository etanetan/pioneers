import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, userFrom } from '@/../server/http';
import { myRoomsOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const backend = getBackend();
    const blocked = await guard(req, backend, [{ key: `mine:${clientIp(req)}`, max: 120, windowSec: 60 }]);
    if (blocked) return blocked;
    const me = await userFrom(req, backend);
    if (!me) return jsonRes({ rooms: [] });
    const r = await myRoomsOp(backend, me);
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

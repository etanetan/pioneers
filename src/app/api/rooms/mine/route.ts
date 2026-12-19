import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, legacyCached, userFrom } from '@/../server/http';
import { myRoomsOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const backend = getBackend();
    const blocked = await guard(req, backend, [{ key: `mine:${clientIp(req)}`, max: 120, windowSec: 60 }]);
    if (blocked) return blocked;
    const r = await legacyCached(req, 'mine', async () => {
      const me = await userFrom(req, backend);
      if (!me) return { body: { rooms: [] }, status: 200 };
      const x = await myRoomsOp(backend, me);
      return { body: x.body, status: x.status };
    });
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

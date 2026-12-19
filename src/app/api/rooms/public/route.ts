import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, legacyCached } from '@/../server/http';
import { publicRoomsOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const blocked = await guard(req, getBackend(), [{ key: `pub:${clientIp(req)}`, max: 120, windowSec: 60 }]);
    if (blocked) return blocked;
    const r = await legacyCached(req, 'pub', async () => { const x = await publicRoomsOp(getBackend()); return { body: x.body, status: x.status }; });
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

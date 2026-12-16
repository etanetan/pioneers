import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes } from '@/../server/http';
import { publicRoomsOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const blocked = await guard(req, getBackend(), [{ key: `pub:${clientIp(req)}`, max: 120, windowSec: 60 }]);
    if (blocked) return blocked;
    const r = await publicRoomsOp(getBackend());
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

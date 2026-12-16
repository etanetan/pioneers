import { fail, getBackend, jsonRes } from '@/../server/http';
import { publicRoomsOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const r = await publicRoomsOp(getBackend());
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

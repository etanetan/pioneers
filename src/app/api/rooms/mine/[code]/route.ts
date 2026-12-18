import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, userFrom } from '@/../server/http';
import { hideMyRoomOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// DELETE /api/rooms/mine/[code] -> hides the room from MY "your games" list only (the room itself is untouched).
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const backend = getBackend();
    const csrf = await guard(req, backend, [], true);
    if (csrf) return csrf;
    const me = await userFrom(req, backend);
    if (!me) return jsonRes({ error: 'Sign in or pick a name first' }, 401);
    const blocked = await guard(req, backend, [{ key: `mine-rm:${clientIp(req)}`, max: 60, windowSec: 60 }], true);
    if (blocked) return blocked;
    const r = await hideMyRoomOp(backend, me, code);
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

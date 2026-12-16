import type { NextRequest } from 'next/server';
import { fail, getBackend, jsonRes } from '@/../server/http';
import { replayOp } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/room/[code]/replay -> {replay, seats, winner}; 403 until the game is over.
export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const r = await replayOp(getBackend(), code);
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

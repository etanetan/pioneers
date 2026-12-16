import type { NextRequest } from 'next/server';
import { fail, getBackend, jsonRes, readJson, userFrom } from '@/../server/http';
import { roomOp, type RoomMsg } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/room/[code]?v=<roomVersion>&p=<presence>  -> latest view (or {unchanged:true}); also advances timers/bots.
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const backend = getBackend();
    const me = await userFrom(req, backend);
    const sp = req.nextUrl.searchParams;
    const vRaw = sp.get('v'); const p = sp.get('p') ?? undefined;
    const clientV = vRaw !== null && vRaw !== '' ? Number(vRaw) : undefined;
    const r = await roomOp(backend, code, me, null, { clientV, clientP: p });
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

// POST /api/room/[code] {t:'action'|'chat'|'start'|'settings'|'join'|'leave', ...} -> {v, p, room, error?}
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const backend = getBackend();
    const me = await userFrom(req, backend);
    const body = await readJson(req);
    const t = String(body?.t ?? '');
    if (!['action', 'chat', 'start', 'settings', 'join', 'rejoin', 'rematch', 'leave'].includes(t)) return jsonRes({ error: 'Unknown message' }, 400);
    if (['action', 'chat', 'start', 'settings', 'join', 'rejoin', 'rematch'].includes(t) && !me) return jsonRes({ error: 'Sign in or pick a name first' }, 401);
    const r = await roomOp(backend, code, me, body as RoomMsg);
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

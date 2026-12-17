import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, readJson, userFrom } from '@/../server/http';
import { roomOp, type RoomMsg } from '@/../server/room-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/room/[code]?v=<roomVersion>&p=<presence>  -> latest view (or {unchanged:true}); also advances timers/bots.
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const backend = getBackend();
    const blocked = await guard(req, backend, [{ key: `poll:${clientIp(req)}:${code}`, max: 900, windowSec: 60 }]);
    if (blocked) return blocked;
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
    const csrf = await guard(req, backend, [], true);
    if (csrf) return csrf;
    const me = await userFrom(req, backend);
    const blocked = await guard(req, backend, [{ key: `rpost:${me ? 'u' + me.id : clientIp(req)}`, max: 180, windowSec: 60 }], true);
    if (blocked) return blocked;
    const body = await readJson(req);
    const t = String(body?.t ?? '');
    if (!['action', 'chat', 'start', 'settings', 'join', 'rejoin', 'rematch', 'skip', 'leave'].includes(t)) return jsonRes({ error: 'Unknown message' }, 400);
    if (['action', 'chat', 'start', 'settings', 'join', 'rejoin', 'rematch', 'skip'].includes(t) && !me) return jsonRes({ error: 'Sign in or pick a name first' }, 401);
    const r = await roomOp(backend, code, me, body as RoomMsg);
    return jsonRes(r.body, r.status);
  } catch (e) { return fail(e); }
}

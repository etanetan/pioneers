import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, publicUser, readJson, setSession } from '@/../server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const backend = getBackend();
    const blocked = await guard(req, backend, [{ key: `register:${clientIp(req)}`, max: 8, windowSec: 600, shared: true }], true);
    if (blocked) return blocked;
    const b = await readJson(req);
    const r = await backend.register(String(b.username ?? ''), String(b.password ?? ''));
    if (typeof r === 'string') return jsonRes({ error: r }, 400);
    const res = jsonRes({ user: publicUser(r) });
    setSession(res, await backend.newSession(r));
    return res;
  } catch (e) { return fail(e); }
}

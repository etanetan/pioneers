import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, publicUser, readJson, setSession } from '@/../server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const backend = getBackend();
    const blocked = await guard(req, backend, [{ key: `guest:${clientIp(req)}`, max: 15, windowSec: 600, shared: true }], true);
    if (blocked) return blocked;
    const name = String((await readJson(req)).name ?? '').trim().slice(0, 20);
    if (!name) return jsonRes({ error: 'Enter a name' }, 400);
    const u = await backend.createGuest(name);
    const res = jsonRes({ user: publicUser(u) });
    setSession(res, await backend.newSession(u));
    return res;
  } catch (e) { return fail(e); }
}

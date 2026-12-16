import type { NextRequest } from 'next/server';
import { guard, clientIp } from '@/../server/guard';
import { fail, getBackend, jsonRes, publicUser, readJson, setSession } from '@/../server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const backend = getBackend();
    const b = await readJson(req);
    // brute-force limits: per IP, and per username (so a botnet can't hammer one account)
    const uname = String(b.username ?? '').toLowerCase().slice(0, 40);
    const blocked = await guard(req, backend, [
      { key: `login:ip:${clientIp(req)}`, max: 10, windowSec: 300, shared: true },
      { key: `login:u:${uname}`, max: 8, windowSec: 900, shared: true },
    ], true);
    if (blocked) return blocked;
    const u = await backend.login(String(b.username ?? ''), String(b.password ?? ''));
    if (!u) return jsonRes({ error: 'Wrong username or password' }, 401);
    const res = jsonRes({ user: publicUser(u) });
    setSession(res, await backend.newSession(u));
    return res;
  } catch (e) { return fail(e); }
}

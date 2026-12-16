import type { NextRequest } from 'next/server';
import { fail, getBackend, jsonRes, publicUser, readJson, setSession } from '@/../server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const backend = getBackend();
    const b = await readJson(req);
    const u = await backend.login(String(b.username ?? ''), String(b.password ?? ''));
    if (!u) return jsonRes({ error: 'Wrong username or password' }, 401);
    const res = jsonRes({ user: publicUser(u) });
    setSession(res, await backend.newSession(u));
    return res;
  } catch (e) { return fail(e); }
}

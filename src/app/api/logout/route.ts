import type { NextRequest } from 'next/server';
import { clearSession, fail, getBackend, jsonRes } from '@/../server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get('pid')?.value;
    if (token) await getBackend().endSession(token);
    const res = jsonRes({});
    clearSession(res);
    return res;
  } catch (e) { return fail(e); }
}

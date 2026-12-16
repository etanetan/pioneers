import type { NextRequest } from 'next/server';
import { fail, getBackend, jsonRes, publicUser, userFrom } from '@/../server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const backend = getBackend();
    const sess = await userFrom(req, backend);
    // Sessions only cache identity; stats (games/wins) come from the user record.
    const user = sess ? (await backend.user(sess.id)) ?? sess : null;
    return jsonRes({ user: user && publicUser(user) });
  } catch (e) { return fail(e); }
}

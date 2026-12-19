import { beforeEach, describe, expect, it } from 'vitest';
import { LEGACY_TTL_MS, legacyCached, resetLegacyCache } from '../server/http';

const req = (h: Record<string, string> = {}) => new Request('http://x/api/rooms/mine', { headers: h });
describe('legacyCached (old Home tabs must not hit Redis every 4s)', () => {
  beforeEach(() => resetLegacyCache());
  it('current clients (x-pv: 2) always run live', async () => {
    let n = 0; const run = async () => ({ body: { n: ++n }, status: 200 });
    await legacyCached(req({ 'x-pv': '2' }), 'mine', run); await legacyCached(req({ 'x-pv': '2' }), 'mine', run);
    expect(n).toBe(2);
  });
  it('old clients get the cached answer for 60s, per session, then refresh', async () => {
    let n = 0; const run = async () => ({ body: { n: ++n }, status: 200 });
    const a = req({ cookie: 'pid=aaa' }), b = req({ cookie: 'pid=bbb' });
    const t = 1_000_000;
    await legacyCached(a, 'mine', run, t); await legacyCached(a, 'mine', run, t + 4000); await legacyCached(a, 'mine', run, t + 56000);
    expect(n).toBe(1);
    await legacyCached(b, 'mine', run, t + 4000); expect(n).toBe(2); // other user: own entry
    await legacyCached(a, 'mine', run, t + LEGACY_TTL_MS + 1); expect(n).toBe(3);
  });
  it('does not cache errors', async () => {
    let n = 0; const run = async () => ({ body: { error: 'x' }, status: 500 + (++n * 0) });
    await legacyCached(req({ cookie: 'pid=c' }), 'pub', run, 1); await legacyCached(req({ cookie: 'pid=c' }), 'pub', run, 2);
    expect(n).toBe(2);
  });
});

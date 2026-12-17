// Minimal in-memory emulation of the Upstash REST /pipeline endpoint, with a command log and TTL bookkeeping.
export class FakeRedis {
  kv = new Map<string, any>(); ttl = new Map<string, number>(); // ttl in seconds as last set (PX converted)
  log: string[][] = []; http = 0;
  private del(k: string) { this.kv.delete(k); this.ttl.delete(k); }
  run(c: (string | number)[]): any {
    const [op, k, ...a] = c.map(String); this.log.push([op, k]);
    switch (op.toUpperCase()) {
      case 'GET': return this.kv.get(k) ?? null;
      case 'SET': {
        const nx = a.includes('NX'); if (nx && this.kv.has(k)) return null;
        this.kv.set(k, a[0]); this.ttl.delete(k);
        const ex = a.indexOf('EX'), px = a.indexOf('PX');
        if (ex >= 0) this.ttl.set(k, Number(a[ex + 1])); if (px >= 0) this.ttl.set(k, Number(a[px + 1]) / 1000);
        return 'OK';
      }
      case 'DEL': { const had = this.kv.has(k); this.del(k); return had ? 1 : 0; }
      case 'INCR': { const n = Number(this.kv.get(k) ?? 0) + 1; this.kv.set(k, String(n)); return n; }
      case 'EXPIRE': { if (!this.kv.has(k)) return 0; if (a[1] === 'NX' && this.ttl.has(k)) return 0; this.ttl.set(k, Number(a[0])); return 1; }
      case 'TTL': return this.kv.has(k) ? (this.ttl.get(k) ?? -1) : -2;
      case 'HSET': { const h = this.kv.get(k) ?? {}; h[a[0]] = a[1]; this.kv.set(k, h); return 1; }
      case 'HSETNX': { const h = this.kv.get(k) ?? {}; if (a[0] in h) return 0; h[a[0]] = a[1]; this.kv.set(k, h); return 1; }
      case 'HGETALL': { const h = this.kv.get(k) ?? {}; return Object.entries(h).flat(); }
      case 'SADD': { const s: Set<string> = this.kv.get(k) ?? new Set(); s.add(a[0]); this.kv.set(k, s); return 1; }
      case 'SREM': { const s: Set<string> = this.kv.get(k); s?.delete(a[0]); if (s && !s.size) this.del(k); return 1; }
      case 'SMEMBERS': return [...(this.kv.get(k) ?? [])];
      default: throw new Error('FakeRedis: unsupported ' + op);
    }
  }
  /** Simulate key expiry (tests): drop a key as if its TTL elapsed. */
  expire(k: string) { this.del(k); }
  fetch = async (_url: any, init: any) => {
    this.http++;
    const cmds = JSON.parse(init.body);
    const out = cmds.map((c: any) => { try { return { result: this.run(c) }; } catch (e: any) { return { error: e.message }; } });
    return new Response(JSON.stringify(out), { status: 200 });
  };
  reset() { this.log = []; this.http = 0; }
  get cmds() { return this.log.length; }
}

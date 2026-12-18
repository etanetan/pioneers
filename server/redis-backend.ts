import type { Backend, DailyScore } from './backend';
import { hashPassword, newToken, verifyPassword } from './backend';
import type { User } from './store';

/** Tiny Upstash Redis REST client (no SDK): POST /pipeline with an array of commands. */
export class RedisRest {
  constructor(private url: string, private token: string) {
    this.url = url.replace(/\/+$/, '');
  }
  async pipeline(cmds: (string | number)[][]): Promise<any[]> {
    const res = await fetch(`${this.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(cmds),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`redis ${res.status}`);
    const out = (await res.json()) as any[];
    if (!Array.isArray(out)) throw new Error('redis bad response');
    return out.map(x => { if (x && x.error) throw new Error(String(x.error)); return x?.result ?? null; });
  }
  async cmd(...args: (string | number)[]): Promise<any> { return (await this.pipeline([args]))[0]; }
}

const SESSION_TTL = 60 * 60 * 24 * 90; // 90 days
const SEEN_TTL = 300;
/** Room expiry (seconds), refreshed on every save. Idle lobbies and finished games go away sooner than active games. */
export const ROOM_TTL = { lobby: 60 * 60 * 12, playing: 60 * 60 * 24 * 7, over: 60 * 60 * 24 } as const;
const MINE_TTL = 60 * 60 * 24 * 30;
const IDEM_TTL = 120;

export class RedisBackend implements Backend {
  private r: RedisRest;
  constructor(url: string, token: string) { this.r = new RedisRest(url, token); }

  private async nextId(): Promise<number> { return Number(await this.r.cmd('INCR', 'p:uid')) || 0; }
  private async putUser(u: User) { await this.r.cmd('SET', `p:user:${u.id}`, JSON.stringify(u)); }

  async createGuest(name: string): Promise<User> {
    const id = await this.nextId();
    const u: User = { id, name, isGuest: true, games: 0, wins: 0 };
    await this.putUser(u);
    return u;
  }
  async register(username: string, password: string): Promise<User | string> {
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return 'Username must be 3-20 letters, digits or _';
    if (password.length < 6) return 'Password must be at least 6 characters';
    const unameKey = `p:uname:${username.toLowerCase()}`;
    if (await this.r.cmd('GET', unameKey)) return 'Username taken';
    const id = await this.nextId();
    const u: User = { id, name: username, isGuest: false, games: 0, wins: 0 };
    // SET NX makes the unique-username check atomic against a concurrent signup.
    const claim = await this.r.cmd('SET', unameKey, String(id), 'NX');
    if (claim !== 'OK') return 'Username taken';
    await this.r.pipeline([['SET', `p:user:${id}`, JSON.stringify(u)], ['SET', `p:pass:${id}`, hashPassword(password)]]);
    return u;
  }
  async login(username: string, password: string): Promise<User | null> {
    const idRaw = await this.r.cmd('GET', `p:uname:${username.toLowerCase()}`);
    if (!idRaw) return null;
    const id = Number(idRaw);
    const [uJson, hash] = await this.r.pipeline([['GET', `p:user:${id}`], ['GET', `p:pass:${id}`]]);
    if (!uJson || !hash || !verifyPassword(password, String(hash))) return null;
    const u = JSON.parse(String(uJson)) as User;
    return u.isGuest ? null : u;
  }
  async user(id: number): Promise<User | null> {
    const j = await this.r.cmd('GET', `p:user:${id}`);
    return j ? (JSON.parse(String(j)) as User) : null;
  }
  async newSession(u: User): Promise<string> {
    const token = newToken();
    await this.r.cmd('SET', `p:sess:${token}`, JSON.stringify(u), 'EX', SESSION_TTL);
    return token;
  }
  async sessionUser(token: string | undefined): Promise<User | null> {
    if (!token) return null;
    const j = await this.r.cmd('GET', `p:sess:${token}`);
    if (!j) return null;
    try { return JSON.parse(String(j)) as User; } catch { return null; }
  }
  async endSession(token: string): Promise<void> { await this.r.cmd('DEL', `p:sess:${token}`); }
  async recordResult(userId: number, won: boolean): Promise<void> {
    if (userId <= 0) return;
    const u = await this.user(userId);
    if (!u || u.isGuest) return;
    u.games += 1; u.wins += won ? 1 : 0;
    await this.putUser(u);
  }

  async submitDailyScore(date: string, s: DailyScore): Promise<boolean> {
    const key = `p:daily:${date}`;
    const [added] = await this.r.pipeline([['HSETNX', key, String(s.userId), JSON.stringify(s)], ['EXPIRE', key, 45 * 86400]]);
    return Number(added) === 1;
  }
  async dailyScores(date: string): Promise<DailyScore[]> {
    const flat = ((await this.r.cmd('HGETALL', `p:daily:${date}`)) as string[] | null) ?? [];
    const out: DailyScore[] = [];
    for (let i = 1; i < flat.length; i += 2) { try { out.push(JSON.parse(flat[i])); } catch { /* skip */ } }
    return out;
  }

  async getRoomWithSeen(code: string): Promise<{ json: string | null; seen: Record<number, number> }> {
    const [json, flat] = await this.r.pipeline([['GET', `p:room:${code}`], ['HGETALL', `p:seen:${code}`]]);
    const seen: Record<number, number> = {};
    if (Array.isArray(flat)) for (let i = 0; i + 1 < flat.length; i += 2) seen[Number(flat[i])] = Number(flat[i + 1]);
    return { json: json ? String(json) : null, seen };
  }
  async saveRoom(code: string, json: string): Promise<void> {
    const cmds: (string | number)[][] = [['SET', `p:room:${code}`, json, 'EX', ROOM_TTL.playing]];
    try {
      const r = JSON.parse(json);
      cmds[0][4] = ROOM_TTL[r.status as keyof typeof ROOM_TTL] ?? ROOM_TTL.playing;
      const open = r.settings?.isPublic && r.status === 'lobby' && r.seats.length + r.settings.bots < r.settings.maxPlayers;
      cmds.push(open ? ['SADD', 'p:pub', code] : ['SREM', 'p:pub', code]);
      const seenIds = new Set<number>();
      for (const s of r.seats ?? []) if (s.userId > 0 && !seenIds.has(s.userId)) { seenIds.add(s.userId); cmds.push(['SADD', `p:mine:${s.userId}`, code], ['EXPIRE', `p:mine:${s.userId}`, MINE_TTL]); }
    } catch { /* malformed room json: still persist it */ }
    await this.r.pipeline(cmds);
  }
  async deleteRoom(code: string): Promise<void> {
    const j = await this.r.cmd('GET', `p:room:${code}`);
    const cmds: (string | number)[][] = [['DEL', `p:room:${code}`], ['SREM', 'p:pub', code], ['DEL', `p:seen:${code}`]];
    try {
      if (j) for (const s of JSON.parse(String(j)).seats ?? []) if (s.userId > 0) cmds.push(['SREM', `p:mine:${s.userId}`, code]);
    } catch { /* ignore */ }
    await this.r.pipeline(cmds);
  }
  /** GET every indexed room in one pipeline; SREM the entries whose room no longer exists. */
  private async listIndex(indexKey: string, hideKey?: string): Promise<string[]> {
    let codes = ((await this.r.cmd('SMEMBERS', indexKey)) as string[]) ?? [];
    if (hideKey && codes.length) { const hid = new Set(((await this.r.cmd('SMEMBERS', hideKey)) as string[]) ?? []); codes = codes.filter(c => !hid.has(c)); }
    if (!codes.length) return [];
    const vals = await this.r.pipeline(codes.map(c => ['GET', `p:room:${c}`]));
    const stale = codes.filter((_, i) => typeof vals[i] !== 'string');
    if (stale.length) await this.r.pipeline(stale.map(c => ['SREM', indexKey, c])).catch(() => {});
    return vals.filter(v => typeof v === 'string') as string[];
  }
  async listPublic(): Promise<string[]> { return this.listIndex('p:pub'); }
  async listMine(userId: number): Promise<string[]> { return this.listIndex(`p:mine:${userId}`, `p:hide:${userId}`); }
  async hideMine(userId: number, code: string): Promise<void> {
    await this.r.pipeline([['SADD', `p:hide:${userId}`, code], ['EXPIRE', `p:hide:${userId}`, MINE_TTL], ['SREM', `p:mine:${userId}`, code]]);
  }
  async hit(key: string, windowSec: number): Promise<number> {
    const [n] = await this.r.pipeline([['INCR', `p:rl:${key}`], ['EXPIRE', `p:rl:${key}`, windowSec, 'NX']]);
    return Number(n) || 0;
  }
  async claimRequest(code: string, rid: string): Promise<boolean> {
    return (await this.r.cmd('SET', `p:idem:${code}:${rid}`, '1', 'NX', 'EX', IDEM_TTL)) === 'OK';
  }
  async publicCodes(): Promise<string[]> { return ((await this.r.cmd('SMEMBERS', 'p:pub')) as string[]) ?? []; }
  async getRooms(codes: string[]): Promise<string[]> {
    if (!codes.length) return [];
    const vals = await this.r.pipeline(codes.map(c => ['GET', `p:room:${c}`]));
    return vals.filter(v => typeof v === 'string') as string[];
  }
  async mineCodes(userId: number): Promise<string[]> { return ((await this.r.cmd('SMEMBERS', `p:mine:${userId}`)) as string[]) ?? []; }
  async touchSeen(code: string, userId: number, at: number): Promise<void> {
    await this.r.pipeline([['HSET', `p:seen:${code}`, String(userId), String(at)], ['EXPIRE', `p:seen:${code}`, SEEN_TTL]]);
  }
  async acquireLock(code: string, ttlMs: number): Promise<boolean> {
    return (await this.r.cmd('SET', `p:lock:${code}`, '1', 'NX', 'PX', ttlMs)) === 'OK';
  }
  async releaseLock(code: string): Promise<void> { await this.r.cmd('DEL', `p:lock:${code}`); }
}

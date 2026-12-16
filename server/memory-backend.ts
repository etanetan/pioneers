import type { Backend } from './backend';
import { hashPassword, newToken, verifyPassword } from './backend';
import type { User } from './store';

interface MemState {
  uid: number;
  users: Map<number, User>;
  passes: Map<number, string>;
  unames: Map<string, number>;
  sessions: Map<string, User>;
  rooms: Map<string, string>;
  seen: Map<string, Record<number, number>>;
  mine: Map<number, Set<string>>;
  pub: Set<string>;
}

const g = globalThis as any;
function state(): MemState {
  if (!g.__pioneersMemory) g.__pioneersMemory = { uid: 0, users: new Map(), passes: new Map(), unames: new Map(), sessions: new Map(), rooms: new Map(), seen: new Map(), mine: new Map(), pub: new Set() } as MemState;
  return g.__pioneersMemory as MemState;
}

/** In-process fallback: local dev without Redis env vars, and unit tests for the API layer. Ephemeral by design. */
export class MemoryBackend implements Backend {
  private s: MemState;
  constructor(st?: MemState) { this.s = st ?? state(); }

  async createGuest(name: string): Promise<User> {
    const id = ++this.s.uid; const u: User = { id, name, isGuest: true, games: 0, wins: 0 };
    this.s.users.set(id, u); return u;
  }
  async register(username: string, password: string): Promise<User | string> {
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return 'Username must be 3-20 letters, digits or _';
    if (password.length < 6) return 'Password must be at least 6 characters';
    const key = username.toLowerCase();
    if (this.s.unames.has(key)) return 'Username taken';
    const id = ++this.s.uid; const u: User = { id, name: username, isGuest: false, games: 0, wins: 0 };
    this.s.unames.set(key, id); this.s.users.set(id, u); this.s.passes.set(id, hashPassword(password));
    return u;
  }
  async login(username: string, password: string): Promise<User | null> {
    const id = this.s.unames.get(username.toLowerCase()); if (!id) return null;
    const u = this.s.users.get(id); const h = this.s.passes.get(id);
    if (!u || !h || u.isGuest || !verifyPassword(password, h)) return null;
    return u;
  }
  async user(id: number): Promise<User | null> { return this.s.users.get(id) ?? null; }
  async newSession(u: User): Promise<string> { const t = newToken(); this.s.sessions.set(t, { ...u }); return t; }
  async sessionUser(token: string | undefined): Promise<User | null> { return (token && this.s.sessions.get(token)) || null; }
  async endSession(token: string): Promise<void> { this.s.sessions.delete(token); }
  async recordResult(userId: number, won: boolean): Promise<void> {
    const u = this.s.users.get(userId); if (!u || u.isGuest) return;
    u.games += 1; if (won) u.wins += 1;
  }

  async getRoomWithSeen(code: string): Promise<{ json: string | null; seen: Record<number, number> }> {
    return { json: this.s.rooms.get(code) ?? null, seen: { ...(this.s.seen.get(code) ?? {}) } };
  }
  async saveRoom(code: string, json: string): Promise<void> {
    this.s.rooms.set(code, json);
    try {
      const r = JSON.parse(json);
      const open = r.settings?.isPublic && r.status === 'lobby' && r.seats.length + r.settings.bots < r.settings.maxPlayers;
      if (open) this.s.pub.add(code); else this.s.pub.delete(code);
      for (const s of r.seats ?? []) if (s.userId > 0) { let set = this.s.mine.get(s.userId); if (!set) this.s.mine.set(s.userId, set = new Set()); set.add(code); }
    } catch { /* ignore */ }
  }
  async deleteRoom(code: string): Promise<void> { this.s.rooms.delete(code); this.s.pub.delete(code); this.s.seen.delete(code); }
  async publicCodes(): Promise<string[]> { return [...this.s.pub]; }
  async getRooms(codes: string[]): Promise<string[]> { return codes.map(c => this.s.rooms.get(c)).filter((x): x is string => !!x); }
  async mineCodes(userId: number): Promise<string[]> { return [...(this.s.mine.get(userId) ?? [])]; }
  async touchSeen(code: string, userId: number, at: number): Promise<void> {
    let m = this.s.seen.get(code); if (!m) this.s.seen.set(code, m = {});
    m[userId] = at;
  }
  async acquireLock(_code: string, _ttlMs: number): Promise<boolean> { return true; }
  async releaseLock(_code: string): Promise<void> {}
}

import Database from 'better-sqlite3';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { AuthStore, User } from './store';

export type { User };

/** Local (SQLite) store. Only imported by the optional local ws server and tests — never by Vercel route handlers. */
export class Store implements AuthStore {
  db: Database.Database;
  constructor(path: string) {
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, display TEXT NOT NULL,
        pass_hash TEXT, is_guest INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL);
    `);
  }
  private toUser(r: any): User { return { id: r.id, name: r.display, isGuest: !!r.is_guest, games: r.games, wins: r.wins }; }

  createGuest(name: string): User {
    const id = this.db.prepare('INSERT INTO users(display,is_guest,created) VALUES(?,1,?)').run(name, Date.now()).lastInsertRowid as number;
    return this.user(id)!;
  }
  register(username: string, password: string): User | string {
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return 'Username must be 3-20 letters, digits or _';
    if (password.length < 6) return 'Password must be at least 6 characters';
    if (this.db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) return 'Username taken';
    const salt = randomBytes(16);
    const hash = `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
    const id = this.db.prepare('INSERT INTO users(username,display,pass_hash,is_guest,created) VALUES(?,?,?,0,?)').run(username, username, hash, Date.now()).lastInsertRowid as number;
    return this.user(id)!;
  }
  login(username: string, password: string): User | null {
    const r: any = this.db.prepare('SELECT * FROM users WHERE username=? AND is_guest=0').get(username);
    if (!r?.pass_hash) return null;
    const [salt, h] = r.pass_hash.split(':');
    const test = scryptSync(password, Buffer.from(salt, 'hex'), 64);
    return timingSafeEqual(test, Buffer.from(h, 'hex')) ? this.toUser(r) : null;
  }
  user(id: number): User | null {
    const r = this.db.prepare('SELECT * FROM users WHERE id=?').get(id);
    return r ? this.toUser(r) : null;
  }
  newSession(userId: number): string {
    const token = randomBytes(24).toString('hex');
    this.db.prepare('INSERT INTO sessions(token,user_id,created) VALUES(?,?,?)').run(token, userId, Date.now());
    return token;
  }
  sessionUser(token: string | undefined): User | null {
    if (!token) return null;
    const r: any = this.db.prepare('SELECT user_id FROM sessions WHERE token=?').get(token);
    return r ? this.user(r.user_id) : null;
  }
  endSession(token: string) { this.db.prepare('DELETE FROM sessions WHERE token=?').run(token); }
  recordResult(userId: number, won: boolean) {
    this.db.prepare('UPDATE users SET games=games+1, wins=wins+? WHERE id=? AND is_guest=0').run(won ? 1 : 0, userId);
  }
  saveRoom(code: string, json: string) {
    this.db.prepare('INSERT INTO rooms(code,json,updated) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET json=excluded.json, updated=excluded.updated').run(code, json, Date.now());
  }
  deleteRoom(code: string) { this.db.prepare('DELETE FROM rooms WHERE code=?').run(code); }
  allRooms(): string[] { return this.db.prepare('SELECT json FROM rooms').all().map((r: any) => r.json); }
}

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { User } from './store';

/** Async persistence used by the HTTP route handlers (Upstash Redis in prod, in-memory fallback locally/tests). */
export interface DailyScore { userId: number; name: string; won: boolean; turns: number; vp: number; at: number }
/** Leaderboard order: winners by fewest turns (then more VP, then earlier), then non-winners by VP. */
export function rankDaily(rows: DailyScore[]): DailyScore[] {
  return [...rows].sort((a, b) => Number(b.won) - Number(a.won) || (a.won ? a.turns - b.turns : 0) || b.vp - a.vp || a.at - b.at);
}

export interface Backend {
  createGuest(name: string): Promise<User>;
  register(username: string, password: string): Promise<User | string>;
  login(username: string, password: string): Promise<User | null>;
  user(id: number): Promise<User | null>;
  newSession(u: User): Promise<string>;
  sessionUser(token: string | undefined): Promise<User | null>;
  endSession(token: string): Promise<void>;
  recordResult(userId: number, won: boolean): Promise<void>;
  /** Daily game leaderboard: first submission per (date, user) wins and is never overwritten. Returns false if the user already had a score. */
  submitDailyScore(date: string, s: DailyScore): Promise<boolean>;
  dailyScores(date: string): Promise<DailyScore[]>;

  getRoomWithSeen(code: string): Promise<{ json: string | null; seen: Record<number, number> }>;
  saveRoom(code: string, json: string): Promise<void>;
  deleteRoom(code: string): Promise<void>;
  publicCodes(): Promise<string[]>;
  getRooms(codes: string[]): Promise<string[]>;
  mineCodes(userId: number): Promise<string[]>;
  touchSeen(code: string, userId: number, at: number): Promise<void>;

  /** Public lobby / "your games" listings; also lazily drops index entries whose room has expired or been deleted. */
  listPublic(): Promise<string[]>;
  listMine(userId: number): Promise<string[]>;
  /** Hide a room from this user's "your games" list only (room and other players untouched; saveRoom re-indexing does not bring it back). */
  hideMine(userId: number, code: string): Promise<void>;

  /** Fixed-window counter: increments `key` and returns the new count; the window (seconds) starts at the first hit. */
  hit(key: string, windowSec: number): Promise<number>;
  /** Idempotency: true the first time (code, rid) is seen within ~2 min, false for a repeat. */
  claimRequest(code: string, rid: string): Promise<boolean>;

  acquireLock(code: string, ttlMs: number): Promise<boolean>;
  releaseLock(code: string): Promise<void>;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const [salt, h] = stored.split(':');
  if (!salt || !h) return false;
  try {
    const test = scryptSync(password, Buffer.from(salt, 'hex'), 64);
    return timingSafeEqual(test, Buffer.from(h, 'hex'));
  } catch { return false; }
}
export function newToken(): string { return randomBytes(24).toString('hex'); }
export const publicUser = (u: User) => ({ id: u.id, name: u.name, isGuest: u.isGuest, games: u.games, wins: u.wins });

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { User } from './store';

/** Async persistence used by the HTTP route handlers (Upstash Redis in prod, in-memory fallback locally/tests). */
export interface Backend {
  createGuest(name: string): Promise<User>;
  register(username: string, password: string): Promise<User | string>;
  login(username: string, password: string): Promise<User | null>;
  user(id: number): Promise<User | null>;
  newSession(u: User): Promise<string>;
  sessionUser(token: string | undefined): Promise<User | null>;
  endSession(token: string): Promise<void>;
  recordResult(userId: number, won: boolean): Promise<void>;

  getRoomWithSeen(code: string): Promise<{ json: string | null; seen: Record<number, number> }>;
  saveRoom(code: string, json: string): Promise<void>;
  deleteRoom(code: string): Promise<void>;
  publicCodes(): Promise<string[]>;
  getRooms(codes: string[]): Promise<string[]>;
  mineCodes(userId: number): Promise<string[]>;
  touchSeen(code: string, userId: number, at: number): Promise<void>;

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

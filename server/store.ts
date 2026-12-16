// Shared server types. Kept free of better-sqlite3 so route handlers can import hub logic without pulling in native modules.

export interface User { id: number; name: string; isGuest: boolean; games: number; wins: number }

/** Synchronous room persistence used by Hub. SQLite locally, a per-request in-memory adapter on serverless. */
export interface RoomStore {
  recordResult(userId: number, won: boolean): void;
  saveRoom(code: string, json: string): void;
  deleteRoom(code: string): void;
  allRooms(): string[];
}

export interface AuthStore extends RoomStore {
  createGuest(name: string): User;
  register(username: string, password: string): User | string;
  login(username: string, password: string): User | null;
  user(id: number): User | null;
  newSession(userId: number): string;
  sessionUser(token: string | undefined): User | null;
  endSession(token: string): void;
}

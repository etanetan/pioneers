import { totalVP } from '../src/engine';
import { publishRoom } from './realtime';
import { FAST_PACE, Hub, Room } from './hub';
import { dailyMode, isDateKey, todayKey } from '../src/bots/daily';
import { bestLine } from '../src/bots/dailybest';
import type { AuthStore, User } from './store';
import { rankDaily, type Backend } from './backend';

/** Sync store for one request: Hub mutates rooms in memory; the route persists them back to the Backend afterwards. */
export class MemStore implements AuthStore {
  rooms = new Map<string, string>();
  dirty = false;
  deleted = false;
  results: { userId: number; won: boolean }[] = [];
  constructor(jsons: string[] = []) {
    for (const j of jsons) { try { const r = JSON.parse(j); if (r?.code) this.rooms.set(r.code, j); } catch { /* skip */ } }
  }
  allRooms(): string[] { return [...this.rooms.values()]; }
  saveRoom(code: string, json: string): void { this.rooms.set(code, json); this.dirty = true; }
  deleteRoom(code: string): void { this.rooms.delete(code); this.deleted = true; }
  recordResult(userId: number, won: boolean): void { if (userId > 0) this.results.push({ userId, won }); }
  createGuest(): User { throw new Error('MemStore: auth not supported'); }
  register(): User | string { throw new Error('MemStore: auth not supported'); }
  login(): User | null { throw new Error('MemStore: auth not supported'); }
  user(): User | null { throw new Error('MemStore: auth not supported'); }
  newSession(): string { throw new Error('MemStore: auth not supported'); }
  sessionUser(): User | null { throw new Error('MemStore: auth not supported'); }
  endSession(): void { throw new Error('MemStore: auth not supported'); }
}

export const ONLINE_MS = 15000; // a seat counts as online if it polled within this window
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export interface RoomOpResult { status: number; body: any }
export type RoomMsg =
  | { t: 'action'; action: any }
  | { t: 'chat'; text: string }
  | { t: 'start' }
  | { t: 'settings'; settings: any }
  | { t: 'join' }
  | { t: 'rejoin' }
  | { t: 'rematch' }
  | { t: 'reshuffle' }
  | { t: 'skip' }
  | { t: 'leave' };

const NEEDS_USER: Record<string, string> = { action: 'Sign in or pick a name first', chat: 'Join the game to chat', start: 'Sign in or pick a name first', settings: 'Sign in or pick a name first', join: 'Sign in or pick a name first', rejoin: 'Sign in or pick a name first', rematch: 'Sign in or pick a name first', reshuffle: 'Sign in or pick a name first', skip: 'Sign in or pick a name first' };

/**
 * One room request transaction: lock -> load -> apply message -> auto-advance (timers + bots) -> save -> view.
 * Serverless-safe: no timers, no module state; everything needed to advance the game lives in the room JSON.
 */
export async function roomOp(
  backend: Backend, codeRaw: string, user: User | null, msg: (RoomMsg & { rid?: string }) | null,
  opts: { clientV?: number; clientP?: string; now?: number; budgetMs?: number; maxSteps?: number; fast?: boolean } = {},
): Promise<RoomOpResult> {
  const code = String(codeRaw ?? '').toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return { status: 400, body: { error: 'Bad game code' } };
  const now = opts.now ?? Date.now();
  const rid = msg && typeof msg.rid === 'string' && /^[\w-]{8,64}$/.test(msg.rid) ? msg.rid : null;

  /** One load -> apply -> advance -> save -> view pass. `optimistic` (lock-free, read-only polls): returns null as soon as the pass
   *  would have to write, so the caller redoes it under the lock. */
  const pass = async (optimistic: boolean): Promise<RoomOpResult | null> => {
    const { json, seen } = await backend.getRoomWithSeen(code);
    if (!json) return { status: 404, body: { error: 'No such game', gone: true } };
    const mem = new MemStore([json]);
    const hub = new Hub(mem, () => now, opts.fast ? FAST_PACE : undefined); // fast: bot delays 0 (tests/bench); default: human-paced
    const room: Room | undefined = hub.rooms.get(code);
    if (!room) return { status: 404, body: { error: 'No such game', gone: true } };

    // Presence: derive online seats from recent poll timestamps, and mark the caller as seen now.
    const prevSeen = { ...seen };
    const on = new Map<number, number>();
    for (const s of room.seats) {
      if (s.userId <= 0) continue;
      const t = Math.max(prevSeen[s.userId] ?? 0, user && user.id === s.userId ? now : 0);
      if (now - t < ONLINE_MS) on.set(s.userId, 1);
    }
    hub.online.set(code, on);
    const lastSeen = new Map<number, number>(); // F-006: last poll per seat (caller counts as now)
    for (const s of room.seats) if (s.userId > 0) lastSeen.set(s.userId, Math.max(prevSeen[s.userId] ?? 0, user && user.id === s.userId ? now : 0));
    hub.seenAt.set(code, lastSeen);

    let err: string | null = null;
    let dup = false;
    if (msg) {
      if (rid && !(await backend.claimRequest(code, rid))) dup = true; // retried/double-tapped request: already applied (or rejected) once
      const key: string = msg.t;
      if (dup) err = null;
      else if (!user && NEEDS_USER[key]) err = NEEDS_USER[key];
      else {
        switch (msg.t) {
          case 'action': err = hub.act(room, user!, msg.action); break;
          case 'chat': err = hub.chat(room, user!, msg.text); break;
          case 'start': err = hub.start(room, user!); break;
          case 'settings': err = hub.setSettings(room, user!, msg.settings); break;
          case 'join': { const r = hub.join(code, user!); err = typeof r === 'string' ? r : null; break; }
          case 'rejoin': err = hub.rejoin(room, user!); break;
          case 'reshuffle': err = hub.reshuffle(room, user!); break;
          case 'rematch': err = hub.rematch(room, user!); break;
          case 'skip': err = hub.skip(room, user!); break;
          case 'leave': hub.leave(room, user!); err = null; break;
          default: err = 'Unknown message';
        }
      }
    }

    // Auto-advance: bots act and expired turn timers auto-play while clients poll. Budget keeps requests fast.
    if (!mem.deleted && room.status === 'playing' && room.state) {
      const hasBots = room.seats.some(s => s.bot);
      const timerDue = !!room.deadline && now >= room.deadline;
      if (hasBots || timerDue) hub.advance(room, { budgetMs: opts.budgetMs ?? 1500, maxSteps: opts.maxSteps ?? 80 });
    }
    if (optimistic && (mem.dirty || mem.deleted)) return null;

    if (mem.deleted) {
      await backend.deleteRoom(code);
      return { status: 200, body: { gone: true } };
    }
    if (mem.dirty && room.daily && room.status === 'over' && room.state) { // daily finished: post the score (first one per user per date sticks)
      const seat = room.seats[0];
      await backend.submitDailyScore(room.daily.date, { userId: seat.userId, name: seat.name.slice(0, 24), won: room.state.winner === 0, turns: room.daily.turns, vp: totalVP(room.state, 0), at: now });
    }
    if (mem.dirty) {
      await backend.saveRoom(code, JSON.stringify(room));
      for (const r of mem.results) await backend.recordResult(r.userId, r.won);
      await publishRoom(code, room.v ?? 0); // wake subscribed clients (no-op without ABLY_API_KEY)
    }
    if (user && (now - (prevSeen[user.id] ?? 0)) >= 4000) await backend.touchSeen(code, user.id, now);

    const stall = room.status === 'playing' ? hub.stall(room) : null;
    const pres = room.seats.map(s => (s.bot || on.has(s.userId)) ? '1' : '0').join('') + (stall ? `|${stall.seat}${stall.skippable ? 's' : 'w'}` : '');
    const v = room.v ?? 0;
    if (!msg && !mem.dirty && opts.clientV === v && opts.clientP === pres) {
      return { status: 200, body: { v, p: pres, unchanged: true } };
    }
    const body: any = { v, p: pres, room: hub.view(room, user) };
    if (err) body.error = err;
    if (dup) body.dup = true;
    return { status: 200, body };
  };

  // Read-only polls skip the lock (and its 2 extra round-trips) unless something has to be written.
  if (!msg) {
    const r = await pass(true);
    if (r) return r;
  }

  let locked = false;
  for (let i = 0; i < 40 && !locked; i++) {
    locked = await backend.acquireLock(code, 5000);
    if (!locked) await sleep(40);
  }
  if (!locked) return { status: 503, body: { error: 'Server busy, try again' } };
  try {
    return (await pass(false))!;
  } finally {
    await backend.releaseLock(code).catch(() => {});
  }
}

/** Create a room for the user (code is random; retried on the astronomically unlikely collision). */
export async function createRoomOp(backend: Backend, user: User, input: any): Promise<RoomOpResult> {
  for (let i = 0; i < 5; i++) {
    const mem = new MemStore();
    const hub = new Hub(mem);
    const room = hub.create(user, input);
    const existing = await backend.getRoomWithSeen(room.code);
    if (existing.json) continue;
    await backend.saveRoom(room.code, JSON.stringify(room));
    return { status: 200, body: { code: room.code } };
  }
  return { status: 500, body: { error: 'Could not allocate a game code' } };
}

export async function publicRoomsOp(backend: Backend): Promise<RoomOpResult> {
  const jsons = await backend.listPublic();
  const hub = new Hub(new MemStore(jsons));
  return { status: 200, body: { rooms: hub.publicList() } };
}

export async function myRoomsOp(backend: Backend, user: User): Promise<RoomOpResult> {
  const jsons = await backend.listMine(user.id);
  const hub = new Hub(new MemStore(jsons));
  return { status: 200, body: { rooms: hub.mine(user) } };
}

/** Hide a room from the caller's own "your games" list. Never touches the room itself or other players' lists. */
export async function hideMyRoomOp(backend: Backend, user: User, codeRaw: string): Promise<RoomOpResult> {
  const code = String(codeRaw ?? '').toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return { status: 400, body: { error: 'Bad game code' } };
  await backend.hideMine(user.id, code);
  return { status: 200, body: { ok: true } };
}

/** Post-game replay log. Only available once the game is over (before that the log would reveal hidden hands / hidden fog tiles). */
export async function replayOp(backend: Backend, codeRaw: string): Promise<RoomOpResult> {
  const code = String(codeRaw ?? '').toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return { status: 400, body: { error: 'Bad game code' } };
  const { json } = await backend.getRoomWithSeen(code);
  if (!json) return { status: 404, body: { error: 'No such game', gone: true } };
  let room: Room;
  try { room = JSON.parse(json); } catch { return { status: 404, body: { error: 'No such game', gone: true } }; }
  if (room.status !== 'over') return { status: 403, body: { error: 'The replay is available once the game is over' } };
  if (!room.replay) return { status: 404, body: { error: 'No replay was recorded for this game' } };
  return { status: 200, body: { replay: room.replay, seats: room.seats.map(s => ({ name: s.name, bot: s.bot })), winner: room.state?.winner ?? null } };
}

/** Daily "best line" (after finishing your own daily): a blind strong line from your start, for the results screen. */
export async function dailyBestOp(backend: Backend, user: User, codeRaw: string): Promise<RoomOpResult> {
  const code = String(codeRaw ?? '').toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return { status: 400, body: { error: 'Bad game code' } };
  const { json } = await backend.getRoomWithSeen(code);
  let room: Room | null = null; try { room = json ? JSON.parse(json) : null; } catch { /* fallthrough */ }
  if (!room?.daily) return { status: 404, body: { error: 'Not a daily game' } };
  if (room.status !== 'over') return { status: 403, body: { error: 'Finish the daily game first' } };
  if (room.seats[0]?.userId !== user.id) return { status: 403, body: { error: 'Only the player of this daily game can view it' } };
  return { status: 200, body: bestLine(room.daily.date) };
}

/** Today's daily game for this user: resume the room if they already started it, otherwise create it (one per user per Eastern day). */
export async function dailyOp(backend: Backend, user: User, now = Date.now()): Promise<RoomOpResult> {
  const date = todayKey(now);
  for (const j of await backend.listMine(user.id)) {
    try { const r = JSON.parse(j); if (r?.daily?.date === date && r.code) return { status: 200, body: { code: r.code, date, resumed: true } }; } catch { /* skip */ }
  }
  const mem = new MemStore();
  const room = new Hub(mem, () => now).createDaily(user, date);
  await backend.saveRoom(room.code, JSON.stringify(room));
  return { status: 200, body: { code: room.code, date } };
}

/** Today's (or a past date's) mode label + top of the leaderboard, plus the caller's own row and rank. */
export async function dailyBoardOp(backend: Backend, user: User | null, dateIn: string | null, now = Date.now()): Promise<RoomOpResult> {
  const today = todayKey(now);
  const date = isDateKey(dateIn) && dateIn <= today && !Number.isNaN(Date.parse(dateIn)) ? dateIn : today;
  const ranked = rankDaily(await backend.dailyScores(date));
  const mineIdx = user ? ranked.findIndex(r => r.userId === user.id) : -1;
  const row = (r: (typeof ranked)[number], i: number) => ({ rank: i + 1, name: r.name, won: r.won, turns: r.turns, vp: r.vp, me: !!user && r.userId === user.id });
  return { status: 200, body: { date, label: dailyMode(date).label, isToday: date === today, players: ranked.length, wins: ranked.filter(r => r.won).length, top: ranked.slice(0, 10).map(row), me: mineIdx >= 0 ? row(ranked[mineIdx], mineIdx) : null } };
}

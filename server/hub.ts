import { randomInt } from 'node:crypto';
import { Action, GameState, ClientState, COLORS, SCENARIOS, SF_SCENARIOS, ScenarioId, actorFor, apply, autoMove, newGame, viewFor } from '../src/engine';
import type { AuthStore, User } from './store';
import { BotLevel, BOT_LEVELS, nextBotStep } from '../src/bots';

export interface Settings {
  ruleset: 'base'; scenario: ScenarioId; maxPlayers: 2 | 3 | 4; vpTarget: number; bots: number; botLevel: BotLevel; isPublic: boolean; turnTimer: number; // seconds, 0 = off
}
export interface Seat { userId: number; name: string; isGuest: boolean; bot?: BotLevel }
export interface ChatMsg { name: string; seat: number; text: string; at: number; logIndex: number }
export interface Room {
  code: string; host: number; settings: Settings; status: 'lobby' | 'playing' | 'over';
  seats: Seat[]; chat: ChatMsg[]; state: GameState | null; deadline: number | null; timerKey: string; recorded: boolean; created: number;
  v?: number; // bumps on every save; polling clients use it to skip unchanged payloads
  stalls?: number; // consecutive bot no-move count (persisted so serverless requests share it)
}
export interface RoomView {
  code: string; settings: Settings; status: Room['status']; hostSeat: number; mySeat: number | null;
  seats: { name: string; color: string; online: boolean; isGuest: boolean; bot?: BotLevel }[];
  game: ClientState | null; chat: ChatMsg[]; deadline: number | null; now: number;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DEFAULTS: Settings = { ruleset: 'base', scenario: 'base', maxPlayers: 4, vpTarget: 10, bots: 0, botLevel: 'smart', isPublic: false, turnTimer: 0 };
/** Minimum seats + bots needed to start: 2 for a 2-player room (variant), 3 for 3-4 player rooms. */
export const minPlayers = (maxPlayers: number): number => (maxPlayers === 2 ? 2 : 3);

export function cleanSettings(input: any, base: Settings = DEFAULTS): Settings {
  const s = { ...base };
  if (input && typeof input === 'object') {
    if (input.scenario === 'base' || (typeof input.scenario === 'string' && (SF_SCENARIOS as string[]).includes(input.scenario))) s.scenario = input.scenario;
    if (input.maxPlayers === 2 || input.maxPlayers === 3 || input.maxPlayers === 4) s.maxPlayers = input.maxPlayers;
    if (Number.isInteger(input.vpTarget) && input.vpTarget >= 5 && input.vpTarget <= 20) s.vpTarget = input.vpTarget;
    else if (input.maxPlayers === 2 && base.maxPlayers !== 2) s.vpTarget = 15; // 2-player variant default (docs/rules/2p.md)
    else if ((input.maxPlayers === 3 || input.maxPlayers === 4) && base.maxPlayers === 2 && s.vpTarget === 15) s.vpTarget = 10;
    if (typeof input.isPublic === 'boolean') s.isPublic = input.isPublic;
    if (Number.isInteger(input.turnTimer) && input.turnTimer >= 0 && input.turnTimer <= 600) s.turnTimer = input.turnTimer;
    if (Number.isInteger(input.bots) && input.bots >= 0 && input.bots <= 3) s.bots = input.bots;
    if (BOT_LEVELS.includes(input.botLevel)) s.botLevel = input.botLevel;
  }
  if (s.maxPlayers === 2) s.scenario = 'base'; // 2-player variant is base game only
  if (s.bots > s.maxPlayers - 1) s.bots = s.maxPlayers - 1;
  return s;
}

export class Hub {
  rooms = new Map<string, Room>();
  online = new Map<string, Map<number, number>>(); // code -> userId -> connection count
  onChange: (code: string) => void = () => {};
  constructor(public store: AuthStore, public now: () => number = Date.now) {
    for (const j of store.allRooms()) { const r: Room = JSON.parse(j); r.settings.scenario ??= 'base'; this.rooms.set(r.code, r); }
  }

  private save(r: Room) { r.v = (r.v ?? 0) + 1; this.store.saveRoom(r.code, JSON.stringify(r)); this.onChange(r.code); }
  seatOf(r: Room, u: User | null): number | null {
    if (!u) return null; const i = r.seats.findIndex(s => s.userId === u.id); return i < 0 ? null : i;
  }
  setOnline(code: string, userId: number, delta: 1 | -1) {
    let m = this.online.get(code); if (!m) this.online.set(code, (m = new Map()));
    const n = (m.get(userId) ?? 0) + delta; if (n <= 0) m.delete(userId); else m.set(userId, n);
    this.onChange(code);
  }

  create(u: User, input: any): Room {
    let code: string;
    do { code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); } while (this.rooms.has(code));
    const r: Room = {
      code, host: u.id, settings: cleanSettings(input), status: 'lobby', seats: [{ userId: u.id, name: u.name, isGuest: u.isGuest }],
      chat: [], state: null, deadline: null, timerKey: '', recorded: false, created: this.now(),
    };
    this.rooms.set(code, r); this.save(r); return r;
  }

  join(code: string, u: User): Room | string {
    const r = this.rooms.get(code.toUpperCase()); if (!r) return 'No such game';
    if (this.seatOf(r, u) !== null) return r; // reconnect
    if (r.status !== 'lobby') return 'Game already started';
    if (r.seats.length + r.settings.bots >= r.settings.maxPlayers) return 'Game is full';
    r.seats.push({ userId: u.id, name: u.name, isGuest: u.isGuest }); this.save(r); return r;
  }

  leave(r: Room, u: User) {
    if (r.status !== 'lobby') return;
    r.seats = r.seats.filter(s => s.userId !== u.id);
    if (!r.seats.length) { this.rooms.delete(r.code); this.store.deleteRoom(r.code); this.onChange(r.code); return; }
    if (r.host === u.id) r.host = r.seats[0].userId;
    this.save(r);
  }

  setSettings(r: Room, u: User, input: any): string | null {
    if (r.host !== u.id) return 'Only the host can change settings';
    if (r.status !== 'lobby') return 'Game already started';
    const s = cleanSettings(input, r.settings);
    if (r.seats.length + s.bots > s.maxPlayers) return 'Too many players + bots for that size';
    r.settings = s; this.save(r); return null;
  }

  start(r: Room, u: User, seed = randomInt(1, 2 ** 31)): string | null {
    if (r.host !== u.id) return 'Only the host can start';
    if (r.status !== 'lobby') return 'Already started';
    if (r.seats.length + r.settings.bots < minPlayers(r.settings.maxPlayers)) return r.settings.maxPlayers === 2 ? 'Need 2 players (add a bot?)' : 'Need at least 3 players (add bots?)';
    const BOT_NAMES = ['Ada', 'Bram', 'Cleo'];
    for (let i = 0; i < r.settings.bots; i++) r.seats.push({ userId: -(i + 1), name: `${BOT_NAMES[i]} (bot)`, isGuest: true, bot: r.settings.botLevel });
    // Seafarers scenarios carry their own VP target; the base game uses the lobby setting. First player is decided by a dice roll.
    r.state = newGame(seed, r.seats.map(s => s.name), { vpTarget: r.settings.scenario === 'base' ? r.settings.vpTarget : undefined, scenario: r.settings.scenario, rollForFirst: true });
    r.status = 'playing'; r.timerKey = ''; this.touchTimer(r); this.save(r); return null;
  }

  act(r: Room, u: User, action: Action): string | null {
    if (r.status !== 'playing' || !r.state) return 'Game is not running';
    const seat = this.seatOf(r, u); if (seat === null) return 'You are not in this game';
    if (!action || typeof action !== 'object' || typeof (action as any).type !== 'string') return 'Bad action';
    if ((action as any).type === 'playerTrade') return 'Use propose/accept'; // atomic trade is hot-seat only
    if (actorFor(r.state, action) !== seat) return 'Not your turn';
    return this.applyAction(r, action);
  }

  private applyAction(r: Room, action: Action): string | null {
    const res = apply(r.state!, action);
    if (!res.ok) return res.error;
    r.state = res.state;
    if (r.state.phase === 'over') this.finish(r);
    this.touchTimer(r); this.save(r); return null;
  }

  private finish(r: Room) {
    r.status = 'over'; r.deadline = null;
    if (!r.recorded) { r.recorded = true; r.seats.forEach((s, i) => this.store.recordResult(s.userId, r.state!.winner === i)); }
  }

  private touchTimer(r: Room) {
    const s = r.state; if (!s || r.status !== 'playing' || !r.settings.turnTimer) { r.deadline = null; return; }
    const key = `${s.phase}|${s.current}|${s.setup.index}|${s.setup.step}|${s.turn}|${Object.keys(s.discards).join(',')}|${s.sf.portTurn}`;
    if (key !== r.timerKey) { r.timerKey = key; r.deadline = this.now() + r.settings.turnTimer * 1000; }
  }

  /** One bot action per room (called on a short interval). Bots use the same apply() path as humans; any failure falls back to autoMove. */
  botStep(r: Room): boolean {
    if (r.status !== 'playing' || !r.state) return false;
    const levels: Record<number, BotLevel> = {}; r.seats.forEach((s, i) => { if (s.bot) levels[i] = s.bot; });
    if (!Object.keys(levels).length) return false;
    const st = r.state;
    let step: { player: number; action: Action } | null = null;
    try { step = nextBotStep(st, levels); } catch { step = null; }
    if (step) {
      if (!this.applyAction(r, step.action)) { r.stalls = 0; return true; }
    }
    // no move / rejected: if a bot is the one we're waiting on, count a stall and eventually force an auto move
    const waiting = st.phase === 'discard' ? Object.keys(st.discards).map(Number) : st.phase === 'setup' || st.phase === 'ports' ? [actorFor(st, { type: 'roll' })] : [st.current];
    if (!waiting.some(p => levels[p] !== undefined)) return false;
    r.stalls = (r.stalls ?? 0) + 1;
    if (r.stalls >= 3) { const a = autoMove(st); if (a && !this.applyAction(r, a)) { r.stalls = 0; return true; } }
    return false;
  }

  /**
   * Serverless auto-advance: expire turn timers and let bots act until the next human decision
   * or a step/time budget runs out. Called on every API read/write for a room (no setInterval on Vercel).
   */
  advance(r: Room, opts: { budgetMs?: number; maxSteps?: number } = {}): number {
    const budget = opts.budgetMs ?? 1200, maxSteps = opts.maxSteps ?? 80;
    const t0 = Date.now(); let n = 0;
    while (n < maxSteps) {
      if (r.status !== 'playing' || !r.state) break;
      if (Date.now() - t0 > budget) break;
      if (r.deadline && this.now() >= r.deadline) {
        const a = autoMove(r.state);
        if (!a) break;
        if (this.applyAction(r, a)) { r.deadline = this.now() + 5000; this.save(r); }
        n++; continue;
      }
      let moved = false;
      try { moved = this.botStep(r); } catch (e) { console.error('[bots]', e); }
      if (moved) { n++; continue; }
      break;
    }
    return n;
  }
  tickBots() { for (const r of this.rooms.values()) { try { this.botStep(r); } catch (e) { console.error('[bots]', e); } } }

  /** Called every second: auto-plays for whoever ran out of time. */
  tick() {
    for (const r of this.rooms.values()) {
      if (r.status !== 'playing' || !r.state || !r.deadline || this.now() < r.deadline) continue;
      const a = autoMove(r.state);
      if (!a) continue;
      if (this.applyAction(r, a)) { // auto-move rejected: bump timer to avoid spinning
        r.deadline = this.now() + 5000; this.save(r);
      }
    }
  }

  chat(r: Room, u: User, text: string): string | null {
    const seat = this.seatOf(r, u); if (seat === null) return 'Join the game to chat';
    text = String(text ?? '').trim().slice(0, 300); if (!text) return null;
    r.chat.push({ name: r.seats[seat].name, seat, text, at: this.now(), logIndex: r.state?.log.length ?? 0 });
    if (r.chat.length > 200) r.chat.shift();
    this.save(r); return null;
  }

  view(r: Room, u: User | null): RoomView {
    const seat = this.seatOf(r, u);
    const on = this.online.get(r.code);
    return {
      code: r.code, settings: r.settings, status: r.status, mySeat: seat,
      hostSeat: r.seats.findIndex(s => s.userId === r.host),
      seats: r.seats.map((s, i) => ({ name: s.name, color: COLORS[i], online: s.bot ? true : !!on?.get(s.userId), isGuest: s.isGuest, bot: s.bot })),
      game: r.state ? viewFor(r.state, seat) : null, chat: r.chat, deadline: r.deadline, now: this.now(),
    };
  }

  publicList() {
    return [...this.rooms.values()].filter(r => r.settings.isPublic && r.status === 'lobby' && r.seats.length + r.settings.bots < r.settings.maxPlayers)
      .map(r => ({ code: r.code, host: r.seats[0].name, players: r.seats.length, maxPlayers: r.settings.maxPlayers, scenario: r.settings.scenario,
        scenarioName: r.settings.scenario === 'base' ? 'Base game' : SCENARIOS[r.settings.scenario as Exclude<ScenarioId, 'base'>].name,
        vpTarget: r.settings.scenario === 'base' ? r.settings.vpTarget : SCENARIOS[r.settings.scenario as Exclude<ScenarioId, 'base'>].vp }));
  }
  mine(u: User) {
    return [...this.rooms.values()].filter(r => this.seatOf(r, u) !== null && r.status !== 'over')
      .map(r => ({ code: r.code, status: r.status, players: r.seats.map(s => s.name) }));
  }
}

import { randomInt } from 'node:crypto';
import { roomBotNames } from '../src/lib/botnames';
import { hasScenario56, Action, GameState, ReplayLog, MAX_REPLAY_ACTIONS, newReplay, ClientState, COLORS, SCENARIOS, SF_SCENARIOS, ScenarioId, CK_LOBBY_SCENARIOS, ckVpTarget, actorFor, apply, autoMove, newGame, viewFor } from '../src/engine';
import type { AuthStore, User } from './store';
import { buildDaily, DAILY_BOT_LEVEL, DAILY_NAMES } from '../src/bots/daily';
import { BotLevel, BOT_LEVELS, botTradeSeat, nextBotStep, pendingActors, tradeResponses } from '../src/bots';

export interface Settings {
  ruleset: 'base'; scenario: ScenarioId; maxPlayers: 2 | 3 | 4 | 5 | 6; vpTarget: number; bots: number; botLevel: BotLevel; isPublic: boolean; turnTimer: number; // seconds, 0 = off
  /** Cities & Knights (CN3087): base board, 2-4 players on the base board (2p = house rule, docs/rules/ck.md §13), 13 VP. Never combined with 2 players on a Seafarers scenario. */
  ck?: boolean;
  /** 5-6 players: play the classic Special Building Phase (older editions) instead of the official Paired Players turn. */
  classicSbp?: boolean;
  /** 5-6 players: use the fixed official beginner board (default: shuffled hexes, tokens along the lettered spiral). */
  beginnerBoard?: boolean;
  /** 5-6 players: shuffle the 11 harbor pieces over the frame (default: official fixed harbors). */
  randomHarbors?: boolean;
  /** bot display names for this room (picked from the pool by the room code; lobby preview and game share them) */
  botNames?: string[];
}
export interface Seat { userId: number; name: string; isGuest: boolean; bot?: BotLevel }
export interface ChatMsg { name: string; seat: number; text: string; at: number; logIndex: number }
export interface Room {
  code: string; host: number; settings: Settings; status: 'lobby' | 'playing' | 'over';
  seats: Seat[]; chat: ChatMsg[]; state: GameState | null; deadline: number | null; timerKey: string; recorded: boolean; created: number;
  v?: number; // bumps on every save; polling clients use it to skip unchanged payloads
  stalls?: number; // consecutive bot no-move count (persisted so serverless requests share it)
  botDue?: number | null; // when the next bot action may run (ms epoch, hub clock); null = no bot pending
  replay?: ReplayLog | null; // seeded action log for the post-game replay viewer (never sent in RoomView; served only when status === 'over')
  /** Daily game: one shared seeded position + dice per date; `turns` = how many turns the human has rolled so far (the score). */
  daily?: { date: string; label: string; turns: number };
  reshuffle?: number[]; // seats that voted to reshuffle the map before the first placement
  botKey?: string; // pending signature of the state the due time was computed for (a new key = a fresh "thinking" pause)
}
export interface RoomView {
  code: string; settings: Settings; status: Room['status']; hostSeat: number; mySeat: number | null;
  seats: { name: string; color: string; online: boolean; isGuest: boolean; bot?: BotLevel }[];
  canRejoin: boolean; // viewer is an unseated guest who may take back an offline guest seat with their name (see Hub.rejoin)
  game: ClientState | null; chat: ChatMsg[]; deadline: number | null; now: number;
  botDue: number | null; botSeat: number | null; // bot pacing: due time of the next bot action + which bot is up
  /** F-006: a human the game is waiting on who has not polled for STALL_WARN_MS; `skippable` once offline for STALL_SKIP_MS (any seated human may then auto-play their move). */
  stall: { seat: number; offlineMs: number; skippable: boolean } | null;
  daily?: { date: string; label: string; turns: number } | null;
  /** pre-placement map reshuffle vote (null once play has begun) */
  reshuffle?: { votes: number[]; needed: number } | null;
}
/** F-006 offline-actor thresholds (ms since the seat last polled). */
export const STALL_WARN_MS = 60000, STALL_SKIP_MS = 120000;

/** Human-paced bot timing (ms). think = pause before a bot starts its turn / reacts; roll = dice visible before the next action; step = gap between build/dev actions and before endTurn. */
export interface BotPace { thinkMin: number; thinkMax: number; roll: number; stepMin: number; stepMax: number; }
export const BOT_PACE: BotPace = { thinkMin: 1000, thinkMax: 1500, roll: 700, stepMin: 800, stepMax: 1500 };
/** Delay-0 pace for tests and benchmarks: bots act immediately, one call per action. */
export const FAST_PACE: BotPace = { thinkMin: 0, thinkMax: 0, roll: 0, stepMin: 0, stepMax: 0 };

/** Signature of the decision point bots are waiting on. Changes whenever a new player/phase/offer/discard set is up. */
function botTurnKey(s: GameState): string {
  const t = s.trade;
  const tr = t ? `${t.from}>${t.to.join(',')}|${Object.keys(t.responses).join(',')}` : '';
  return `${s.phase}|${s.current}|${s.setup.index}|${s.setup.step}|${s.turn}|${s.freeRoads}|${s.sf.portTurn}|${Object.keys(s.discards).join(',')}|${Object.keys(s.sf.gold).join(',')}|${tr}|${s.ck ? s.ck.queue.map(q => q.kind + q.player).join(',') + (s.ck.displaced ? 'd' : '') : ''}`;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DEFAULTS: Settings = { ruleset: 'base', scenario: 'base', maxPlayers: 4, vpTarget: 10, bots: 0, botLevel: 'smart', isPublic: false, turnTimer: 0 };
/** Minimum seats + bots needed to start: 2 for a 2-player room (variant), 3 for 3-4 player rooms. */
export const minPlayers = (maxPlayers: number): number => (maxPlayers === 2 ? 2 : maxPlayers >= 5 ? 5 : 3);

export function cleanSettings(input: any, base: Settings = DEFAULTS): Settings {
  const s = { ...base };
  if (input && typeof input === 'object') {
    if (input.scenario === 'base' || (typeof input.scenario === 'string' && (SF_SCENARIOS as string[]).includes(input.scenario))) s.scenario = input.scenario;
    if ([2, 3, 4, 5, 6].includes(input.maxPlayers)) s.maxPlayers = input.maxPlayers;
    if (Number.isInteger(input.vpTarget) && input.vpTarget >= 5 && input.vpTarget <= 20) s.vpTarget = input.vpTarget;
    else if (input.maxPlayers === 2 && base.maxPlayers !== 2) s.vpTarget = 15; // 2-player variant default (docs/rules/2p.md)
    else if (input.maxPlayers >= 3 && base.maxPlayers === 2 && s.vpTarget === 15) s.vpTarget = 10;
    if (typeof input.isPublic === 'boolean') s.isPublic = input.isPublic;
    if (Number.isInteger(input.turnTimer) && input.turnTimer >= 0 && input.turnTimer <= 600) s.turnTimer = input.turnTimer;
    if (Number.isInteger(input.bots) && input.bots >= 0 && input.bots <= 5) s.bots = input.bots;
    if (BOT_LEVELS.includes(input.botLevel)) s.botLevel = input.botLevel;
    if (typeof input.ck === 'boolean') s.ck = input.ck;
    if (typeof input.classicSbp === 'boolean') s.classicSbp = input.classicSbp;
    if (typeof input.beginnerBoard === 'boolean') s.beginnerBoard = input.beginnerBoard;
    if (typeof input.randomHarbors === 'boolean') s.randomHarbors = input.randomHarbors;
  }
  if (s.maxPlayers >= 5 && !hasScenario56(s.scenario)) s.scenario = 'base'; // 5-6 players: base, C&K and the reproduced Seafarers 5-6 scenarios (2-4 players: every scenario; 2p Seafarers = house rule, docs/rules/seafarers.md)
  if (s.maxPlayers >= 5 && s.scenario !== 'base') { s.ck = false; s.classicSbp = false; } // Seafarers 5-6: no C&K combo, Paired Players only
  if (s.scenario !== 'base' && !CK_LOBBY_SCENARIOS.includes(s.scenario)) s.ck = false; // C&K: 2-4 players (2p = house rule, docs/rules/ck.md); base board or Heading for New Shores / Through the Desert (docs/rules/ck.md §11)
  if (s.ck) s.vpTarget = ckVpTarget(s.scenario); // C&K: 13 VP on the base board (CN3087 p.10), scenario VP + 2 in the Seafarers combo
  else if (base.ck && s.vpTarget === 13 && !(input && Number.isInteger(input.vpTarget))) s.vpTarget = s.maxPlayers === 2 ? 15 : 10;
  if (s.bots > s.maxPlayers - 1) s.bots = s.maxPlayers - 1;
  return s;
}

export class Hub {
  rooms = new Map<string, Room>();
  seenAt = new Map<string, Map<number, number>>(); // code -> userId -> last poll time (ms); set per request by roomOp (F-006)
  online = new Map<string, Map<number, number>>(); // code -> userId -> connection count
  onChange: (code: string) => void = () => {};
  constructor(public store: AuthStore, public now: () => number = Date.now, public pace: BotPace = BOT_PACE, public botRnd: () => number = Math.random) {
    for (const j of store.allRooms()) { const r: Room = JSON.parse(j); r.settings.scenario ??= 'base'; this.rooms.set(r.code, r); }
  }

  private fastMode() { return this.pace.thinkMax === 0 && this.pace.stepMax === 0 && this.pace.roll === 0; }
  private thinkDelay() { const p = this.pace; return p.thinkMin + Math.floor(Math.random() * (p.thinkMax - p.thinkMin + 1)); }
  private stepDelay() { const p = this.pace; return p.stepMin + Math.floor(Math.random() * (p.stepMax - p.stepMin + 1)); }
  /** Pause after a bot action: after a roll the dice stay on screen; after endTurn the next bot starts thinking; else the normal action spacing. */
  private delayAfter(a: Action): number {
    if (a.type === 'roll') return this.pace.roll;
    if (a.type === 'endTurn') return this.thinkDelay();
    return this.stepDelay();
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

  /** Daily game: a private room that starts mid-game from the date's fixed position. The human is seat 0; everyone else is a smart bot. */
  createDaily(u: User, date: string): Room {
    let code: string;
    do { code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); } while (this.rooms.has(code));
    const { state, mode } = buildDaily(date);
    const seats: Seat[] = [{ userId: u.id, name: u.name, isGuest: u.isGuest }];
    for (let i = 1; i < mode.players; i++) seats.push({ userId: -i, name: DAILY_NAMES[i], isGuest: true, bot: DAILY_BOT_LEVEL });
    state.players[0].name = u.name;
    const r: Room = {
      code, host: u.id, status: 'playing', seats, chat: [], state, deadline: null, timerKey: '', recorded: false, created: this.now(), replay: null,
      settings: { ...DEFAULTS, scenario: mode.scenario, ck: mode.ck, maxPlayers: mode.players as Settings['maxPlayers'], vpTarget: state.vpTarget, bots: mode.players - 1, botLevel: DAILY_BOT_LEVEL },
      daily: { date, label: mode.label, turns: 0 },
    };
    this.rooms.set(code, r); this.touchTimer(r); this.save(r); return r;
  }

  join(code: string, u: User): Room | string {
    const r = this.rooms.get(code.toUpperCase()); if (!r) return 'No such game';
    if (this.seatOf(r, u) !== null) return r; // reconnect
    if (r.status !== 'lobby') return 'Game already started';
    if (r.seats.length + r.settings.bots >= r.settings.maxPlayers) return 'Game is full';
    r.seats.push({ userId: u.id, name: u.name, isGuest: u.isGuest }); this.save(r); return r;
  }

  /** Guest seat an unseated guest may take back by display name after losing their cookie: the seat must be a guest seat,
   *  not a bot, and its owner must not be polling right now (a sitting player is never displaced). */
  reclaimSeat(r: Room, u: User | null): number | null {
    if (!u || !u.isGuest || r.status === 'over') return null;
    const on = this.online.get(r.code);
    const nm = u.name.trim().toLowerCase();
    for (let i = 0; i < r.seats.length; i++) {
      const s = r.seats[i];
      if (s.bot || !s.isGuest || s.userId === u.id) continue;
      if (s.name.trim().toLowerCase() !== nm) continue;
      if (s.userId > 0 && on?.get(s.userId)) continue; // that seat is still actively polling: don't steal it
      return i;
    }
    return null;
  }

  /** Reclaim the offline guest seat that matches this guest's name (cookie lost -> new guest id). Null = ok / error. */
  rejoin(r: Room, u: User): string | null {
    if (this.seatOf(r, u) !== null) return null; // already seated
    if (r.status === 'over') return 'This game is already over';
    const i = this.reclaimSeat(r, u);
    if (i === null) return 'No seat to rejoin — ask the host for a fresh invite';
    r.seats[i].userId = u.id;
    this.save(r);
    return null;
  }

  leave(r: Room, u: User) {
    if (r.status === 'over') return; // nothing to give up; the client just navigates away
    if (r.status === 'playing') {
      // Mid-game leave: the seat is handed to a bot so the others can finish. Last human out (or a daily) ends the room.
      const i = this.seatOf(r, u); if (i === null) return;
      const rest = r.seats.filter((s, j) => j !== i && !s.bot);
      if (r.daily || !rest.length) { this.rooms.delete(r.code); this.store.deleteRoom(r.code); this.onChange(r.code); return; }
      const nm = `${r.seats[i].name} (bot)`;
      r.seats[i] = { userId: -(100 + i), name: nm, isGuest: true, bot: r.settings.botLevel };
      if (r.state) r.state.players[i].name = nm;
      if (r.host === u.id) r.host = rest[0].userId;
      r.botDue = null; delete r.botKey;
      this.touchTimer(r); this.save(r); return;
    }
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

  private gameOpts(r: Room) {
    return { vpTarget: r.settings.scenario === 'base' && !r.settings.ck ? r.settings.vpTarget : undefined, scenario: r.settings.scenario, ck: !!r.settings.ck, rollForFirst: true, ...(r.settings.maxPlayers >= 5 ? { ...(r.settings.classicSbp ? { classicSbp: true } : {}), ...(r.settings.beginnerBoard ? { beginnerBoard: true } : {}), ...(r.settings.randomHarbors ? { randomHarbors: true } : {}) } : {}) };
  }

  /** Pre-game map reshuffle: while nobody has placed anything, every human seat can vote; unanimous = a fresh seeded game, same seats/settings. */
  reshuffle(r: Room, u: User, seed = randomInt(1, 2 ** 31)): string | null {
    const seat = this.seatOf(r, u); if (seat === null) return 'Only players can vote';
    if (r.status !== 'playing' || !r.state || r.daily) return 'Nothing to reshuffle';
    if (!this.canReshuffle(r)) return 'Too late — someone already placed a piece';
    const votes = new Set(r.reshuffle ?? []);
    if (votes.has(seat)) votes.delete(seat); else votes.add(seat);
    const humans = r.seats.map((x, i) => (x.bot ? -1 : i)).filter(i => i >= 0);
    if (humans.every(i => votes.has(i))) {
      const names = r.seats.map(x => x.name), opts = this.gameOpts(r);
      r.state = newGame(seed, names, opts); r.replay = newReplay(seed, names, opts);
      r.reshuffle = []; r.timerKey = ''; r.botDue = null; delete r.botKey; r.stalls = 0;
      this.touchTimer(r);
    } else r.reshuffle = [...votes];
    this.save(r); return null;
  }
  canReshuffle(r: Room): boolean {
    const s = r.state;
    return r.status === 'playing' && !!s && !r.daily && s.phase === 'setup' && s.setup.index === 0 && !s.setup.lastVertex && !Object.values(s.buildings).some(Boolean);
  }

  start(r: Room, u: User, seed = randomInt(1, 2 ** 31)): string | null {
    if (r.host !== u.id) return 'Only the host can start';
    if (r.status !== 'lobby') return 'Already started';
    if (r.seats.length + r.settings.bots < minPlayers(r.settings.maxPlayers)) return r.settings.maxPlayers === 2 ? 'Need 2 players (add a bot?)' : r.settings.maxPlayers >= 5 ? 'Need at least 5 players for a 5-6 player game (add bots?)' : 'Need at least 3 players (add bots?)';
    const BOT_NAMES = roomBotNames(r.code, r.settings.bots, r.settings.botNames);
    for (let i = 0; i < r.settings.bots; i++) r.seats.push({ userId: -(i + 1), name: `${BOT_NAMES[i]} (bot)`, isGuest: true, bot: r.settings.botLevel });
    // Seafarers scenarios carry their own VP target; the base game uses the lobby setting. First player is decided by a dice roll.
    const names = r.seats.map(s => s.name);
    const opts = this.gameOpts(r);
    r.state = newGame(seed, names, opts);
    r.replay = newReplay(seed, names, opts);
    r.status = 'playing'; r.timerKey = ''; this.touchTimer(r); this.save(r); return null;
  }

  /** Rematch: a seated human resets a finished game back to a fresh lobby in the same room. Seats/settings/host/bot settings are kept,
   *  bot seats are dropped (start() re-adds them from settings.bots), human seat order rotates by one so the first seat changes.
   *  Stats were already recorded once in finish(); recorded is re-armed for the next game. A second tap on an already-reset room is a no-op. */
  rematch(r: Room, u: User): string | null {
    const seat = this.seatOf(r, u); if (seat === null) return 'Only players can start a rematch';
    if (r.daily) return 'The daily game cannot be replayed';
    if (r.status === 'lobby') return null;
    if (r.status !== 'over') return 'Game is not over yet';
    const humans = r.seats.filter(s => !s.bot);
    if (humans.length > 1) humans.push(humans.shift()!);
    r.seats = humans; r.state = null; r.replay = null; r.status = 'lobby'; r.chat = [];
    r.deadline = null; r.timerKey = ''; r.recorded = false; r.stalls = 0; r.botDue = null; delete r.botKey;
    this.save(r); return null;
  }

  act(r: Room, u: User, action: Action): string | null {
    if (r.status !== 'playing' || !r.state) return 'Game is not running';
    const seat = this.seatOf(r, u); if (seat === null) return 'You are not in this game';
    if (!action || typeof action !== 'object' || typeof (action as any).type !== 'string') return 'Bad action';
    if ((action as any).type === 'playerTrade') return 'Use propose/accept'; // atomic trade is hot-seat only
    if (actorFor(r.state, action) !== seat) return 'Not your turn';
    return this.applyAction(r, action);
  }

  private applyAction(r: Room, action: Action, deferSave = false): string | null {
    const res = apply(r.state!, action);
    if (!res.ok) return res.error;
    if (r.daily && action.type === 'roll' && actorFor(r.state!, action) === 0) r.daily.turns++;
    r.state = res.state;
    if (r.replay) { if (r.replay.actions.length < MAX_REPLAY_ACTIONS) r.replay.actions.push(action); else r.replay = null; } // too long: no replay rather than an oversized room
    if (r.state.phase === 'over') this.finish(r);
    this.touchTimer(r); if (!deferSave) this.save(r); return null;
  }

  private finish(r: Room) {
    r.status = 'over'; r.deadline = null;
    if (!r.recorded) { r.recorded = true; r.seats.forEach((s, i) => this.store.recordResult(s.userId, r.state!.winner === i)); }
  }

  /** Humans the game is waiting on right now: pending actors, plus human targets (no answer yet) of a bot's open offer. */
  private humanBlockers(r: Room): number[] {
    const st = r.state; if (!st || r.status !== 'playing') return [];
    const out = pendingActors(st).slice();
    if (st.trade && st.phase === 'main' && r.seats[st.trade.from]?.bot) for (const p of st.trade.to) if (!st.trade.responses[p]) out.push(p);
    return out.filter(p => r.seats[p] && !r.seats[p].bot && r.seats[p].userId > 0);
  }

  /** F-006: the first blocking human who has been offline long enough to show a banner (needs per-request presence from roomOp). */
  stall(r: Room): RoomView['stall'] {
    const seen = this.seenAt.get(r.code); if (!seen) return null;
    for (const p of this.humanBlockers(r)) {
      const off = this.now() - (seen.get(r.seats[p].userId) ?? 0);
      if (off >= STALL_WARN_MS) return { seat: p, offlineMs: off, skippable: off >= STALL_SKIP_MS };
    }
    return null;
  }

  private autoFor(st: GameState, seat: number): Action | null {
    if (st.phase === 'discard') return st.discards[seat] ? autoMove({ ...st, discards: { [seat]: st.discards[seat] } }) : null;
    if (st.phase === 'gold') return autoMove({ ...st, sf: { ...st.sf, gold: { [seat]: st.sf.gold[seat] } } });
    if (st.trade && st.phase === 'main' && st.current !== seat) return { type: 'respondTrade', player: seat, response: 'reject' };
    return autoMove(st);
  }

  /** F-006: any seated human may auto-play the offline blocking seat's moves (its whole turn / debt) once it has been offline for STALL_SKIP_MS. */
  skip(r: Room, u: User): string | null {
    if (r.status !== 'playing' || !r.state) return 'Game is not running';
    if (this.seatOf(r, u) === null) return 'You are not in this game';
    const first = this.stall(r);
    if (!first || !first.skippable) return first ? 'Not offline long enough yet' : 'Nobody is offline';
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const b = this.stall(r);
      if (!b || !b.skippable || b.seat !== first.seat) break;
      const a = this.autoFor(r.state, b.seat);
      if (!a || this.applyAction(r, a, true)) break;
      n++;
      if (r.status !== 'playing') break;
    }
    if (!n) return 'Could not skip right now';
    r.state!.log.push(`${r.seats[first.seat].name} was offline — a move was played for them.`);
    this.save(r); return null;
  }

  private touchTimer(r: Room) {
    const s = r.state; if (!s || r.status !== 'playing' || !r.settings.turnTimer) { r.deadline = null; return; }
    const key = `${s.phase}|${s.current}|${s.setup.index}|${s.setup.step}|${s.turn}|${Object.keys(s.discards).join(',')}|${s.sf.portTurn}|${s.ck ? s.ck.queue.map(q => q.kind + q.player).join(',') : ''}`;
    if (key !== r.timerKey) { r.timerKey = key; r.deadline = this.now() + r.settings.turnTimer * 1000; }
  }

  private botLevels(r: Room): Record<number, BotLevel> {
    const levels: Record<number, BotLevel> = {}; r.seats.forEach((s, i) => { if (s.bot) levels[i] = s.bot; }); return levels;
  }

  /** Which bot (if any) owes the next move — pending actor, a bot target of a human's trade offer, or the responder/
   * proposer side of a bot's own open offer. null while a human target still has to answer a bot's offer (the human
   * sees the incoming-offer banner; no bot is "thinking" and no stall fallback may fire). */
  private botSeat(r: Room): number | null {
    const st = r.state; if (!st || r.status !== 'playing') return null;
    const levels = this.botLevels(r); if (!Object.keys(levels).length) return null;
    // an open offer proposed by a bot: bot targets answer first, then the proposer confirms/cancels
    if (st.trade && st.phase === 'main' && levels[st.trade.from] !== undefined) return botTradeSeat(st, levels);
    for (const p of pendingActors(st)) if (levels[p] !== undefined) return p;
    const t = st.trade;
    if (t && st.phase === 'main' && levels[t.from] === undefined) {
      for (const p of t.to) if (levels[p] !== undefined && tradeResponses(st, p).length > 0) return p;
    }
    return null;
  }

  /**
   * One paced bot action per room. The room stores the due time of the next bot action (`botDue`) plus the decision
   * point it belongs to (`botKey`): when a new bot decision point appears the bot "thinks" (thinkMin..thinkMax ms), and
   * after each action the next due time is pushed by the action's spacing (roll: ~700 ms so the dice are seen, endTurn:
   * next bot's thinking pause, everything else: stepMin..stepMax ms). Nothing happens before the due time, so polling
   * clients observe each intermediate state. Bots use the same apply() path as humans; failures fall back to autoMove
   * after 3 due attempts. FAST_PACE makes all delays 0 (tests/bench).
   */
  botStep(r: Room): boolean {
    if (r.status !== 'playing' || !r.state) return false;
    const levels = this.botLevels(r);
    if (!Object.keys(levels).length) return false;
    const st = r.state;
    const key = botTurnKey(st);
    const seat = this.botSeat(r);
    if (seat === null) { // nobody bot-pending: drop any stale due time
      if (r.botDue != null || (r.botKey !== undefined && r.botKey !== key)) { r.botKey = key; r.botDue = null; this.save(r); }
      return false;
    }
    if (r.botKey !== key || r.botDue == null) { // a bot's turn/decision just started: think first
      r.botKey = key; r.botDue = this.now() + this.thinkDelay(); r.stalls = 0;
      if (!this.fastMode()) { this.save(r); return false; } // fast mode: delay 0 -> act immediately
    }
    if (this.now() < r.botDue) return false; // not due yet — clients keep seeing the current state

    let step: { player: number; action: Action } | null = null;
    try { step = nextBotStep(st, levels, this.botRnd); } catch { step = null; }
    if (step) {
      if (!this.applyAction(r, step.action, true)) {
        // Trade answers land together: once one bot answers an open offer, every other bot target answers in the same step.
        if (step.action.type === 'respondTrade') {
          for (let g = 0; g < 6 && r.state!.trade && r.state!.phase === 'main'; g++) {
            let nx: { player: number; action: Action } | null = null;
            try { nx = nextBotStep(r.state!, levels, this.botRnd); } catch { nx = null; }
            if (!nx || nx.action.type !== 'respondTrade' || this.applyAction(r, nx.action, true)) break;
          }
        }
        r.stalls = 0;
        r.botKey = botTurnKey(r.state!);
        // no due time when the action leaves nobody bot-pending (e.g. a bot offer now waits on a human target)
        r.botDue = r.state!.phase === 'over' || this.botSeat(r) === null ? null : this.now() + this.delayAfter(step.action);
        this.save(r); return true;
      }
    }
    // due but no move / rejected: count a stall and eventually force an auto move
    r.stalls = (r.stalls ?? 0) + 1;
    if (r.stalls >= 3) {
      const a = autoMove(st);
      if (a && !this.applyAction(r, a, true)) {
        r.stalls = 0;
        r.botKey = botTurnKey(r.state!);
        r.botDue = r.state!.phase === 'over' ? null : this.now() + this.delayAfter(a);
        this.save(r); return true;
      }
    }
    r.botDue = this.now() + (this.fastMode() ? 0 : 300); // retry shortly (and don't spin inside advance)
    this.save(r); return false;
  }

  /**
   * Serverless auto-advance: expire turn timers and let bots act until the next human decision
   * or a step/time budget runs out. Called on every API read/write for a room (no setInterval on Vercel).
   * Paced mode performs at most ONE bot action per call so every step is returned to polling clients;
   * fast mode (delay 0) keeps looping until a human must decide or the budget runs out.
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
      if (moved) { n++; if (!this.fastMode()) break; continue; }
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
      canRejoin: this.reclaimSeat(r, u) !== null,
      game: r.state ? viewFor(r.state, seat) : null, chat: r.chat, deadline: r.deadline, now: this.now(),
      botDue: r.status === 'playing' ? r.botDue ?? null : null, botSeat: this.botSeat(r),
      stall: this.stall(r), daily: r.daily ?? null,
      reshuffle: this.canReshuffle(r) ? { votes: r.reshuffle ?? [], needed: r.seats.filter(x => !x.bot).length } : null,
    };
  }

  publicList() {
    return [...this.rooms.values()].filter(r => r.settings.isPublic && r.status === 'lobby' && r.seats.length + r.settings.bots < r.settings.maxPlayers)
      .map(r => ({ code: r.code, host: r.seats[0].name, players: r.seats.length, maxPlayers: r.settings.maxPlayers, scenario: r.settings.scenario,
        scenarioName: r.settings.ck ? 'Cities & Knights' : r.settings.scenario === 'base' ? 'Base game' : SCENARIOS[r.settings.scenario as Exclude<ScenarioId, 'base'>].name,
        vpTarget: r.settings.ck ? ckVpTarget(r.settings.scenario) : r.settings.scenario === 'base' ? r.settings.vpTarget : SCENARIOS[r.settings.scenario as Exclude<ScenarioId, 'base'>].vp }));
  }
  mine(u: User) {
    return [...this.rooms.values()].filter(r => this.seatOf(r, u) !== null && r.status !== 'over')
      .map(r => ({ code: r.code, status: r.status, players: r.seats.map(s => s.name) }));
  }
}

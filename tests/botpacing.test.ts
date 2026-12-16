import { describe, it, expect } from 'vitest';
import { Store } from '../server/db';
import { BOT_PACE, FAST_PACE, Hub, type Room } from '../server/hub';
import { MemoryBackend } from '../server/memory-backend';
import { createRoomOp, roomOp } from '../server/room-service';
import { apply, autoMove, actorFor, newGame, RESOURCES, type GameState } from '../src/engine';
import { pendingActors } from '../src/bots';

// Bots are human-paced: every bot action waits for a due time stored in room state (botDue), so polling clients see
// each step (thinking -> roll + dice -> production/robber -> build/dev -> end turn) instead of all-at-once.
// Mock clock: the hub's now() is a variable we move by hand.

function bootPaced() {
  const store = new Store(':memory:');
  const clock = { now: 1_000_000 };
  const hub = new Hub(store, () => clock.now, BOT_PACE);
  const host = store.createGuest('Hugh');
  return { store, hub, host, clock };
}

type Kind = 'roll' | 'endTurn' | 'other';
function classify(before: GameState, after: GameState): Kind {
  const lines = after.log.slice(before.log.length);
  if (lines.some(l => / rolls \d+\./.test(l))) return 'roll';
  if (before.phase === 'main' && after.turn === before.turn + 1) return 'endTurn'; // setup completion also sets turn=1
  return 'other';
}

describe('bot pacing: due-time delays in room state (hub, mock clock)', () => {
  it('BOT-PACE-01 bot turns are human-paced: think ~1-1.5s, roll visible 700ms, steps 0.8-1.5s, endTurn after ~1s', () => {
    const { hub, host, clock } = bootPaced();
    // pick a seed where a bot (not seat 0) places first
    let room: Room | undefined, seed = 0;
    for (let i = 1; i <= 80 && !room; i++) {
      const r = hub.create(host, { maxPlayers: 3, bots: 2, botLevel: 'smart' });
      expect(hub.start(r, host, i)).toBeNull();
      if (r.state!.first !== 0) { room = r; seed = i; }
    }
    expect(room).toBeTruthy();

    const T0 = clock.now;
    const log0 = room!.state!.log.length;
    expect(hub.advance(room!)).toBe(0); // new decision point: the bot starts thinking, nothing else happens
    expect(room!.state!.log.length).toBe(log0);
    expect(room!.botDue).toBeGreaterThanOrEqual(T0 + BOT_PACE.thinkMin);
    expect(room!.botDue).toBeLessThanOrEqual(T0 + BOT_PACE.thinkMax);
    expect(hub.view(room!, host).botSeat).toBe(room!.state!.first); // "Ada is thinking…"
    expect(hub.view(room!, host).botDue).toBe(room!.botDue);

    const gaps: Record<Kind, number[]> = { roll: [], endTurn: [], other: [] };
    let botActions = 0, humanActions = 0;
    for (let i = 0; i < 600 && room!.status === 'playing'; i++) {
      const st = room!.state!;
      const actors = pendingActors(st);
      // the human (seat 0) plays instantly whenever it is their move — no human pacing involved
      if (actors.includes(0)) {
        const a = autoMove(st);
        if (a && actorFor(st, a) === 0) {
          expect(hub.act(room!, host, a)).toBeNull(); humanActions++;
          expect(hub.advance(room!)).toBe(0); // a fresh human action never makes a bot act in the same instant
          if (room!.status === 'playing' && room!.botDue != null) {
            expect(room!.botDue).toBeGreaterThanOrEqual(clock.now + BOT_PACE.thinkMin);
            expect(room!.botDue).toBeLessThanOrEqual(clock.now + BOT_PACE.thinkMax);
          }
        }
        continue;
      }
      if (room!.botDue == null) break; // no bot pending and no human pending: nothing to drive
      // before the due time a poll must not move anything
      if (room!.botDue - 1 >= clock.now) {
        clock.now = room!.botDue - 1;
        const l0 = room!.state!.log.length; const v0 = room!.v; const k0 = room!.botKey;
        expect(hub.advance(room!)).toBe(0);
        expect(room!.state!.log.length).toBe(l0); expect(room!.v).toBe(v0); expect(room!.botKey).toBe(k0);
      }
      // at the due time exactly one bot action happens
      clock.now = Math.max(clock.now, room!.botDue);
      const before = room!.state!;
      expect(hub.advance(room!)).toBe(1);
      const after = room!.state!;
      const kind = classify(before, after);
      botActions++;
      if (kind === 'roll') {
        const rollLine = after.log.slice(before.log.length).find(l => / rolls \d+\./.test(l))!;
        expect(rollLine).toMatch(/\(bot\) rolls \d+\./); // bot roll is in the log for everyone
      }
      if (room!.botDue != null) {
        const gap = room!.botDue - clock.now;
        gaps[kind].push(gap);
        if (kind === 'roll') expect(gap).toBe(BOT_PACE.roll); // dice stay visible ~700 ms before the next action
        else if (kind === 'endTurn') { expect(gap).toBeGreaterThanOrEqual(BOT_PACE.thinkMin); expect(gap).toBeLessThanOrEqual(BOT_PACE.thinkMax); }
        else { expect(gap).toBeGreaterThanOrEqual(BOT_PACE.stepMin); expect(gap).toBeLessThanOrEqual(BOT_PACE.stepMax); }
      }
    }
    expect(humanActions).toBeGreaterThan(0);
    expect(botActions).toBeGreaterThan(4);
    expect(gaps.roll.length).toBeGreaterThan(0); // saw a bot roll
    expect(gaps.endTurn.length + gaps.other.length).toBeGreaterThan(0);
    expect(seed).toBeGreaterThan(0);
  });

  it('BOT-PACE-02 fast mode (delay 0) acts immediately and advances a whole bot turn in one call', () => {
    const store = new Store(':memory:'); const clock = { now: 500_000 };
    const hub = new Hub(store, () => clock.now, FAST_PACE);
    const host = store.createGuest('Hugh');
    let room: Room | undefined, seed = 0;
    for (let i = 1; i <= 80 && !room; i++) {
      const r = hub.create(host, { maxPlayers: 3, bots: 2, botLevel: 'smart' });
      expect(hub.start(r, host, i)).toBeNull();
      if (r.state!.first !== 0) { room = r; seed = i; }
    }
    expect(room).toBeTruthy();
    const snap = (r: typeof room) => JSON.stringify({ i: r!.state!.setup.index, s: r!.state!.setup.step, setting: Object.keys(r!.state!.buildings).length, turn: r!.state!.turn });
    const s0 = snap(room);
    expect(hub.advance(room!)).toBeGreaterThan(1); // bots act right away, no wait
    expect(snap(room)).not.toBe(s0);
    // fast bots run until a human must decide; no due time is left pending
    expect(pendingActors(room!.state!).includes(0)).toBe(true);
    expect(room!.botDue).toBeNull();
    expect(seed).toBeGreaterThan(0);
  });
});

describe('bot pacing: serverless polling only advances when due (roomOp, mock clock)', () => {
  it('BOT-PACE-03 GET /api/room polls return {unchanged} before botDue and apply one bot step at botDue', async () => {
    const b = new MemoryBackend();
    const host = await b.createGuest('HostPace');
    const code = (await createRoomOp(b, host, { maxPlayers: 3, bots: 2, botLevel: 'smart' })).body.code;
    let now = 5_000_000;
    const started = await roomOp(b, code, host, { t: 'start' }, { now });
    expect(started.body.error).toBeUndefined();
    let v: number = started.body.v, p: string = started.body.p;
    let roomView = started.body.room;

    let steps = 0, unchangedBeforeDue = 0, sawThinking = 0;
    let lastHuman = true; // the room just started: a bot's first decision point gets a full thinking pause
    for (let i = 0; i < 500 && roomView.status === 'playing' && steps < 8; i++) {
      const { json } = await b.getRoomWithSeen(code);
      const st: GameState = JSON.parse(json!).state;
      const actors = pendingActors(st);
      if (actors.includes(0)) {
        const a = autoMove(st)!;
        expect(actorFor(st, a)).toBe(0);
        const r = await roomOp(b, code, host, { t: 'action', action: a }, { now });
        expect(r.body.error).toBeUndefined();
        v = r.body.v; p = r.body.p; roomView = r.body.room; lastHuman = true;
        continue;
      }
      const due: number | null = roomView.botDue;
      expect(typeof due).toBe('number');
      expect(roomView.botSeat).not.toBeNull();
      if (lastHuman) { // new decision point: the bot thinks for 1-1.5s first
        expect(due!).toBeGreaterThanOrEqual(now + BOT_PACE.thinkMin);
        expect(due!).toBeLessThanOrEqual(now + BOT_PACE.thinkMax);
        sawThinking++;
      } else { // next step of the same bot turn: roll gap 700ms, otherwise 0.8-1.5s
        expect(due!).toBeGreaterThanOrEqual(now + BOT_PACE.roll);
        expect(due!).toBeLessThanOrEqual(now + BOT_PACE.stepMax);
      }
      // polling before the due time: nothing happens, payload is skipped as unchanged
      const early = await roomOp(b, code, host, null, { now: due! - 1, clientV: v, clientP: p });
      expect(early.body).toEqual({ v, p, unchanged: true });
      unchangedBeforeDue++;
      // at the due time exactly one bot action happens and a new due time is stored
      now = due!;
      const beforeLog = st.log.length;
      const at = await roomOp(b, code, host, null, { now, clientV: v, clientP: p });
      expect(at.body.unchanged).toBeUndefined();
      expect(at.body.v).toBeGreaterThan(v);
      v = at.body.v; p = at.body.p; roomView = at.body.room;
      const after: GameState = JSON.parse((await b.getRoomWithSeen(code)).json!).state;
      expect(after.log.length - beforeLog).toBeLessThanOrEqual(2); // one action (roll + its production line at most)
      if (roomView.status === 'playing' && roomView.botDue != null) expect(roomView.botDue).toBeGreaterThan(now);
      lastHuman = false;
      steps++;
    }
    expect(sawThinking).toBeGreaterThan(0);
    expect(unchangedBeforeDue).toBeGreaterThan(0);
    expect(steps).toBeGreaterThanOrEqual(5); // bot-only progress arrives one action per poll, not all at once
  });
});

describe('production is visible in the game log', () => {
  it('a producing roll logs "Production: <name> gets N <resource>"', () => {
    let found = false;
    for (let seed = 1; seed < 80 && !found; seed++) {
      let s = newGame(seed, ['Ann', 'Ben', 'Cid']);
      for (let i = 0; i < 16 && s.phase !== 'roll'; i++) { const a = autoMove(s)!; const r = apply(s, a); if (!r.ok) throw new Error(r.error); s = r.state; }
      if (s.phase !== 'roll') continue;
      const before = s.players.map(p => ({ ...p.hand }));
      const r = apply(s, { type: 'roll' }); if (!r.ok) throw new Error(r.error);
      s = r.state;
      const gained = s.players.some((p, idx) => RESOURCES.some(x => p.hand[x] > before[idx][x]));
      if (!gained) continue;
      found = true;
      const line = s.log.find(l => l.startsWith('Production:'))!;
      expect(line).toBeTruthy();
      expect(line).toMatch(/^Production: (Ann|Ben|Cid) gets \d+ (brick|lumber|wool|grain|ore)(, \d+ (brick|lumber|wool|grain|ore))*/);
      // the roll itself is in the log too
      expect(s.log.some(l => / rolls (?!7)\d+\./.test(l))).toBe(true);
    }
    expect(found).toBe(true);
  });
});

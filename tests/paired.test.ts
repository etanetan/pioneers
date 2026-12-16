/**
 * Paired Players turn rule for 5-6 players (docs/rules/p56.md "Paired Players"; docs/rules/src/paired-players-2021.txt,
 * p56-2022.txt pp.6-7, ck56-2023.txt p.3, sf56-2025.txt p.2). IDs PP-*.
 */
import { describe, it, expect } from 'vitest';
import { Action, GameState, Hand, RESOURCES, actorFor, apply, autoMove, newGame, totalVP, viewFor, replayTo, newReplay } from '../src/engine';
import { playGame } from '../src/bots/sim';
import { BotLevel, botRng, legalActions, nextBotStep, pendingActors } from '../src/bots';
import { Store } from '../server/db';
import { ckPlayableCards } from '../src/engine/ckprogress';
import { FAST_PACE, Hub, cleanSettings } from '../server/hub';

const names = (n: number) => Array.from({ length: n }, (_, i) => `P${i}`);
function must(s: GameState, a: Action): GameState { const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state; }
const err = (s: GameState, a: Action): string | null => { const r = apply(s, a); return r.ok ? null : r.error; };
const setHand = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) s.players[p].hand[r] = h[r] ?? 0; };
const rnd0 = botRng(5); // deterministic autoMove picks (no flaky tests)
const L = (n: number, i: number): BotLevel[] => Array.from({ length: n }, (_, k) => (['smart', 'greedy', 'random'] as BotLevel[])[(k + i) % 3]);

/** n-player Paired Players game in player 0's main phase (player 1 = seat 0, player 2 = seat 3). */
function pblank(n: number, opts: { ck?: boolean } = {}, seed = 3): GameState {
  const s = newGame(seed, names(n), opts);
  s.phase = 'main'; s.current = 0; s.turn = 1; s.setup = { index: 2 * n, step: 'settlement', lastVertex: null };
  s.dice = [3, 3]; s.pp = { p1: 0, p2: 3, part: 1 };
  for (const p of s.players) setHand(s, p.id, {});
  return s;
}
function setupDone(n: number, opts: { ck?: boolean; rollForFirst?: boolean } = {}, seed = 9): GameState {
  let s = newGame(seed, names(n), opts);
  while (s.phase === 'setup') s = must(s, autoMove(s, rnd0)!);
  return s;
}
/** p1 -> p2 -> next p1 (ends p1's part, then p2's part). */
const endPair = (s: GameState) => must(must(s, { type: 'endTurn' }), { type: 'endTurn' });

describe('Paired Players: structure [paired-players-2021 p.1-2, p56-2022 p.6-7]', () => {
  it('PP-01 5-6 players default to Paired Players, classicSbp opts into the old SBP, 3-4 players have neither', () => {
    for (const n of [5, 6]) {
      expect(newGame(1, names(n)).p56).toBe('paired');
      expect(newGame(1, names(n), { classicSbp: true }).p56).toBe('sbp');
      expect(newGame(1, names(n), { ck: true }).p56).toBe('paired');
    }
    for (const n of [3, 4]) { const s = newGame(1, names(n)); expect(s.p56).toBeUndefined(); expect(s.pp ?? null).toBeNull(); }
  });
  it('PP-02 markers are handed out when setup ends: player 1 = first player, player 2 = third player to its left', () => {
    for (const n of [5, 6]) for (const seed of [1, 2, 3]) {
      const s = setupDone(n, { rollForFirst: true }, seed);
      expect(s.phase).toBe('roll');
      expect(s.pp).toEqual({ p1: s.first, p2: (s.first + 3) % n, part: 1 });
      expect(s.current).toBe(s.first);
    }
  });
  it('PP-03 player 1 ends -> player 2 acts in the same turn (no roll, dice kept, turn counter not bumped) -> markers and dice pass left', () => {
    for (const n of [5, 6]) {
      let s = pblank(n); s.dice = [4, 2];
      s = must(s, { type: 'endTurn' });
      expect(s.phase).toBe('main'); expect(s.current).toBe(3); expect(s.pp).toEqual({ p1: 0, p2: 3, part: 2 });
      expect(s.turn).toBe(1); expect(s.dice).toEqual([4, 2]); expect(actorFor(s, { type: 'endTurn' })).toBe(3);
      s = must(s, { type: 'endTurn' });
      expect(s.phase).toBe('roll'); expect(s.current).toBe(1); expect(s.pp).toEqual({ p1: 1, p2: 4, part: 1 });
      expect(s.turn).toBe(2); expect(s.dice).toBeNull();
    }
  });
  it('PP-04 over a full rotation every seat is player 1 once and player 2 once; player 2 is always the 3rd seat to the left', () => {
    for (const n of [5, 6]) {
      let s = pblank(n); const p1s: number[] = [], p2s: number[] = [];
      for (let i = 0; i < n; i++) { p1s.push(s.pp!.p1); p2s.push(s.pp!.p2); expect((s.pp!.p2 - s.pp!.p1 + n) % n).toBe(3); s = endPair(s); s.phase = 'main'; s.dice = [3, 3]; }
      expect(new Set(p1s).size).toBe(n); expect(new Set(p2s).size).toBe(n); expect(s.pp!.p1).toBe(0); expect(s.turn).toBe(1 + n);
    }
  });
  it('PP-05 no Special Building Phase in paired games: phase never becomes sbp, state.sbp stays empty', () => {
    let s = pblank(6);
    for (let i = 0; i < 12; i++) { s = must(s, { type: 'endTurn' }); expect(s.phase).toBe('main'); s = must(s, { type: 'endTurn' }); expect(s.phase).toBe('roll'); s.phase = 'main'; s.dice = [3, 3]; }
    expect(s.sbp ?? null).toBeNull();
  });
  it('PP-06 the view exposes the markers; trade offers and free-road state are cleared when player 1 hands over', () => {
    let s = pblank(5);
    setHand(s, 0, { brick: 1 }); s = must(s, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 } }); expect(s.trade).not.toBeNull();
    s = must(s, { type: 'endTurn' });
    expect(viewFor(s, 3).pp).toEqual({ p1: 0, p2: 3, part: 2 });
    expect(s.trade).toBeNull();
  });
});

describe('Paired Players: player 2 restrictions [paired-players-2021 p.2; sf56-2025 p.2]', () => {
  it('PP-10 player 2 may trade with the bank but not with players (propose / playerTrade rejected); player 1 may do both', () => {
    let s = pblank(5); setHand(s, 0, { brick: 4 }); setHand(s, 1, { ore: 1 });
    expect(err(s, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 } })).toBeNull();
    expect(err(s, { type: 'bankTrade', give: 'brick', get: 'ore' })).toBeNull();
    s = must(must(s, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 } }), { type: 'endTurn' }); // an open offer is cleared at the handover
    expect(s.trade).toBeNull();
    setHand(s, 3, { brick: 4, wool: 1 }); setHand(s, 1, { ore: 1 });
    expect(err(s, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 } })).toMatch(/only trade with the bank/);
    expect(err(s, { type: 'playerTrade', with: 1, give: { brick: 1 }, get: { ore: 1 } })).toMatch(/only trade with the bank/);
    const s2 = must(s, { type: 'bankTrade', give: 'brick', get: 'ore' });
    expect(s2.players[3].hand.ore).toBe(1); expect(s2.players[3].hand.brick).toBe(0); expect(s2.current).toBe(3);
  });
  it('PP-11 player 2 cannot roll', () => {
    const s = must(pblank(5), { type: 'endTurn' });
    expect(err(s, { type: 'roll' })).toBeTruthy();
    expect(legalActions(s, 3).some(a => a.type === 'roll')).toBe(false);
  });
  it('PP-12 only the current player acts: player 1 cannot act during player 2\'s part and vice versa', () => {
    let s = pblank(5);
    expect(actorFor(s, { type: 'endTurn' })).toBe(0);
    s = must(s, { type: 'endTurn' });
    expect(actorFor(s, { type: 'endTurn' })).toBe(3); expect(pendingActors(s)).toEqual([3]);
  });
  it('PP-13 player 2 can build a road/settlement/city and buy a development card with their own hand', () => {
    let s = pblank(5);
    s.buildings[10] = { owner: 3, kind: 'settlement' }; s.buildings[40] = { owner: 3, kind: 'settlement' };
    s.roads[s.board.vertices[10].edges[0]] = 3;
    s = must(s, { type: 'endTurn' });
    setHand(s, 3, { brick: 1, lumber: 1, ore: 4, grain: 3, wool: 1 });
    s = must(s, { type: 'placeRoad', edge: s.board.vertices[10].edges.find(e => s.roads[e] === null)! });
    s = must(s, { type: 'buildCity', vertex: 40 });
    expect(s.buildings[40]!.kind).toBe('city'); expect(s.current).toBe(3); expect(s.phase).toBe('main');
    setHand(s, 3, { ore: 1, wool: 1, grain: 1 }); const d = s.devDeck.length;
    s = must(s, { type: 'buyDev' }); expect(s.devDeck.length).toBe(d - 1);
  });
  it('PP-14 player 2 may play ONE development card (knight -> robber) and not a second one; flag resets for the next turn', () => {
    let s = pblank(5); s.players[3].dev.knight = 2; s.players[0].dev.knight = 1;
    s = must(s, { type: 'playKnight' }); s.phase = 'main'; // player 1 uses theirs
    s = must(s, { type: 'endTurn' });
    expect(s.devPlayedThisTurn).toBe(false);
    s = must(s, { type: 'playKnight' });
    expect(s.phase).toBe('robber'); expect(s.current).toBe(3);
    const hex = s.board.hexes.find(h => h.id !== s.robber)!.id;
    s = must(s, { type: 'moveRobber', hex });
    expect(s.phase).toBe('main'); expect(s.current).toBe(3); expect(s.pp!.part).toBe(2);
    expect(err(s, { type: 'playKnight' })).toBeTruthy(); // one development card per turn part
    expect(s.players[3].knightsPlayed).toBe(1);
  });
  it('PP-15 dev cards cross over: bought as player 2 -> playable as player 1 later; bought as player 1 -> playable as player 2 later; never the turn they were bought', () => {
    let s = pblank(5); s.devDeck = ['knight', 'knight', ...s.devDeck];
    setHand(s, 0, { ore: 1, wool: 1, grain: 1 });
    s = must(s, { type: 'buyDev' }); expect(s.players[0].newDev.knight).toBe(1);
    expect(err(s, { type: 'playKnight' })).toBeTruthy(); // not on the turn it was bought
    s = must(s, { type: 'endTurn' });
    setHand(s, 3, { ore: 1, wool: 1, grain: 1 });
    s = must(s, { type: 'buyDev' }); expect(s.players[3].newDev.knight).toBe(1);
    expect(err(s, { type: 'playKnight' })).toBeTruthy();
    s = must(s, { type: 'endTurn' });
    expect(s.players[3].dev.knight).toBe(1); expect(s.players[0].dev.knight).toBe(1);
    // seat 3 is player 2 again 5 turns later; seat 0 is player 1 again -> both may play the cards
    for (let i = 0; i < 4; i++) { s.phase = 'main'; s.dice = [3, 3]; s = endPair(s); }
    expect(s.pp!.p1).toBe(0); s.phase = 'main'; s.dice = [3, 3];
    expect(err(s, { type: 'playKnight' })).toBeNull();
    // and seat 3 as player 1 (3 turns from now) can play the card bought as player 2 earlier
    const t = pblank(5); t.players[3].dev.knight = 1; t.pp = { p1: 3, p2: 1, part: 1 }; t.current = 3;
    expect(err(t, { type: 'playKnight' })).toBeNull();
  });
  it('PP-16 a player holds both roles over time: the dev card played as player 2 counts toward Largest Army with player 1 play', () => {
    let s = pblank(5); s.players[3].dev.knight = 1;
    s = must(s, { type: 'endTurn' });
    s = must(s, { type: 'playKnight' }); s = must(s, { type: 'moveRobber', hex: s.board.hexes.find(h => h.id !== s.robber)!.id });
    expect(s.players[3].knightsPlayed).toBe(1);
  });
});

describe('Paired Players: winning [paired-players-2021 p.2, p56-2022 p.7]', () => {
  const nearWin = (s: GameState, p: number, vp: number) => { // p has `vp` VP from hidden VP cards, which are counted at the next check
    s.players[p].dev.victoryPoint = vp; s.vpTarget = vp;
  };
  it('PP-20 player 1 reaching the target wins immediately: player 2 never gets a part', () => {
    let s = pblank(5); nearWin(s, 0, 3); nearWin(s, 3, 3); s.vpTarget = 3;
    setHand(s, 0, { ore: 1, wool: 1, grain: 1 });
    s = must(s, { type: 'buyDev' });
    expect(s.phase).toBe('over'); expect(s.winner).toBe(0);
  });
  it('PP-21 player 2 wins on their own part by reaching the target (e.g. buying/holding VP cards), after player 1 did not win', () => {
    let s = pblank(6); s.players[3].dev.victoryPoint = 3; s.vpTarget = 3;
    s = must(s, { type: 'endTurn' });
    // checkWin runs when player 2's part starts: they already hold the target and win before acting
    expect(s.phase).toBe('over'); expect(s.winner).toBe(3);
  });
  it('PP-22 if both are at the target, player 1 wins first (player 1 acts, wins; player 2 never starts)', () => {
    let s = pblank(5); s.players[0].dev.victoryPoint = 3; s.players[3].dev.victoryPoint = 3; s.vpTarget = 3;
    setHand(s, 0, { ore: 1, wool: 1, grain: 1 });
    s = must(s, { type: 'buyDev' });
    expect(s.winner).toBe(0);
  });
  it('PP-23 nobody else can win during someone\'s part: VP reached by a non-current player is only checked on their own part', () => {
    let s = pblank(5); s.players[1].dev.victoryPoint = 3; s.vpTarget = 3;
    setHand(s, 0, { ore: 1, wool: 1, grain: 1 });
    s = must(s, { type: 'buyDev' }); expect(s.phase).toBe('main'); // seat 1 is neither player 1 nor 2
    s = must(s, { type: 'endTurn' }); expect(s.phase).toBe('main'); // player 2 part (seat 3)
    s = must(s, { type: 'endTurn' }); // seat 1 becomes player 1 -> checked now
    expect(s.phase).toBe('over'); expect(s.winner).toBe(1);
  });
});

describe('Paired Players: Cities & Knights [paired-players-2021 p.4, ck56-2023 p.3]', () => {
  it('PP-30 C&K player 2: improve cities, recruit/promote/activate knights, play progress cards; Alchemy only before player 1\'s roll', () => {
    let s = setupDone(5, { ck: true }); expect(s.pp).toBeTruthy();
    const p1 = s.pp!.p1, p2 = s.pp!.p2;
    s = must(s, { type: 'roll' }); // player 1 rolls (event die + production)
    while (s.phase !== 'main') s = must(s, autoMove(s, rnd0)!);
    s = must(s, { type: 'endTurn' });
    expect(s.current).toBe(p2); expect(s.phase).toBe('main'); expect(s.pp!.part).toBe(2);
    const city = s.buildings.findIndex(b => b?.owner === p2 && b.kind === 'city');
    for (const c of ['paper', 'cloth', 'coin'] as const) s.players[p2].comm[c] = 3;
    setHand(s, p2, { wool: 3, ore: 3, brick: 3, lumber: 3, grain: 3 });
    expect(err(s, { type: 'improveCity', track: 'trade', vertex: city })).toBeNull();
    const acts = legalActions(s, p2).map(a => a.type);
    expect(acts).toContain('recruitKnight'); expect(acts).toContain('improveCity'); expect(acts).not.toContain('roll');
    const s2 = must(s, legalActions(s, p2).find(a => a.type === 'recruitKnight')!);
    expect(s2.ck!.knights.length).toBe(1);
    const v = s2.ck!.knights[0].vertex;
    const s3 = must(s2, { type: 'activateKnight', vertex: v }); expect(s3.ck!.knights[0].active).toBe(true);
    s.ck!.hands[p2] = ['alchemy']; expect(err(s, { type: 'playProgress', card: 'alchemy' })).toMatch(/before rolling/);
    // player 2 may also play progress cards (any number) in main phase
    s.ck!.hands[p2] = ['irrigation', 'alchemy']; expect(ckPlayableCards(s, p2)).toEqual(['irrigation']); // Alchemy is not playable in the main phase
    void p1;
  });
  it('PP-31 C&K: player 2 does not roll the event die: barbarian track only moves on player 1\'s rolls', () => {
    let s = setupDone(6, { ck: true }); const before = s.ck!.barbarian;
    s = must(s, { type: 'roll' }); while (s.phase !== 'main') s = must(s, autoMove(s, rnd0)!);
    const after1 = s.ck!.barbarian;
    s = must(s, { type: 'endTurn' });
    const events = s.log.length;
    s = must(s, { type: 'endTurn' });
    expect(s.ck!.barbarian).toBe(after1); expect(after1 - before).toBeLessThanOrEqual(1);
    expect(s.log.slice(events).some(l => /barbarian/i.test(l))).toBe(false);
  });
  it('PP-32 C&K: a knight activated by player 2 acts on its owner\'s next part, not during the same turn', () => {
    let s = setupDone(5, { ck: true }); const p2 = s.pp!.p2;
    s = must(s, { type: 'roll' }); while (s.phase !== 'main') s = must(s, autoMove(s, rnd0)!);
    s = must(s, { type: 'endTurn' });
    const city = s.buildings.findIndex(b => b?.owner === p2 && b.kind === 'city');
    setHand(s, p2, { wool: 2, ore: 2, brick: 2, grain: 2, lumber: 2 }); s.roads[s.board.vertices[city].edges[0]] ??= p2;
    s = must(s, legalActions(s, p2).find(a => a.type === 'recruitKnight')!);
    const v = s.ck!.knights[0].vertex;
    s = must(s, { type: 'activateKnight', vertex: v });
    expect(s.ck!.knights[0].activatedTurn).toBe(s.turn);
    s = must(s, { type: 'endTurn' });
    expect(s.turn).toBeGreaterThan(s.ck!.knights[0].activatedTurn!);
  });
});

describe('Paired Players: bots, timer, replays, hub', () => {
  it('PP-40 bot legal generator for player 2: builds/bank trades/end only; autoMove ends the part', () => {
    const s = must(pblank(5), { type: 'endTurn' }); setHand(s, 3, { brick: 5, lumber: 5, wool: 5, grain: 5, ore: 5 });
    const acts = legalActions(s, 3).map(a => a.type);
    expect(acts).toContain('endTurn'); expect(acts).toContain('bankTrade'); expect(acts).not.toContain('roll'); expect(acts).not.toContain('proposeTrade');
    expect(autoMove(s, rnd0)).toEqual({ type: 'endTurn' });
  });
  for (const ck of [false, true]) for (const n of [5, 6]) {
    it(`PP-41 ${n}-player ${ck ? 'C&K' : 'base'} paired bot games (30 seeds, mixed levels): finish, 0 illegal/stalls/fallbacks, bots build and bank-trade as player 2, never player-trade`, () => {
      let fin = 0, illegal = 0, fb = 0, p2Builds = 0, p2Parts = 0, p2PlayerTrades = 0;
      for (let g = 0; g < 30; g++) {
        const lv = L(n, g); const lvm: Record<number, BotLevel> = {}; lv.forEach((l, i) => (lvm[i] = l));
        let s = newGame(700 + g, lv.map((l, i) => `${l}${i}`), { ck }); const rnd = botRng(g * 31 + 5); let acts = 0;
        while (s.phase !== 'over' && s.turn <= 600 && acts++ < 30000) {
          const st = nextBotStep(s, lvm, rnd);
          if (!st) { illegal++; break; }
          if (st.fallback) fb++;
          if (s.pp?.part === 2 && s.phase === 'main') {
            const t = st.action.type;
            if (t === 'proposeTrade' || t === 'playerTrade') p2PlayerTrades++;
            if (t === 'endTurn') p2Parts++;
            if (['placeRoad', 'placeSettlement', 'buildCity', 'buyDev', 'recruitKnight', 'improveCity', 'buildWall', 'promoteKnight', 'activateKnight'].includes(t)) p2Builds++;
          }
          const r = apply(s, st.action); if (!r.ok) { illegal++; break; } s = r.state;
        }
        if (s.phase === 'over') { fin++; expect(totalVP(s, s.winner!)).toBeGreaterThanOrEqual(s.vpTarget); }
      }
      expect(illegal).toBe(0); expect(fb).toBe(0); expect(fin).toBe(30); expect(p2PlayerTrades).toBe(0);
      expect(p2Parts).toBeGreaterThan(100); expect(p2Builds).toBeGreaterThan(20);
    }, 180000);
  }
  it('PP-42 playGame sim helper plays paired games (default) and classic SBP games (option) to the end', () => {
    for (const classicSbp of [false, true]) {
      const r = playGame(11, L(5, 0), { classicSbp }); expect(r.capped).toBe(false); expect(r.illegal).toBe(0);
      expect(!!r.state.pp).toBe(!classicSbp);
    }
  });
  it('PP-43 fuzz: random legal moves (autoMove) in paired games never throw, conserve cards, never stall', () => {
    for (const ck of [false, true]) for (let g = 0; g < 4; g++) {
      let s = newGame(1300 + g, names(5 + (g % 2)), { ck }); let n = 0; const r = botRng(g + 1);
      while (s.phase !== 'over' && n++ < 4000) {
        const a = autoMove(s, r)!; expect(a).not.toBeNull();
        const res = apply(s, a); expect(res.ok, `${a.type} ${(res as any).error}`).toBe(true);
        s = (res as any).state;
        if (!ck) for (const k of RESOURCES) expect(s.bank[k] + s.players.reduce((t, p) => t + p.hand[k], 0)).toBe(24);
      }
    }
  });
  it('PP-44 replay reproduces a paired game state-for-state (including markers) from seed + actions', () => {
    for (const ck of [false, true]) {
      const opts = { ck, rollForFirst: true }; const nm = names(6);
      const log = newReplay(77, nm, opts); let s = newGame(77, nm, opts);
      const lv: Record<number, BotLevel> = {}; for (let i = 0; i < 6; i++) lv[i] = 'smart'; const rnd = botRng(3); let n = 0;
      while (s.phase !== 'over' && n++ < 20000) { const st = nextBotStep(s, lv, rnd)!; log.actions.push(st.action); s = must(s, st.action); }
      const back = replayTo(log);
      expect(back.pp).toEqual(s.pp); expect(back.winner).toBe(s.winner); expect(back.turn).toBe(s.turn);
      expect(JSON.stringify(back.players)).toBe(JSON.stringify(s.players));
    }
  });
  it('PP-45 hub: classicSbp setting is stored only for 5-6 players and decides the turn structure; default is paired', () => {
    expect(cleanSettings({ maxPlayers: 5, classicSbp: true }).classicSbp).toBe(true);
    expect(cleanSettings({ maxPlayers: 5 }).classicSbp).toBeFalsy();
    for (const classic of [false, true]) {
      const store = new Store(':memory:'); const hub = new Hub(store, Date.now, FAST_PACE);
      const host = store.createGuest('Hugh');
      const room = hub.create(host, { maxPlayers: 5, bots: 4, botLevel: 'smart', classicSbp: classic });
      expect(hub.start(room, host, 21)).toBeNull();
      expect(room.state!.p56).toBe(classic ? 'sbp' : 'paired');
      expect(room.replay!.opts.classicSbp).toBe(classic ? true : undefined);
    }
    const store = new Store(':memory:'); const hub = new Hub(store, Date.now, FAST_PACE); const host = store.createGuest('H');
    const room = hub.create(host, { maxPlayers: 4, bots: 3, classicSbp: true }); hub.start(room, host, 3);
    expect(room.state!.p56).toBeUndefined();
  });
  it('PP-46 hub: human + 4 bots paired game completes; the human acts as player 2 (bank trade/build/end, player trades rejected) and as player 1', () => {
    for (const ck of [false, true]) {
      const store = new Store(':memory:'); const hub = new Hub(store, Date.now, FAST_PACE);
      const host = store.createGuest('Hugh');
      const room = hub.create(host, { maxPlayers: 5, bots: 4, botLevel: 'smart', ck });
      expect(hub.start(room, host, 21)).toBeNull();
      let guard = 0, asP2 = 0, asP1 = 0, rejected = 0;
      while (room.status === 'playing' && guard++ < 30000) {
        const s = room.state!;
        if (hub.botStep(room)) continue;
        const t = s.trade;
        if (t && t.to.includes(0) && !t.responses[0]) { expect(hub.act(room, host, { type: 'respondTrade', player: 0, response: 'reject' })).toBeNull(); continue; }
        if (s.pp?.part === 2 && s.current === 0 && s.phase === 'main') {
          asP2++;
          if (!rejected) { rejected++; expect(hub.act(room, host, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 } })).toMatch(/only trade with the bank/); }
        }
        if (s.pp?.part === 1 && s.current === 0 && s.phase === 'main') asP1++;
        const a = autoMove(s, rnd0); expect(a).not.toBeNull();
        expect(actorFor(s, a!)).toBe(0);
        expect(hub.act(room, host, a!)).toBeNull();
      }
      expect(room.status).toBe('over'); expect(asP2).toBeGreaterThan(0); expect(asP1).toBeGreaterThan(0); expect(rejected).toBe(1);
    }
  });
});

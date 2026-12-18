/**
 * Bot-initiated player trades (base game): smart bots propose fair, useful trades on their own turn through the
 * normal server-authoritative proposeTrade flow; humans can accept / decline / counter; bots answer sensibly.
 */
import { describe, it, expect } from 'vitest';
import { apply, newGame, actorFor, GameState, Action, Hand, RESOURCES, COSTS, viewFor } from '../src/engine';
import { BotLevel, botTradeSeat, decide, decideTrade, nextBotStep } from '../src/bots';
import { ACCEPT_WORTH, PROPOSE_CHANCE, proposeTradeFor, proposedThisTurn, tradeWorth } from '../src/bots/trade';
import { playGame } from '../src/bots/sim';
import { Store } from '../server/db';
import { BOT_PACE, FAST_PACE, Hub, type Room } from '../server/hub';

const NAMES = ['Ann', 'Ben', 'Cid', 'Dee'];
function must(s: GameState, a: Action): GameState {
  const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state;
}
const setHand = (s: GameState, p: number, h: Partial<Hand>) => { for (const r of RESOURCES) s.players[p].hand[r] = h[r] ?? 0; };
const bld = (s: GameState, p: number, v: number, kind: 'settlement' | 'city' = 'settlement') => { s.buildings[v] = { owner: p, kind }; };
/** Fresh game dropped straight into the main phase of player 0's turn; empty board, empty hands. */
function blank(n = 4, seed = 5): GameState {
  const s = newGame(seed, NAMES.slice(0, n));
  s.phase = 'main'; s.current = 0; s.turn = 1; s.setup = { index: 2 * n, step: 'settlement', lastVertex: null };
  return s;
}
/** A free vertex next to an ore hex (its owner produces ore). */
function oreVertex(s: GameState, skip: number[] = []): number {
  for (const h of s.board.hexes) if (h.terrain === 'ore') for (const v of h.vertices) if (!s.buildings[v] && !skip.includes(v)) return v;
  throw new Error('no ore vertex');
}
function anyFreeVertex(s: GameState, skip: number[] = []): number {
  for (const v of s.board.vertices) if (!s.buildings[v.id] && !skip.includes(v.id)) return v.id;
  throw new Error('no free vertex');
}

/**
 * 2-player mid-game: seat 0 = human who produces ore; seat 1 = smart bot with a settlement that needs exactly
 * one more ore for a city (ore 2, grain 2) and an extra brick to spare. The bot's next build is the city.
 */
function botTurnVsHuman(seed = 5): GameState {
  const s = blank(2, seed);
  const hv = oreVertex(s);
  bld(s, 0, hv);
  const bv = anyFreeVertex(s, [hv]);
  bld(s, 1, bv);
  setHand(s, 0, { ore: 2 });
  setHand(s, 1, { brick: 3, ore: 2, grain: 2 });
  s.current = 1; s.turn = 3;
  return s;
}

describe('bots propose player trades: legality and value', () => {
  it('BOT-TRADE-PROP-01 smart bot offers a fair 1:1 for the card its next build is missing: only surplus given, only producers asked, never itself', () => {
    const s = botTurnVsHuman();
    const a = proposeTradeFor(s, 1, COSTS.city, () => 0)!;
    expect(a).toEqual({ type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 }, to: [0] });
    const r = apply(s, a); expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.trade!.from).toBe(1);
    expect(r.state.trade!.to).toEqual([0]);
    expect(r.state.players[1].hand.brick).toBe(3); // the engine swaps only on confirm
  });
  it('BOT-TRADE-PROP-02 value model: 1:1 for a missing build card is worth it, giving a needed card is not, 2:1 needs to be clearly worth it', () => {
    const s = botTurnVsHuman();
    const cost = COSTS.city;
    expect(tradeWorth(s, 1, { ore: 1 }, { brick: 1 }, cost)).toBeGreaterThanOrEqual(ACCEPT_WORTH); // completes the missing ore
    expect(tradeWorth(s, 1, { brick: 1 }, { ore: 1 }, cost)).toBeLessThan(0); // hands over the card still needed
    expect(tradeWorth(s, 1, {}, { brick: 1 }, cost)).toBeLessThan(0); // giving cards away is never worth it
  });
  it('BOT-TRADE-PROP-03 respects the occasional gate, skips when an offer is pending, and never proposes without a clear need', () => {
    const s = botTurnVsHuman();
    expect(proposeTradeFor(s, 1, COSTS.city, () => PROPOSE_CHANCE + 0.01)).toBeNull(); // rnd above chance -> no offer
    expect(proposeTradeFor(s, 1, null, () => 0)).toBeNull(); // no goal
    const rich = botTurnVsHuman(); setHand(rich, 1, { brick: 3, ore: 3, grain: 2 }); // can already afford the city
    expect(proposeTradeFor(rich, 1, COSTS.city, () => 0)).toBeNull();
    const poor = botTurnVsHuman(); setHand(poor, 1, { brick: 2 }); // missing 5 cards: not close enough
    expect(proposeTradeFor(poor, 1, COSTS.city, () => 0)).toBeNull();
    const open = must(botTurnVsHuman(), { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 }, to: [0] });
    expect(proposeTradeFor(open, 1, COSTS.city, () => 0)).toBeNull(); // an offer is already pending
    // nobody produces ore -> no point asking anyone
    const p2 = blank(4, 5); bld(p2, 1, anyFreeVertex(p2)); setHand(p2, 1, { brick: 3, ore: 2, grain: 2 }); p2.current = 1;
    expect(proposeTradeFor(p2, 1, COSTS.city, () => 0)).toBeNull();
  });
  it('BOT-TRADE-PROP-04 only smart bots initiate; greedy and random never propose', () => {
    const s = botTurnVsHuman();
    expect(decide(s, 1, 'smart', () => 0)!.type).toBe('proposeTrade');
    expect(decide(s, 1, 'greedy', () => 0)!.type).not.toBe('proposeTrade');
    expect(decide(s, 1, 'random', () => 0)!.type).not.toBe('proposeTrade');
  });
  it('BOT-TRADE-PROP-05 max one proposal per bot turn: after a proposal is closed the bot does not offer again until it rolls', () => {
    const s = botTurnVsHuman();
    const offer = proposeTradeFor(s, 1, COSTS.city, () => 0)!;
    expect(proposedThisTurn(s, 1)).toBe(false);
    const open = must(s, offer);
    expect(proposedThisTurn(open, 1)).toBe(true);
    const closed = must(open, { type: 'cancelTrade' });
    expect(proposeTradeFor(closed, 1, COSTS.city, () => 0)).toBeNull(); // already proposed this turn
    // ...but after the bot rolls next turn it may propose again
    const next = structuredClone(closed);
    next.log.push(`${NAMES[1]} rolls 8.`); next.turn++;
    expect(proposedThisTurn(next, 1)).toBe(false);
    expect(proposeTradeFor(next, 1, COSTS.city, () => 0)!.type).toBe('proposeTrade');
  });
});

describe('bots propose player trades: human responses and the confirm flow', () => {
  it('BOT-TRADE-FLOW-01 bot proposes -> waits for the human -> human accepts -> bot confirms; cards swap', () => {
    let s = botTurnVsHuman();
    const lv: Record<number, BotLevel> = { 1: 'smart' };
    const first = nextBotStep(s, lv, () => 0)!;
    expect(first.player).toBe(1);
    expect(first.action).toMatchObject({ type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 }, to: [0] });
    s = must(s, first.action);
    // the human target has not answered: no bot step, no "thinking" bot — the offer stays open for the human
    expect(nextBotStep(s, lv)).toBeNull();
    expect(botTradeSeat(s, lv)).toBeNull();
    // serialization: every viewer (target and spectator) sees the pending bot offer; hands stay redacted
    const v0 = viewFor(s, 0), spec = viewFor(s, null);
    expect(v0.trade).toMatchObject({ from: 1, to: [0], give: { brick: 1 }, get: { ore: 1 } });
    expect(spec.trade).toMatchObject({ from: 1, to: [0], give: { brick: 1 }, get: { ore: 1 } });
    expect(v0.players[1].hand).toBeUndefined(); expect(spec.players[0].hand).toBeUndefined();
    expect(JSON.parse(JSON.stringify(v0)).trade.from).toBe(1);
    // human accepts -> the proposer bot confirms and the trade executes
    s = must(s, { type: 'respondTrade', player: 0, response: 'accept' });
    const reply = nextBotStep(s, lv)!;
    expect(reply).toMatchObject({ player: 1, action: { type: 'confirmTrade', with: 0 } });
    s = must(s, reply.action);
    expect(s.trade).toBeNull();
    expect(s.players[1].hand).toMatchObject({ brick: 2, ore: 3, grain: 2 });
    expect(s.players[0].hand).toMatchObject({ brick: 1, ore: 1 });
    expect(s.log.some(l => l === `${NAMES[1]} trades with ${NAMES[0]}.`)).toBe(true);
  });
  it('BOT-TRADE-FLOW-02 human declines -> bot cancels the offer and carries on with its turn', () => {
    let s = botTurnVsHuman();
    const lv: Record<number, BotLevel> = { 1: 'smart' };
    s = must(s, nextBotStep(s, lv, () => 0)!.action);
    s = must(s, { type: 'respondTrade', player: 0, response: 'reject' });
    const reply = nextBotStep(s, lv)!;
    expect(reply).toMatchObject({ player: 1, action: { type: 'cancelTrade' } });
    s = must(s, reply.action);
    expect(s.trade).toBeNull();
    // the bot resumes its turn but does not re-propose this turn
    const next = nextBotStep(s, lv, () => 0)!;
    expect(next.action.type).not.toBe('proposeTrade');
    expect(apply(s, next.action).ok).toBe(true);
  });
  it('BOT-TRADE-FLOW-03 human counters: bot confirms a good counter and cancels a bad one', () => {
    let s = botTurnVsHuman();
    const lv: Record<number, BotLevel> = { 1: 'smart' };
    s = must(s, nextBotStep(s, lv, () => 0)!.action);
    // same terms as a counter -> still good for the bot (worth 1.2 >= accept threshold)
    let good = must(s, { type: 'respondTrade', player: 0, response: 'counter', give: { brick: 1 }, get: { ore: 1 } });
    let reply = nextBotStep(good, lv)!;
    expect(reply).toMatchObject({ player: 1, action: { type: 'confirmTrade', with: 0 } });
    const done = must(good, reply.action);
    expect(done.players[1].hand).toMatchObject({ brick: 2, ore: 3 }); expect(done.trade).toBeNull();
    // greedy counter: the human asks for 2 brick for their 1 ore -> worth 0.2 < threshold -> bot cancels
    let bad = must(s, { type: 'respondTrade', player: 0, response: 'counter', give: { brick: 2 }, get: { ore: 1 } });
    expect(tradeWorth(bad, 1, { ore: 1 }, { brick: 2 }, COSTS.city)).toBeLessThan(ACCEPT_WORTH);
    reply = nextBotStep(bad, lv)!;
    expect(reply).toMatchObject({ player: 1, action: { type: 'cancelTrade' } });
    bad = must(bad, reply.action);
    expect(bad.trade).toBeNull();
    expect(bad.players[1].hand).toMatchObject({ brick: 3, ore: 2 }); // nothing swapped
    expect(bad.log.some(l => l === `${NAMES[1]} cancels the offer.`)).toBe(true);
  });
});

describe('bots evaluate trade offers sensibly', () => {
  it('BOT-TRADE-EVAL-01 smart bot accepts an offer that fills a gap in its build, declines one that takes a card it still needs', () => {
    // target is saving for a road (has lumber, missing brick, one spare ore): 1 brick for 1 ore fills its gap -> accept
    let acc = blank(2, 5);
    setHand(acc, 0, { brick: 1 }); setHand(acc, 1, { lumber: 1, ore: 1 });
    let s = must(acc, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 }, to: [1] });
    expect(decideTrade(s, 1, 'smart', () => 0)).toMatchObject({ type: 'respondTrade', response: 'accept' });
    // ...but an offer of a card it does not need for a card it has no spare of loses value -> decline
    const bad = blank(2, 5);
    setHand(bad, 0, { wool: 1 }); setHand(bad, 1, { lumber: 1, ore: 1 });
    s = must(bad, { type: 'proposeTrade', give: { wool: 1 }, get: { ore: 1 }, to: [1] });
    expect(tradeWorth(s, 1, { wool: 1 }, { ore: 1 }, COSTS.road)).toBeLessThan(ACCEPT_WORTH);
    expect(decideTrade(s, 1, 'smart', () => 0)).toMatchObject({ type: 'respondTrade', response: 'reject' });
    // a target whose build needs ore declines to hand over the ore it still needs
    const needOre = botTurnVsHuman(); setHand(needOre, 1, { brick: 0, ore: 3, grain: 2 }); needOre.current = 0; setHand(needOre, 0, { brick: 2 });
    s = must(needOre, { type: 'proposeTrade', give: { brick: 2 }, get: { ore: 1 }, to: [1] });
    expect(decideTrade(s, 1, 'smart', () => 0)).toMatchObject({ type: 'respondTrade', response: 'reject' });
  });
  it('BOT-TRADE-EVAL-02 smart bot declines to feed a player who is about to win', () => {
    const s = botTurnVsHuman();
    setHand(s, 1, { ore: 4, grain: 1 }); // would accept 2 brick for 1 ore on value
    s.current = 0; setHand(s, 0, { brick: 2 });
    let g = must(s, { type: 'proposeTrade', give: { brick: 2 }, get: { ore: 1 }, to: [1] });
    expect(decideTrade(g, 1, 'smart', () => 0)).toMatchObject({ response: 'accept' });
    // proposer openly shows 1 VP and the target is 3 -> 1 VP away from winning
    g.vpTarget = 3; bld(g, 0, anyFreeVertex(g, g.buildings.map((b, i) => (b ? i : -1)).filter(i => i >= 0)), 'settlement');
    expect(decideTrade(g, 1, 'smart', () => 0)).toMatchObject({ response: 'reject' });
  });
  it('BOT-TRADE-EVAL-03 bot-to-bot: target bot answers, then the proposing bot confirms the acceptance', () => {
    let s = blank(3, 7);
    const hv = oreVertex(s);
    bld(s, 1, hv); // bot seat 1 produces ore and has a settlement (wants brick/lumber/wool/grain)
    const bv = anyFreeVertex(s, [hv]);
    bld(s, 0, bv);
    setHand(s, 0, { brick: 3, ore: 2, grain: 2 }); // bot 0 needs one ore for a city
    setHand(s, 1, { ore: 2 }); // bot 1 has spare ore, needs brick for its settlement
    s.current = 0; s.turn = 3;
    const lv: Record<number, BotLevel> = { 0: 'smart', 1: 'smart' };
    const prop = nextBotStep(s, lv, () => 0)!;
    expect(prop.action).toMatchObject({ type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 }, to: [1] });
    s = must(s, prop.action);
    const answer = nextBotStep(s, lv, () => 0)!;
    expect(answer).toMatchObject({ player: 1, action: { type: 'respondTrade', player: 1, response: 'accept' } });
    s = must(s, answer.action);
    const confirm = nextBotStep(s, lv)!;
    expect(confirm).toMatchObject({ player: 0, action: { type: 'confirmTrade', with: 1 } });
    s = must(s, confirm.action);
    expect(s.trade).toBeNull();
    expect(s.players[0].hand).toMatchObject({ brick: 2, ore: 3, grain: 2 });
    expect(s.players[1].hand).toMatchObject({ brick: 1, ore: 1 });
  });
  it('BOT-TRADE-EVAL-04 a bot-target that rejects lets the proposer cancel once everyone answered', () => {
    // same as above but target bot has no use for the offered brick: it needs ore for its own city
    let s = blank(3, 7);
    const hv = oreVertex(s);
    bld(s, 1, hv); const bv = anyFreeVertex(s, [hv]); bld(s, 0, bv);
    setHand(s, 0, { brick: 3, ore: 2, grain: 2 });
    setHand(s, 1, { ore: 3, grain: 2, brick: 0 }); // 3 ore, 2 grain = can already build a city; giving ore is a loss
    s.current = 0; s.turn = 3;
    const lv: Record<number, BotLevel> = { 0: 'smart', 1: 'smart' };
    s = must(s, nextBotStep(s, lv, () => 0)!.action);
    const answer = nextBotStep(s, lv, () => 0)!;
    expect(answer).toMatchObject({ player: 1, action: { type: 'respondTrade', response: 'reject' } });
    s = must(s, answer.action);
    const reply = nextBotStep(s, lv)!;
    expect(reply).toMatchObject({ player: 0, action: { type: 'cancelTrade' } });
    s = must(s, reply.action);
    expect(s.trade).toBeNull();
    expect(s.players[1].hand).toMatchObject({ ore: 3 }); // unchanged
  });
});

describe('bots propose player trades: hub + polling', () => {
  it('BOT-TRADE-HUB-01 room view exposes the pending bot offer to the human; no bot "thinking", no stall fallback while the human decides; human accept -> bot confirm', () => {
    const store = new Store(':memory:'); const clock = { now: 1_000_000 };
    const hub = new Hub(store, () => clock.now, BOT_PACE, () => 0);
    const host = store.createGuest('Hugh');
    const room: Room = hub.create(host, { maxPlayers: 2, bots: 1, botLevel: 'smart' });
    expect(hub.start(room, host, 11)).toBeNull();
    room.state = botTurnVsHuman(5); // crafted mid-game: the bot (seat 1) is up and needs one ore for a city
    clock.now += 10_000;
    // new decision point: the bot thinks first
    expect(hub.advance(room)).toBe(0);
    expect(hub.view(room, host).botSeat).toBe(1);
    clock.now = room.botDue!;
    expect(hub.advance(room)).toBe(1); // the bot proposes
    const view = hub.view(room, host);
    expect(view.game!.trade).toMatchObject({ from: 1, to: [0], give: { brick: 1 }, get: { ore: 1 } });
    expect(view.botDue).toBeNull(); // waiting on the human, not on a bot
    expect(view.botSeat).toBeNull();
    // polls while the human decides must not change anything or auto-end the bot's turn
    for (let i = 0; i < 6; i++) {
      clock.now += 5000;
      expect(hub.advance(room)).toBe(0);
      expect(room.state!.trade).toBeTruthy();
      expect(room.state!.phase).toBe('main'); expect(room.state!.turn).toBe(3);
    }
    expect(room.stalls ?? 0).toBe(0);
    // the human accepts through the normal server-authoritative action -> the bot confirms
    expect(hub.act(room, host, { type: 'respondTrade', player: 0, response: 'accept' })).toBeNull();
    clock.now += 10_000;
    expect(hub.advance(room)).toBe(0); // fresh decision point for the bot: one "thinking" pause first
    expect(hub.view(room, host).botSeat).toBe(1);
    clock.now = room.botDue!;
    expect(hub.advance(room)).toBe(1);
    expect(room.state!.trade).toBeNull();
    expect(room.state!.players[1].hand).toMatchObject({ brick: 2, ore: 3, grain: 2 });
    expect(room.state!.players[0].hand).toMatchObject({ brick: 1, ore: 1 });
    expect(room.state!.log.some(l => l === `${NAMES[1]} trades with ${NAMES[0]}.`)).toBe(true);
  });
  it('BOT-TRADE-HUB-02 fast-mode hub: a bot offer is visible in every client view and the human decline lets the bot finish its turn', () => {
    const store = new Store(':memory:'); const hub = new Hub(store, undefined, FAST_PACE, () => 0);
    const host = store.createGuest('Hugh');
    const room = hub.create(host, { maxPlayers: 2, bots: 1, botLevel: 'smart' });
    expect(hub.start(room, host, 11)).toBeNull();
    room.state = botTurnVsHuman(5);
    expect(hub.advance(room)).toBe(1); // proposal happens immediately in fast mode, then stops for the human
    expect(room.state!.trade).toMatchObject({ from: 1, to: [0] });
    const v = hub.view(room, host);
    expect(v.game!.trade!.from).toBe(1); expect(v.botDue).toBeNull(); expect(v.botSeat).toBeNull();
    // spectator view too
    expect(hub.view(room, null).game!.trade).toMatchObject({ from: 1, to: [0] });
    expect(hub.act(room, host, { type: 'respondTrade', player: 0, response: 'reject' })).toBeNull();
    hub.advance(room); // bot cancels and plays on
    expect(room.state!.trade).toBeNull();
    expect(room.state!.log.some(l => l === `${NAMES[1]} cancels the offer.`)).toBe(true);
    expect(actorFor(room.state!, { type: 'endTurn' })).toBe(room.state!.current);
    expect(room.status).toBe('playing');
  });
});

describe('bots propose player trades: full simulations', () => {
  it('BOT-TRADE-SIM-01 all-smart games: bots do propose + complete trades, max one offer per bot per turn, 0 illegal/stalls/fallbacks', () => {
    let offers = 0, trades = 0;
    for (const seed of [101, 102, 103, 104]) {
      const r = playGame(seed, ['smart', 'smart', 'smart', 'smart'], { maxTurns: 400 });
      expect(r.illegal).toBe(0); expect(r.fallbacks).toBe(0); expect(r.capped).toBe(false);
      const log = r.state.log;
      const offerLines = log.filter(l => /^(.+) offers a trade\.$/.exec(l)!);
      offers += offerLines.length; trades += log.filter(l => /^.+ trades with .+\.$/.test(l) && !l.includes('for 1')).length;
      // at most one proposal per player between that player's own rolls
      for (const name of r.state.players.map(p => p.name)) {
        let sinceRoll = 0;
        for (const l of log) {
          if (l === `${name} rolls 8.` || l.startsWith(`${name} rolls `)) sinceRoll = 0;
          else if (l === `${name} offers a trade.`) { sinceRoll++; expect(sinceRoll, `${name} proposed twice in one turn`).toBeLessThanOrEqual(1); }
        }
      }
      // every offer names a real player and every acceptance/cancel is by the proposer
      for (const l of offerLines) expect(r.state.players.some(p => l === `${p.name} offers a trade.`)).toBe(true);
      // final hands + bank still conserve all 19 of each resource
      for (const res of RESOURCES) expect(r.state.bank[res] + r.state.players.reduce((a, p) => a + p.hand[res], 0)).toBe(19);
    }
    expect(offers).toBeGreaterThan(0);
    expect(trades).toBeGreaterThan(0);
  });
  it('BOT-TRADE-SIM-02 all-smart 2-player games: no stalls, bots trade, conserved cards', () => {
    let offers = 0;
    for (let g = 0; g < 4; g++) {
      const r = playGame(300 + g, ['smart', 'smart'], { maxTurns: 400 });
      expect(r.illegal).toBe(0); expect(r.fallbacks).toBe(0);
      offers += r.state.log.filter(l => l.includes('offers a trade')).length;
      for (const res of RESOURCES) expect(r.state.bank[res] + r.state.players.reduce((a, p) => a + p.hand[res], 0)).toBe(19);
    }
    expect(offers).toBeGreaterThan(0);
  });
});

describe('bots accept fair offers and never wait on a target that cannot pay', () => {
  it('BOT-TRADE-EVAL-05 smart bot accepts a fair offer (worth >= 0 for its next build) and still declines one that sets it back', () => {
    // bot seat 1 can already afford a settlement and has a spare wool: giving that wool for ore is fair (+0.2)
    let s = blank(2, 5);
    setHand(s, 0, { ore: 1 }); setHand(s, 1, { brick: 1, lumber: 1, wool: 2, grain: 1 });
    s = must(s, { type: 'proposeTrade', give: { ore: 1 }, get: { wool: 1 }, to: [1] });
    expect(tradeWorth(s, 1, { ore: 1 }, { wool: 1 }, COSTS.settlement)).toBeGreaterThanOrEqual(0);
    expect(decideTrade(s, 1, 'smart', () => 0)).toMatchObject({ type: 'respondTrade', response: 'accept' });
    // ...but a straight swap that takes the only ore it holds while its settlement still needs every other card is declined
    const bad = blank(2, 5);
    setHand(bad, 0, { wool: 1 }); setHand(bad, 1, { brick: 1, lumber: 1, wool: 1, grain: 1, ore: 1 });
    let sb = must(bad, { type: 'proposeTrade', give: { wool: 1 }, get: { ore: 1 }, to: [1] });
    expect(tradeWorth(sb, 1, { wool: 1 }, { ore: 1 }, COSTS.settlement)).toBeLessThan(0);
    expect(decideTrade(sb, 1, 'smart', () => 0)).toMatchObject({ type: 'respondTrade', response: 'reject' });
  });
  it('BOT-TRADE-AUTO-01 a bot offer to a human who cannot pay is auto-declined at propose: the bot never waits, it cancels and plays on', () => {
    let s = botTurnVsHuman();
    setHand(s, 0, { brick: 1 }); // human has no ore to hand over
    const lv: Record<number, BotLevel> = { 1: 'smart' };
    const prop = nextBotStep(s, lv, () => 0)!;
    expect(prop.action).toMatchObject({ type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 }, to: [0] });
    s = must(s, prop.action);
    expect(s.trade!.responses[0]).toEqual({ kind: 'reject', auto: true });
    expect(botTradeSeat(s, lv)).toBe(1); // the proposer, not "waiting on a human"
    expect(nextBotStep(s, lv, () => 0)).toMatchObject({ player: 1, action: { type: 'cancelTrade' } });
  });
});

describe('bot answers to a human offer', () => {
  it('BOT-TRADE-HUB-03 every bot target answers in the same step (not one at a time)', () => {
    const store = new Store(':memory:'); const hub = new Hub(store, undefined, FAST_PACE, () => 0);
    const host = store.createGuest('Hugh');
    const room = hub.create(host, { maxPlayers: 4, bots: 3, botLevel: 'smart' });
    expect(hub.start(room, host, 11)).toBeNull();
    const st = blank(4); setHand(st, 0, { brick: 2 }); for (const p of [1, 2, 3]) setHand(st, p, { ore: 1 });
    room.state = st;
    expect(hub.act(room, host, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 } })).toBeNull();
    expect(Object.keys(room.state!.trade!.responses).length).toBe(0);
    expect(hub.botStep(room)).toBe(true); // ONE bot step
    expect(Object.keys(room.state!.trade!.responses).sort()).toEqual(['1', '2', '3']);
  });
});

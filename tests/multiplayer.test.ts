import { describe, it, expect } from 'vitest';
import { apply, newGame, GameState, Action, legalSettlement, setupPlayer, actorFor, viewFor } from '../src/engine';

function must(s: GameState, a: Action): GameState {
  const r = apply(s, a); if (!r.ok) throw new Error(`${a.type}: ${r.error}`); return r.state;
}
function mainPhase(): GameState {
  let s = newGame(7, ['A', 'B', 'C']);
  while (s.phase === 'setup') {
    const v = s.board.vertices.find(v => legalSettlement(s, setupPlayer(s), v.id, false))!;
    s = must(s, { type: 'placeSettlement', vertex: v.id });
    s = must(s, { type: 'placeRoad', edge: v.edges.find(e => s.roads[e] === null)! });
  }
  s = structuredClone(s); s.phase = 'main'; s.current = 0;
  for (const p of s.players) p.hand = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 };
  s.players[0].hand.brick = 2; s.players[1].hand.ore = 2; s.players[2].hand.grain = 1;
  return s;
}

describe('trade flow', () => {
  it('propose -> accept -> confirm swaps cards', () => {
    let s = mainPhase();
    s = must(s, { type: 'proposeTrade', give: { brick: 2 }, get: { ore: 1 } });
    s = must(s, { type: 'respondTrade', player: 1, response: 'accept' });
    s = must(s, { type: 'confirmTrade', with: 1 });
    expect(s.players[0].hand).toMatchObject({ brick: 0, ore: 1 });
    expect(s.players[1].hand).toMatchObject({ brick: 2, ore: 1 });
    expect(s.trade).toBeNull();
  });
  it('targets that cannot pay are auto-declined on propose; cannot confirm non-accepter', () => {
    let s = mainPhase();
    s = must(s, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 } });
    expect(s.trade!.responses[2]).toEqual({ kind: 'reject', auto: true }); // C has no ore
    expect(s.trade!.responses[1]).toBeUndefined(); // B has 2 ore: must still answer
    expect(apply(s, { type: 'respondTrade', player: 2, response: 'accept' }).ok).toBe(true); // stale accept -> auto-decline, no error
    s = must(s, { type: 'respondTrade', player: 2, response: 'reject' }); // already declined: no-op
    expect(apply(s, { type: 'confirmTrade', with: 2 }).ok).toBe(false);
    expect(apply(s, { type: 'confirmTrade', with: 1 }).ok).toBe(false);
  });
  it('counter offer uses counter terms', () => {
    let s = mainPhase();
    s = must(s, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 2 }, to: [1] });
    s = must(s, { type: 'respondTrade', player: 1, response: 'counter', give: { brick: 2 }, get: { ore: 1 } });
    s = must(s, { type: 'confirmTrade', with: 1 });
    expect(s.players[0].hand).toMatchObject({ brick: 0, ore: 1 });
    expect(s.players[1].hand).toMatchObject({ brick: 2, ore: 1 });
  });
  it('targeted offers exclude others; end turn / cancel clear it', () => {
    let s = mainPhase();
    s = must(s, { type: 'proposeTrade', give: { brick: 1 }, get: { ore: 1 }, to: [1] });
    expect(apply(s, { type: 'respondTrade', player: 2, response: 'accept' }).ok).toBe(false);
    expect(must(s, { type: 'cancelTrade' }).trade).toBeNull();
    expect(must(s, { type: 'endTurn' }).trade).toBeNull();
  });
  it('rejects bad terms (same resource both sides, giving what you lack)', () => {
    const s = mainPhase();
    expect(apply(s, { type: 'proposeTrade', give: { brick: 1 }, get: { brick: 1 } }).ok).toBe(false);
    expect(apply(s, { type: 'proposeTrade', give: { ore: 1 }, get: { grain: 1 } }).ok).toBe(false);
  });
  it('actorFor identifies who may send', () => {
    const s = mainPhase();
    expect(actorFor(s, { type: 'roll' })).toBe(0);
    expect(actorFor(s, { type: 'respondTrade', player: 2, response: 'reject' })).toBe(2);
  });
});

describe('hidden information', () => {
  it('viewer sees own hand; others only counts; deck/rng hidden', () => {
    const s = mainPhase();
    const v = viewFor(s, 1);
    expect(v.players[1].hand?.ore).toBe(2);
    expect(v.players[0].hand).toBeUndefined();
    expect(v.players[0].handCount).toBe(2);
    expect(v.players[0].dev).toBeUndefined();
    expect(JSON.stringify(v)).not.toContain('devDeck"');
    expect((v as any).rng).toBeUndefined();
    expect(viewFor(s, null).players.every(p => p.hand === undefined)).toBe(true);
  });
  it('reveals everything when game is over', () => {
    const s = mainPhase(); s.phase = 'over'; s.winner = 0;
    expect(viewFor(s, 2).players[0].hand).toBeDefined();
  });
  it('vpTarget is configurable', () => {
    const s = newGame(1, ['A', 'B', 'C'], { vpTarget: 12 });
    expect(s.vpTarget).toBe(12);
  });
});

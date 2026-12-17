/** Phone UI hints: every hint must fit the 96vw hint bar (~56 chars at 12px) so nothing is clipped; C&K forced decisions have their own hint. */
import { describe, it, expect } from 'vitest';
import { nextHint } from '../src/lib/sfui';

const SCENARIOS = ['base', 'fourIslands', 'newShores', 'fogIslands', 'tribe', 'pirates', 'cloth', 'wonders', 'newWorld', 'desert'];
const PHASES = ['ports', 'setup', 'gold', 'discard', 'robber', 'roadBuilding', 'sbp', 'roll', 'main', 'displace', 'respond', 'over'];
const MODES = [null, 'moveShip', 'ship', 'road', 'settlement', 'city'];

describe('nextHint', () => {
  it('stays within the phone hint bar for every phase / scenario / mode / role', () => {
    const long: string[] = [];
    for (const sc of SCENARIOS) for (const phase of PHASES) for (const myTurn of [true, false]) for (const mode of MODES) for (const ck of [false, true]) for (const step of ['settlement', 'road']) {
      const s: any = { scenario: sc, phase, setup: { step }, sf: { pirateInPlay: sc === 'pirates' }, ck: ck ? { displaced: { player: 0 }, queue: [{ kind: 'treason', player: 0 }] } : null };
      for (const selShip of [null, 3]) {
        const h = nextHint(s, { me: 0, myTurn, iOweGold: myTurn, iOweDiscard: myTurn, mode, selShip, sc: sc !== 'base' });
        if (h.length > 56) long.push(`${sc}/${phase}/${mode}: ${h}`);
      }
    }
    expect([...new Set(long)]).toEqual([]);
  });
  it('C&K displace / respond phases get their own hint instead of the idle "watch the log"', () => {
    const base: any = { scenario: 'base', setup: { step: 'road' }, sf: {}, ck: { displaced: { player: 0 }, queue: [{ kind: 'treason', player: 0 }] } };
    const o = { me: 0, myTurn: false, iOweGold: false, iOweDiscard: false, mode: null, selShip: null, sc: false };
    expect(nextHint({ ...base, phase: 'displace' }, o)).toMatch(/glowing spot/);
    expect(nextHint({ ...base, phase: 'displace' }, { ...o, me: 1 })).toMatch(/Waiting/);
    expect(nextHint({ ...base, phase: 'respond' }, o)).toMatch(/knights/);
    expect(nextHint({ ...base, phase: 'respond' }, { ...o, me: 2 })).toMatch(/Waiting/);
    expect(nextHint({ ...base, phase: 'sbp' }, { ...o, myTurn: true })).not.toMatch(/Watch the log/);
  });
  it('roll hint mentions Knight / Alchemy only when the player can actually play one', () => {
    const o = { me: 0, myTurn: true, iOweGold: false, iOweDiscard: false, mode: null, selShip: null, sc: false };
    const base: any = { scenario: 'base', phase: 'roll', setup: { step: 'road' }, sf: {}, ck: null };
    expect(nextHint(base, o)).toBe('Roll the dice');
    expect(nextHint(base, { ...o, canKnight: true })).toMatch(/Knight/);
    const ck: any = { ...base, ck: {} };
    expect(nextHint(ck, o)).toBe('Roll the dice');
    expect(nextHint(ck, { ...o, canAlchemy: true })).toMatch(/Alchemy/);
  });
});

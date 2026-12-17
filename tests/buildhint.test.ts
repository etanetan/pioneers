import { describe, expect, it } from 'vitest';
import { buildBlockReason } from '@/lib/buildhint';

const hand = { brick: 0, lumber: 1, wool: 2, grain: 0, ore: 0 };
const base = { label: 'Road', cost: { brick: 1, lumber: 1 }, hand, myTurn: true, canBuild: true, spotOk: true };
describe('buildBlockReason', () => {
  it('names the missing resources', () => expect(buildBlockReason(base)).toBe('Road needs 1 brick more'));
  it('sums several', () => expect(buildBlockReason({ ...base, label: 'City', cost: { grain: 2, ore: 3 } })).toBe('City needs 2 grain, 3 ore more'));
  it('nowhere to build when affordable', () => expect(buildBlockReason({ ...base, hand: { ...hand, brick: 1 }, spotOk: false })).toBe('Nowhere to build a road'));
  it('turn gating', () => { expect(buildBlockReason({ ...base, myTurn: false })).toBe('Not your turn'); expect(buildBlockReason({ ...base, canBuild: false })).toBe('Roll the dice first'); });
  it('empty when fine', () => expect(buildBlockReason({ ...base, hand: { ...hand, brick: 1 } })).toBe(''));
});

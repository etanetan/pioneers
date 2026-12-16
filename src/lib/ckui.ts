/**
 * Cities & Knights UI helpers (pure, no React): which board spots a pending pick highlights and what a tap on them does,
 * plus the card texts shown in the progress-card hand. Kept separate so the logic is unit-tested.
 */
import type { Action, GameState, Improvement, ProgressCard } from '../engine';
import { ckInventionHexes, ckIntrigueTargets, ckRoadOpen, knightAt, knightReach, merchantSpotError, pirateHexes, recruitSpots, robberHexes } from '../engine';

/** A board pick the player is in the middle of (the C&K sheet closes while it is active). */
export type CkPick =
  | { kind: 'recruit' }
  | { kind: 'move' | 'displace' | 'chase'; from: number }
  | { kind: 'wall' }
  | { kind: 'metropolis'; track: Improvement }
  | { kind: 'card'; card: ProgressCard; hexes?: number[] };

export interface CkSpots { vertex: Set<number>; edge: Set<number>; hex: Set<number>; ghostKnight: boolean }
const none = (): CkSpots => ({ vertex: new Set(), edge: new Set(), hex: new Set(), ghostKnight: false });

/** Highlighted targets for the current pick (g = client state read as a game state; only board/buildings/roads/ck are used). */
export function ckSpots(g: GameState, me: number, pick: CkPick | null): CkSpots {
  const o = none(); if (!pick || !g.ck) return o;
  const own = (kind: 'settlement' | 'city', noWall = false) => g.buildings.forEach((b, v) => { if (b && b.owner === me && b.kind === kind && !(noWall && b.wall)) o.vertex.add(v); });
  switch (pick.kind) {
    case 'recruit': recruitSpots(g, me).forEach(v => o.vertex.add(v)); o.ghostKnight = true; break;
    case 'move': knightReach(g, me, pick.from).empty.forEach(v => o.vertex.add(v)); o.ghostKnight = true; break;
    case 'displace': knightReach(g, me, pick.from).enemy.forEach(v => { const t = knightAt(g, v), k = knightAt(g, pick.from); if (t && k && t.level < k.level) o.vertex.add(v); }); break;
    case 'chase': {
      // robber: hexes the robber may go to; combo: a knight touching the pirate may also send it to another sea hex (CN3087 p.12)
      const touchesPirate = !!g.sf?.pirateInPlay && g.sf.pirate !== null && g.board.vertices[pick.from].hexes.includes(g.sf.pirate);
      const touchesRobber = g.robber >= 0 && g.board.vertices[pick.from].hexes.includes(g.robber);
      if (!touchesPirate || touchesRobber) robberHexes(g).forEach(h => o.hex.add(h));
      if (touchesPirate) pirateHexes(g).forEach(h => { if (h !== null) o.hex.add(h); });
      break;
    }
    case 'wall': own('city', true); break;
    case 'metropolis': g.buildings.forEach((b, v) => { if (b && b.owner === me && b.kind === 'city' && !b.metropolis) o.vertex.add(v); }); break;
    case 'card':
      switch (pick.card) {
        case 'engineering': own('city', true); break;
        case 'medicine': own('settlement'); break;
        case 'intrigue': ckIntrigueTargets(g, me).forEach(v => o.vertex.add(v)); break;
        case 'merchant': g.board.hexes.forEach(h => { if (!merchantSpotError(g, me, h.id)) o.hex.add(h.id); }); break;
        case 'taxation': robberHexes(g).forEach(h => o.hex.add(h)); break;
        case 'invention': ckInventionHexes(g).forEach(h => { if (!(pick.hexes ?? []).includes(h)) o.hex.add(h); }); break;
        case 'diplomacy': g.roads.forEach((_, e) => { if (ckRoadOpen(g, e)) o.edge.add(e); }); break;
      }
  }
  return o;
}

export type PickResult = { act?: Action; pick?: CkPick | null; victimHex?: { hex: number; from?: number } };
/** What a tap on a highlighted spot does. `victimHex`: the caller must ask which neighbour to steal from (several candidates). */
export function ckTap(g: GameState, me: number, pick: CkPick, t: { v?: number; e?: number; h?: number }): PickResult {
  switch (pick.kind) {
    case 'recruit': return { act: { type: 'recruitKnight', vertex: t.v! }, pick: null };
    case 'move': return { act: { type: 'moveKnight', from: pick.from, to: t.v! }, pick: null };
    case 'displace': return { act: { type: 'displaceKnight', from: pick.from, to: t.v! }, pick: null };
    case 'chase': return { victimHex: { hex: t.h!, from: pick.from }, pick: null };
    case 'wall': return { act: { type: 'buildWall', vertex: t.v! }, pick: null };
    case 'metropolis': return { act: { type: 'improveCity', track: pick.track, vertex: t.v! }, pick: null };
    case 'card':
      switch (pick.card) {
        case 'engineering': case 'medicine': case 'intrigue': return { act: { type: 'playProgress', card: pick.card, args: { vertex: t.v! } }, pick: null };
        case 'merchant': return { act: { type: 'playProgress', card: 'merchant', args: { hex: t.h! } }, pick: null };
        case 'taxation': return { act: { type: 'playProgress', card: 'taxation', args: { hex: t.h! } }, pick: null };
        case 'diplomacy': return { act: { type: 'playProgress', card: 'diplomacy', args: { edge: t.e! } }, pick: null };
        case 'invention': {
          const picked = [...(pick.hexes ?? []), t.h!];
          return picked.length < 2 ? { pick: { ...pick, hexes: picked } } : { act: { type: 'playProgress', card: 'invention', args: { hexes: [picked[0], picked[1]] } }, pick: null };
        }
      }
  }
  return { pick: null };
}

/** Banner text while a pick is active. */
export function ckPickText(pick: CkPick): string {
  switch (pick.kind) {
    case 'recruit': return 'Tap a glowing spot for the knight';
    case 'move': return 'Tap where the knight should go';
    case 'displace': return 'Tap the weaker knight';
    case 'chase': return 'Tap a hex for the robber (or a sea hex for the pirate)';
    case 'wall': return 'Tap a city to wall it';
    case 'metropolis': return `Tap the city for the ${pick.track} metropolis`;
    case 'card':
      return ({ engineering: 'Tap a city for a free wall', medicine: 'Tap a settlement to upgrade', intrigue: 'Tap an enemy knight by your roads', merchant: 'Tap a hex by your buildings',
        taxation: 'Tap a hex for the robber', diplomacy: 'Tap an open road to remove', invention: (pick.hexes?.length ?? 0) === 0 ? 'Tap the first number disc' : 'Tap the second number disc' } as Partial<Record<ProgressCard, string>>)[pick.card] ?? 'Pick a target';
  }
}

export interface CardInfo { name: string; deck: Improvement; text: string; when: string; vp?: boolean }
/** Card faces (CN3087 p.13-16). Names follow the rulebook; Taxation / Treason / Wedding / Sabotage / Constitution texts are the rulebook-style readings recorded in docs/rules/ck.md §10. */
export const CARD_INFO: Record<ProgressCard, CardInfo> = {
  alchemy: { name: 'Alchemy', deck: 'science', text: 'Before rolling: set the two production dice to the numbers you want. The event die is still rolled.', when: 'Before you roll' },
  crane: { name: 'Crane', deck: 'science', text: 'Build 1 city improvement for 1 commodity less than normal.', when: 'Action phase' },
  engineering: { name: 'Engineering', deck: 'science', text: 'Build 1 city wall at no cost.', when: 'Action phase' },
  invention: { name: 'Invention', deck: 'science', text: 'Swap any 2 number discs except 2, 6, 8 or 12. The robber stays put.', when: 'Action phase' },
  irrigation: { name: 'Irrigation', deck: 'science', text: 'Take 2 grain for each field hex next to at least one of your buildings.', when: 'Action phase' },
  medicine: { name: 'Medicine', deck: 'science', text: 'Upgrade a settlement to a city for 1 grain and 2 ore.', when: 'Action phase' },
  mining: { name: 'Mining', deck: 'science', text: 'Take 2 ore for each mountain hex next to at least one of your buildings.', when: 'Action phase' },
  printing: { name: 'Printing', deck: 'science', text: 'Victory point — played at once, face up.', when: 'Played when drawn', vp: true },
  roadBuilding: { name: 'Road Building', deck: 'science', text: 'Build 2 roads at no cost.', when: 'Action phase' },
  smithing: { name: 'Smithing', deck: 'science', text: 'Promote up to 2 of your knights at no cost (once per knight per turn).', when: 'Action phase' },
  commercialHarbor: { name: 'Commercial Harbor', deck: 'trade', text: 'Offer each other player 1 of your resources; they give you 1 commodity of their choice. No commodity: you keep your card.', when: 'Action phase' },
  guildDues: { name: 'Guild Dues', deck: 'trade', text: 'Look at the hand of a player with more VPs than you and take any 2 cards.', when: 'Action phase' },
  merchant: { name: 'Merchant', deck: 'trade', text: 'Take the merchant (1 VP): place it on a land hex next to your buildings and trade that resource 2:1.', when: 'Action phase' },
  merchantFleet: { name: 'Merchant Fleet', deck: 'trade', text: 'Name a resource or commodity: this turn you may trade it 2:1 with the supply, as often as you like.', when: 'Action phase' },
  resourceMonopoly: { name: 'Resource Monopoly', deck: 'trade', text: 'Name a resource: every other player gives you 2 of it (1 if that is all they have).', when: 'Action phase' },
  tradeMonopoly: { name: 'Trade Monopoly', deck: 'trade', text: 'Name a commodity: every other player gives you 1 of it if they have it.', when: 'Action phase' },
  diplomacy: { name: 'Diplomacy', deck: 'politics', text: 'Remove an open road. If it is yours, build 1 road at no cost.', when: 'Action phase' },
  espionage: { name: 'Espionage', deck: 'politics', text: "Look at another player's progress cards and take 1 (never a VP card).", when: 'Action phase' },
  encouragement: { name: 'Encouragement', deck: 'politics', text: 'Activate all your knights at no cost.', when: 'Action phase' },
  intrigue: { name: 'Intrigue', deck: 'politics', text: "Displace an opposing knight next to one of your routes without using a knight of your own.", when: 'Action phase' },
  taxation: { name: 'Taxation', deck: 'politics', text: 'Move the robber and take 1 card from each player with a building on the new hex.', when: 'After the first barbarian attack' },
  treason: { name: 'Treason', deck: 'politics', text: "Choose a player: they remove one of their knights and you may place a free inactive knight of the same strength.", when: 'Action phase' },
  wedding: { name: 'Wedding', deck: 'politics', text: 'Every player with more VPs than you gives you 2 cards of their choice.', when: 'Action phase' },
  sabotage: { name: 'Sabotage', deck: 'politics', text: 'Every player with as many or more VPs than you discards half their hand.', when: 'Action phase' },
  constitution: { name: 'Constitution', deck: 'politics', text: 'Victory point — played at once, face up.', when: 'Played when drawn', vp: true },
};
export const DECK_LABEL: Record<Improvement, string> = { science: 'Science', trade: 'Trade', politics: 'Politics' };
export const TRACK_ABILITY: Record<Improvement, { l3: string; name: string }> = {
  trade: { name: 'Trading House', l3: 'Trade commodities 2:1 with the supply' },
  politics: { name: 'Fortress', l3: 'Promote strong knights to mighty' },
  science: { name: 'Aqueduct', l3: 'Take 1 resource of your choice when you receive no cards (not on a 7)' },
};
/** Cards that need only a click (no target). */
export const NO_ARG_CARDS: ProgressCard[] = ['irrigation', 'mining', 'roadBuilding', 'encouragement', 'wedding', 'sabotage'];
/** Cards whose target is a board tap. */
export const BOARD_CARDS: ProgressCard[] = ['engineering', 'medicine', 'merchant', 'taxation', 'intrigue', 'diplomacy', 'invention'];

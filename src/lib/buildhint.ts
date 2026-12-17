import type { Hand, Resource } from '@/engine';

const RES: Resource[] = ['brick', 'lumber', 'wool', 'grain', 'ore'];
const NAME: Record<Resource, string> = { brick: 'brick', lumber: 'lumber', wool: 'wool', grain: 'grain', ore: 'ore' };

/** Why a build button can't be used right now, as a short toast ('' = it can). */
export function buildBlockReason(o: { label: string; cost: Partial<Hand>; hand: Hand; myTurn: boolean; canBuild: boolean; spotOk: boolean; noStock?: string }): string {
  if (!o.myTurn) return 'Not your turn';
  if (!o.canBuild) return 'Roll the dice first';
  const missing = RES.filter(r => (o.cost[r] ?? 0) > o.hand[r]).map(r => `${(o.cost[r] ?? 0) - o.hand[r]} ${NAME[r]}`);
  if (missing.length) return `${o.label} needs ${missing.join(', ')} more`;
  if (o.noStock) return o.noStock;
  if (!o.spotOk) return `Nowhere to build a ${o.label.toLowerCase()}`;
  return '';
}

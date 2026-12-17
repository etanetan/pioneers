import { LIMITS, longestRoadLength } from '@/engine/game';
import type { ClientState, GameState, Improvement } from '@/engine';

/** Public player stats shown in the tap-a-tile sheet. Derived ONLY from the redacted client view:
 *  `hand`/`dev`/`totalVp`/`hiddenVp` are filled only when the view itself carries them (viewer's own seat, or after game over). */
export interface PStats {
  id: number; name: string; bot: boolean; color: string; me: boolean;
  vp: number;                       // public VP (the number on the tile)
  totalVp: number | null; hiddenVp: number; // own seat (or game over): includes hidden VP cards
  cards: number; devCount: number;
  hand: Record<string, number> | null; dev: Record<string, number> | null; // breakdown, own seat only
  knights: number; hasArmy: boolean; armyLen: number | null;
  roadLen: number; hasRoad: boolean;
  pieces: { key: 'settlement' | 'city' | 'road' | 'ship'; built: number; max: number }[];
  ports: { type: string; ratio: number }[];
  vpLines: { label: string; vp: number }[];
  sf: { bonus: number; cloth?: number; wonder?: string; fort?: string } | null;
  ck: null | { knights: [number, number, number]; active: number; total: number; improve: Record<Improvement, number>; metros: number; walls: number; progress: number; comm: number; defenders: number; merchant: boolean };
}

export function publicStats(s: ClientState, id: number): PStats {
  const p = s.players[id];
  const gs = s as unknown as GameState;
  let settle = 0, city = 0, metros = 0, walls = 0;
  s.buildings.forEach(b => { if (b && b.owner === id) { if (b.kind === 'settlement') settle++; else { city++; if (b.metropolis) metros++; if (b.wall) walls++; } } });
  const roads = s.roads.filter(r => r === id).length;
  const ships = s.sf.ships.filter(o => o === id).length;
  const roadLen = longestRoadLength(gs, id);
  const hasRoad = s.longestRoad.holder === id, hasArmy = s.largestArmy.holder === id;
  const hand = p.hand ? { ...p.hand, ...(p.comm ?? {}) } as Record<string, number> : null;
  const devAll = p.dev ? Object.fromEntries(Object.entries(p.dev).map(([k, v]) => [k, v + ((p.newDev as Record<string, number> | undefined)?.[k] ?? 0)])) : null;
  const dev = devAll ? Object.fromEntries(Object.entries(devAll).filter(([, v]) => v > 0)) : null;
  const over = s.phase === 'over';
  const hiddenVp = devAll && !over ? devAll.victoryPoint ?? 0 : 0;
  const totalVp = devAll ? p.vp + hiddenVp : null;

  const ports: PStats['ports'] = []; const seen = new Set<string>();
  const add = (type: string, ratio: number) => { if (!seen.has(type)) { seen.add(type); ports.push({ type, ratio }); } };
  for (const h of s.board.harbors) { const e = s.board.edges[h.edge]; if ([e.a, e.b].some(v => s.buildings[v]?.owner === id)) add(h.type, h.type === 'any' ? 3 : 2); }
  for (const pt of s.sf.ports ?? []) if (pt.player === id) add(pt.type, pt.type === 'any' ? 3 : 2);
  ports.sort((a, b) => b.ratio - a.ratio || a.type.localeCompare(b.type));

  const ckS = s.ck;
  const ks = ckS ? ckS.knights.filter(k => k.owner === id) : [];
  const ck: PStats['ck'] = ckS ? {
    knights: [1, 2, 3].map(l => ks.filter(k => k.level === l).length) as [number, number, number],
    active: ks.filter(k => k.active).length, total: ks.length,
    improve: ckS.improvements[id] as Record<Improvement, number>, metros, walls: ckS.walls[id] ?? walls,
    progress: ckS.handCounts?.[id] ?? ckS.hands[id]?.length ?? 0, comm: p.commCount ?? 0,
    defenders: ckS.defenderTokens[id] ?? 0, merchant: ckS.merchant?.owner === id,
  } : null;

  const bonus = s.sf.bonus[id] ?? 0;
  const lines: PStats['vpLines'] = [];
  const L = (label: string, vp: number) => { if (vp) lines.push({ label, vp }); };
  L(`Settlements ×${settle}`, settle); L(`Cities ×${city}`, city * 2);
  L('Longest road', hasRoad ? 2 : 0); L('Largest army', hasArmy ? 2 : 0);
  L('Island / token bonus', bonus);
  if (ck) { L(`Metropolis ×${metros}`, metros * 2); L('Defender tokens', ck.defenders); L('Merchant', ck.merchant ? 1 : 0); }
  L('Progress VP cards', ckS ? ckS.vpCards[id]?.length ?? 0 : 0);
  L('VP cards', over && devAll ? devAll.victoryPoint ?? 0 : 0);
  const rest = p.vp - lines.reduce((a, l) => a + l.vp, 0);
  L(s.scenario === 'cloth' ? 'Cloth' : 'Other', rest > 0 ? rest : 0);

  const w = s.sf.wonders?.tiles.find(t => t.owner === id); const fort = s.sf.pirates?.fortresses.find(f => f.player === id);
  const cloth = s.sf.cloth?.held[id];
  const sf = s.scenario !== 'base' ? { bonus, cloth, wonder: w ? `${w.level}/4` : undefined, fort: fort ? (fort.captured ? 'captured' : `${fort.lairs} lairs left`) : undefined } : null;

  const pieces: PStats['pieces'] = [
    { key: 'settlement', built: settle, max: LIMITS.settlement }, { key: 'city', built: city, max: LIMITS.city }, { key: 'road', built: roads, max: LIMITS.road },
  ];
  if (s.scenario !== 'base') pieces.push({ key: 'ship', built: ships, max: LIMITS.ship });
  return {
    id, name: p.name.replace(/ \(bot\)$/, ''), bot: / \(bot\)$/.test(p.name), color: p.color, me: s.me === id,
    vp: p.vp, totalVp, hiddenVp, cards: p.handCount, devCount: p.devCount, hand, dev,
    knights: p.knightsPlayed, hasArmy, armyLen: hasArmy ? s.largestArmy.size ?? null : null,
    roadLen, hasRoad, pieces, ports, vpLines: lines, sf, ck,
  };
}

import { newGame, SCENARIOS, SF_SCENARIOS, hexNeighbors, isLandTerrain } from '../src/engine';

for (const id of SF_SCENARIOS) {
  const s = newGame(7, ['a', 'b', 'c', 'd'], { scenario: id });
  const hs = s.board.hexes;
  const cnt: Record<string, number> = {};
  for (const h of hs) cnt[h.terrain] = (cnt[h.terrain] ?? 0) + 1;
  const bad: string[] = [];
  for (const h of hs) if (isLandTerrain(h.terrain) && h.terrain !== 'desert')
    for (const n of hexNeighbors(s.board, h.id)) { const o = hs[n]; if (isLandTerrain(o.terrain) && o.terrain !== 'desert' && o.region !== h.region) bad.push(`${h.id}(r${h.region})~${o.id}(r${o.region})`); }
  const regions = [...new Set(hs.filter(h => isLandTerrain(h.terrain)).map(h => h.region))].sort();
  const numbered = hs.filter(h => h.number !== null).length;
  console.log(id, 'hexes', hs.length, 'v', s.board.vertices.length, 'e', s.board.edges.length, JSON.stringify(cnt), 'regions', regions.join(','), 'numbered', numbered, 'harbors', s.board.harbors.length, 'tokens', Object.keys(s.sf.tokens).length, 'ADJ-ISSUES', bad.length ? bad.join(' ') : 'none');
}
void SCENARIOS;

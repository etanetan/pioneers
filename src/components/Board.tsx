'use client';
import type { GameState } from '@/engine';

const S = 60;
export const TERRAIN_COLOR: Record<string, string> = {
  lumber: '#2f7d46', wool: '#9ccf6a', grain: '#e5c24b', brick: '#c0643c', ore: '#7a8794', desert: '#dccb97',
};
export const TERRAIN_LABEL: Record<string, string> = {
  lumber: 'Forest', wool: 'Meadow', grain: 'Wheat', brick: 'Clay', ore: 'Rock', desert: 'Dunes',
};
export const PORT_LABEL = (t: string) => (t === 'any' ? '3:1' : `2:1 ${t}`);

interface Props {
  s: GameState;
  vertexSpots: Set<number>; edgeSpots: Set<number>; hexSpots: Set<number>;
  onVertex: (v: number) => void; onEdge: (e: number) => void; onHex: (h: number) => void;
}
const px = (x: number) => x * S;

export default function Board({ s, vertexSpots, edgeSpots, hexSpots, onVertex, onEdge, onHex }: Props) {
  const b = s.board;
  return (
    <svg viewBox="-360 -330 720 660" aria-label="board">
      <defs><pattern id="wave" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M0 10 Q5 5 10 10 T20 10" stroke="#ffffff22" fill="none" /></pattern></defs>
      <rect x="-360" y="-330" width="720" height="660" fill="url(#wave)" />
      {b.hexes.map(h => {
        const cx = px(Math.sqrt(3) * (h.q + h.r / 2)), cy = px(1.5 * h.r);
        const pts = h.vertices.map(v => `${px(b.vertices[v].x)},${px(b.vertices[v].y)}`).join(' ');
        const hot = h.number === 6 || h.number === 8;
        return (
          <g key={h.id} onClick={() => hexSpots.has(h.id) && onHex(h.id)} style={{ cursor: hexSpots.has(h.id) ? 'pointer' : 'default' }}>
            <polygon points={pts} fill={TERRAIN_COLOR[h.terrain]} stroke="#f3e9c6" strokeWidth={3} />
            <text x={cx} y={cy - 28} textAnchor="middle" fontSize={10} fill="#0008">{TERRAIN_LABEL[h.terrain]}</text>
            {h.number && (<>
              <circle cx={cx} cy={cy} r={17} fill="#f6efd8" stroke="#6b5b3a" />
              <text x={cx} y={cy + 6} textAnchor="middle" fontSize={17} fontWeight={700} fill={hot ? '#c0262d' : '#222'}>{h.number}</text>
            </>)}
            {s.robber === h.id && <g><ellipse cx={cx} cy={cy + 26} rx={9} ry={6} fill="#111" /><circle cx={cx} cy={cy + 14} r={9} fill="#222" stroke="#fff" /></g>}
            {hexSpots.has(h.id) && <polygon points={pts} fill="#fff" opacity={0.25} />}
          </g>
        );
      })}
      {b.harbors.map((h, i) => {
        const e = b.edges[h.edge]; const A = b.vertices[e.a], B = b.vertices[e.b];
        const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2; const len = Math.hypot(mx, my) || 1;
        const hx = px(mx + (mx / len) * 0.75), hy = px(my + (my / len) * 0.75);
        return (
          <g key={i}>
            <line x1={px(A.x)} y1={px(A.y)} x2={hx} y2={hy} stroke="#5a3a1a" strokeWidth={3} />
            <line x1={px(B.x)} y1={px(B.y)} x2={hx} y2={hy} stroke="#5a3a1a" strokeWidth={3} />
            <circle cx={hx} cy={hy} r={19} fill="#f6efd8" stroke="#5a3a1a" strokeWidth={2} />
            <text x={hx} y={hy - 1} textAnchor="middle" fontSize={9} fontWeight={700} fill="#222">{h.type === 'any' ? '3:1' : '2:1'}</text>
            {h.type !== 'any' && <text x={hx} y={hy + 9} textAnchor="middle" fontSize={8} fill={TERRAIN_COLOR[h.type] === '#e5c24b' ? '#8a6d00' : '#222'}>{h.type}</text>}
          </g>
        );
      })}
      {b.edges.map(e => {
        const A = b.vertices[e.a], B = b.vertices[e.b]; const owner = s.roads[e.id];
        const can = edgeSpots.has(e.id);
        if (owner === null && !can) return null;
        return (
          <g key={e.id} onClick={() => can && onEdge(e.id)} style={{ cursor: can ? 'pointer' : 'default' }}>
            {owner !== null
              ? <line x1={px(A.x)} y1={px(A.y)} x2={px(B.x)} y2={px(B.y)} stroke={s.players[owner].color} strokeWidth={9} strokeLinecap="round" />
              : <line x1={px(A.x)} y1={px(A.y)} x2={px(B.x)} y2={px(B.y)} stroke="#fff" strokeOpacity={0.6} strokeWidth={12} strokeLinecap="round" strokeDasharray="2 10" />}
            {owner !== null && <line x1={px(A.x)} y1={px(A.y)} x2={px(B.x)} y2={px(B.y)} stroke="#0006" strokeWidth={2} strokeLinecap="round" />}
          </g>
        );
      })}
      {b.vertices.map(v => {
        const bd = s.buildings[v.id]; const can = vertexSpots.has(v.id);
        if (!bd && !can) return null;
        const x = px(v.x), y = px(v.y);
        return (
          <g key={v.id} onClick={() => can && onVertex(v.id)} style={{ cursor: can ? 'pointer' : 'default' }}>
            {bd ? (bd.kind === 'settlement'
              ? <polygon points={`${x - 10},${y + 8} ${x - 10},${y - 3} ${x},${y - 12} ${x + 10},${y - 3} ${x + 10},${y + 8}`} fill={s.players[bd.owner].color} stroke="#111" strokeWidth={2} />
              : <polygon points={`${x - 14},${y + 10} ${x - 14},${y - 6} ${x - 5},${y - 6} ${x - 5},${y - 14} ${x + 5},${y - 14} ${x + 5},${y - 6} ${x + 14},${y - 6} ${x + 14},${y + 10}`} fill={s.players[bd.owner].color} stroke="#111" strokeWidth={2} />)
              : <circle cx={x} cy={y} r={9} fill="#fff" fillOpacity={0.7} stroke="#fff" strokeDasharray="3 3" />}
            {can && bd && <circle cx={x} cy={y} r={16} fill="none" stroke="#fff" strokeWidth={3} strokeDasharray="3 3" />}
          </g>
        );
      })}
    </svg>
  );
}

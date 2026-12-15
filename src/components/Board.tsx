'use client';
import type { ClientState } from '@/engine';

const S = 60;
export const TERRAIN_COLOR: Record<string, string> = {
  lumber: '#2f8f46', wool: '#93c83e', grain: '#f3c53a', brick: '#df6b35', ore: '#98a1a9', desert: '#e9dba6',
};
export const TERRAIN_DARK: Record<string, string> = {
  lumber: '#1f6a31', wool: '#6a9a22', grain: '#c99a12', brick: '#a9461b', ore: '#6f7880', desert: '#c4b377',
};
export const RES_ICON: Record<string, string> = { lumber: '🌲', wool: '🐑', grain: '🌾', brick: '🧱', ore: '⛰️', desert: '🌵' };
export const RES_NAME: Record<string, string> = { lumber: 'Lumber', wool: 'Wool', grain: 'Grain', brick: 'Brick', ore: 'Ore' };
const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

interface Props {
  s: ClientState; myColor: string;
  vertexSpots: Set<number>; edgeSpots: Set<number>; hexSpots: Set<number>;
  onVertex: (v: number) => void; onEdge: (e: number) => void; onHex: (h: number) => void;
}
const px = (x: number) => x * S;

export default function Board({ s, myColor, vertexSpots, edgeSpots, hexSpots, onVertex, onEdge, onHex }: Props) {
  const b = s.board;
  const hexPts = (h: typeof b.hexes[number]) => h.vertices.map(v => `${px(b.vertices[v].x)},${px(b.vertices[v].y)}`).join(' ');
  return (
    <svg viewBox="-340 -312 680 624" aria-label="board" className="board">
      <defs>
        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9" /></filter>
        <filter id="drop"><feDropShadow dx="0" dy="2" stdDeviation="1.5" floodOpacity=".45" /></filter>
        <pattern id="wave" width="44" height="26" patternUnits="userSpaceOnUse"><path d="M0 13 Q11 5 22 13 T44 13" stroke="#ffffff1c" strokeWidth="2" fill="none" /></pattern>
      </defs>
      <rect x="-600" y="-500" width="1200" height="1000" fill="url(#wave)" />
      {/* island: glow + sand rim */}
      <g strokeLinejoin="round">
        {b.hexes.map(h => <polygon key={'g' + h.id} points={hexPts(h)} fill="#7fe4ff" stroke="#7fe4ff" strokeWidth={30} filter="url(#glow)" opacity={0.8} />)}
        {b.hexes.map(h => <polygon key={'r' + h.id} points={hexPts(h)} fill="#ecc785" stroke="#ecc785" strokeWidth={20} />)}
      </g>
      {b.hexes.map(h => {
        const cx = px(Math.sqrt(3) * (h.q + h.r / 2)), cy = px(1.5 * h.r);
        const hot = h.number === 6 || h.number === 8; const can = hexSpots.has(h.id);
        return (
          <g key={h.id} data-testid={`hex-${h.id}`} onClick={() => can && onHex(h.id)} style={{ cursor: can ? 'pointer' : 'default' }}>
            <polygon points={hexPts(h)} fill={TERRAIN_COLOR[h.terrain]} stroke={TERRAIN_DARK[h.terrain]} strokeWidth={2} strokeLinejoin="round" />
            <text x={cx} y={h.number ? cy - 21 : cy + 8} textAnchor="middle" fontSize={h.number ? 20 : 30} opacity={0.9}>{RES_ICON[h.terrain]}</text>
            {h.number && (<g filter="url(#drop)">
              <circle cx={cx} cy={cy + 8} r={18} fill="#f8f1dc" stroke="#cdbb8a" strokeWidth={1.5} />
              <text x={cx} y={cy + 13} textAnchor="middle" fontSize={17} fontWeight={800} fill={hot ? '#c8202a' : '#2a2a2a'}>{h.number}</text>
              <g fill={hot ? '#c8202a' : '#444'}>{Array.from({ length: PIPS[h.number!] }).map((_, i) => <circle key={i} cx={cx + (i - (PIPS[h.number!] - 1) / 2) * 4.4} cy={cy + 20} r={1.4} />)}</g>
            </g>)}
            {s.robber === h.id && <g filter="url(#drop)" transform={`translate(${cx + (h.number ? 22 : 0)},${cy + (h.number ? -2 : 4)})`}>
              <ellipse cx={0} cy={14} rx={9} ry={4} fill="#0004" /><path d="M-8 14 Q-8 0 0 -2 Q8 0 8 14 Z" fill="#222" stroke="#000" /><circle cx={0} cy={-8} r={6.5} fill="#2b2b2b" stroke="#000" /></g>}
            {can && <polygon points={hexPts(h)} fill="#fff" fillOpacity={0.3} className="pulse" />}
          </g>
        );
      })}
      {b.harbors.map((h, i) => {
        const e = b.edges[h.edge]; const A = b.vertices[e.a], B = b.vertices[e.b];
        const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2; const len = Math.hypot(mx, my) || 1;
        const hx = px(mx + (mx / len) * 0.8), hy = px(my + (my / len) * 0.8);
        return (
          <g key={i} filter="url(#drop)">
            <line x1={px(A.x)} y1={px(A.y)} x2={hx} y2={hy} stroke="#8a5a2b" strokeWidth={4} strokeLinecap="round" />
            <line x1={px(B.x)} y1={px(B.y)} x2={hx} y2={hy} stroke="#8a5a2b" strokeWidth={4} strokeLinecap="round" />
            <circle cx={hx} cy={hy} r={19} fill={h.type === 'any' ? '#f4ead0' : TERRAIN_COLOR[h.type]} stroke="#fff" strokeWidth={2.5} />
            {h.type !== 'any' && <text x={hx} y={hy - 3} textAnchor="middle" fontSize={13}>{RES_ICON[h.type]}</text>}
            <text x={hx} y={hy + (h.type === 'any' ? 5 : 12)} textAnchor="middle" fontSize={h.type === 'any' ? 13 : 10} fontWeight={800} fill={h.type === 'any' ? '#333' : '#fff'} stroke={h.type === 'any' ? 'none' : '#0006'} strokeWidth={0.4}>{h.type === 'any' ? '3:1' : '2:1'}</text>
          </g>
        );
      })}
      {b.edges.map(e => {
        const A = b.vertices[e.a], B = b.vertices[e.b]; const owner = s.roads[e.id];
        const can = edgeSpots.has(e.id);
        if (owner === null && !can) return null;
        const l = { x1: px(A.x), y1: px(A.y), x2: px(B.x), y2: px(B.y) };
        return (
          <g key={e.id} data-testid={`edge-${e.id}`} onClick={() => can && onEdge(e.id)} style={{ cursor: can ? 'pointer' : 'default' }}>
            {owner !== null
              ? <><line {...l} stroke="#000a" strokeWidth={11} strokeLinecap="round" /><line {...l} stroke={s.players[owner].color} strokeWidth={7} strokeLinecap="round" /></>
              : <><line {...l} stroke="transparent" strokeWidth={34} strokeLinecap="round" /><line {...l} stroke="#fff" strokeOpacity={0.22} strokeWidth={16} strokeLinecap="round" /><line {...l} stroke={myColor} strokeOpacity={0.75} strokeWidth={7} strokeLinecap="round" className="pulse" /></>}
          </g>
        );
      })}
      {b.vertices.map(v => {
        const bd = s.buildings[v.id]; const can = vertexSpots.has(v.id);
        if (!bd && !can) return null;
        const x = px(v.x), y = px(v.y);
        const col = bd ? s.players[bd.owner].color : myColor;
        const settle = `${x - 10},${y + 8} ${x - 10},${y - 3} ${x},${y - 13} ${x + 10},${y - 3} ${x + 10},${y + 8}`;
        const city = `${x - 15},${y + 10} ${x - 15},${y - 5} ${x - 6},${y - 5} ${x - 6},${y - 13} ${x + 4},${y - 20} ${x + 14},${y - 13} ${x + 14},${y - 5} ${x + 15},${y - 5} ${x + 15},${y + 10}`;
        return (
          <g key={v.id} data-testid={`vertex-${v.id}`} onClick={() => can && onVertex(v.id)} style={{ cursor: can ? 'pointer' : 'default' }} filter={bd ? 'url(#drop)' : undefined}>
            {bd ? <polygon points={bd.kind === 'settlement' ? settle : city} fill={col} stroke="#000" strokeWidth={2} strokeLinejoin="round" />
              : <><circle cx={x} cy={y} r={13} fill="#fff" fillOpacity={0.25} /><polygon points={settle} fill={col} fillOpacity={0.7} stroke="#fff" strokeWidth={1.5} className="pulse" /></>}
            {can && <circle cx={x} cy={y - 3} r={34} fill="transparent" />}
            {can && bd && <circle cx={x} cy={y - 3} r={20} fill="none" stroke="#fff" strokeWidth={3} strokeDasharray="4 4" className="pulse" />}
          </g>
        );
      })}
    </svg>
  );
}

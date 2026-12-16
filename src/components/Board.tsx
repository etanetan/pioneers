'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ClientState } from '@/engine';
import { pickTap } from '@/lib/sfui';

const S = 60;
export const TERRAIN_COLOR: Record<string, string> = {
  lumber: '#2f8f46', wool: '#93c83e', grain: '#f3c53a', brick: '#df6b35', ore: '#98a1a9', desert: '#e9dba6',
  gold: '#e9a60c', sea: '#1f78c4', fog: '#aeb8c2',
};
export const TERRAIN_DARK: Record<string, string> = {
  lumber: '#1f6a31', wool: '#6a9a22', grain: '#c99a12', brick: '#a9461b', ore: '#6f7880', desert: '#c4b377',
  gold: '#8a5a00', sea: '#4aa0e0', fog: '#7f8b97',
};
export const RES_ICON: Record<string, string> = { lumber: '🌲', wool: '🐑', grain: '🌾', brick: '🧱', ore: '⛰️', desert: '🌵', gold: '🪙' };
export const RES_NAME: Record<string, string> = { lumber: 'Lumber', wool: 'Wool', grain: 'Grain', brick: 'Brick', ore: 'Ore', gold: 'Gold' };
const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
const isLand = (t: string) => t !== 'sea' && t !== 'fog';

interface Props {
  s: ClientState; myColor: string;
  vertexSpots: Set<number>; edgeSpots: Set<number>; hexSpots: Set<number>;
  onVertex: (v: number) => void; onEdge: (e: number) => void; onHex: (h: number) => void;
  /** Seafarers: legal ship destinations (build or move) */
  shipSpots?: Set<number>; onShipSpot?: (e: number) => void;
  /** New World: coastal edges where the next port may be placed */
  portSpots?: Set<number>; onPortSpot?: (e: number) => void;
  /** Seafarers: own ships that can be selected to move, and the one currently selected */
  movableShips?: Set<number>; selectedShip?: number | null; onShipPick?: (e: number) => void;
  /** edges the player must choose between after an ambiguous tap (drawn with A/B/C labels) + callback when a tap is ambiguous */
  choose?: number[]; onAmbiguous?: (x: number, y: number, ids: number[]) => void;
}

/** SVG viewBox for a board: the base board keeps its fixed frame; scenario maps fit their vertex extents. */
export function boardViewBox(b: ClientState['board'], base: boolean) {
  if (base) return { x: -340, y: -312, w: 680, h: 624 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const v of b.vertices) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
  const pad = 80;
  return { x: x0 * S - pad, y: y0 * S - pad, w: (x1 - x0) * S + 2 * pad, h: (y1 - y0) * S + 2 * pad };
}
const px = (x: number) => x * S;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Boat lying along an edge (hull + mast + sail), drawn in a frame rotated to the edge. */
function ShipPiece({ x1, y1, x2, y2, color, warship, ghost, selected }: { x1: number; y1: number; x2: number; y2: number; color: string; warship?: boolean; ghost?: boolean; selected?: boolean }) {
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2; let ang = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
  if (ang > 90) ang -= 180; if (ang <= -90) ang += 180;
  return (
    <g transform={`translate(${mx},${my}) rotate(${ang}) scale(1.3)`} opacity={ghost ? 0.75 : 1} className={ghost ? 'pulse' : undefined}>
      {selected && <ellipse cx={0} cy={0} rx={30} ry={20} fill="none" stroke="#fff" strokeWidth={3} strokeDasharray="5 4" />}
      <ellipse cx={0} cy={9} rx={22} ry={3.5} fill="#0004" />
      <path d="M-21 -1 L21 -1 L15 8 L-15 8 Z" fill={warship ? '#25272b' : color} stroke="#000" strokeWidth={2} strokeLinejoin="round" />
      {warship && <path d="M-18 2 L18 2" stroke={color} strokeWidth={3} />}
      <line x1={0} y1={-1} x2={0} y2={-20} stroke="#000" strokeWidth={2.6} strokeLinecap="round" />
      <polygon points="2,-19 2,-4 17,-4" fill={warship ? color : '#fff6dc'} stroke="#000" strokeWidth={1.6} strokeLinejoin="round" />
      <polygon points="-2,-16 -2,-4 -13,-4" fill={warship ? color : '#fff6dc'} stroke="#000" strokeWidth={1.4} strokeLinejoin="round" />
      {warship && <text x={0} y={5} textAnchor="middle" fontSize={9} fill="#fff">⚔</text>}
    </g>
  );
}

function PiratePiece({ x, y, fleet }: { x: number; y: number; fleet?: boolean }) {
  return (
    <g transform={`translate(${x},${y})`} filter="url(#drop)" data-testid={fleet ? 'pirate-fleet' : 'pirate'}>
      <ellipse cx={0} cy={15} rx={20} ry={5} fill="#0005" />
      <path d="M-20 4 L20 4 L13 15 L-13 15 Z" fill={fleet ? '#7a1010' : '#17181c'} stroke="#000" strokeWidth={1.5} />
      <line x1={0} y1={4} x2={0} y2={-22} stroke="#000" strokeWidth={3} />
      <polygon points="1,-22 1,0 17,0" fill={fleet ? '#b3261e' : '#2b2d33'} stroke="#000" strokeWidth={1.5} />
      <polygon points="-1,-19 -1,0 -14,0" fill={fleet ? '#b3261e' : '#2b2d33'} stroke="#000" strokeWidth={1.5} />
      <text x={0} y={-8} textAnchor="middle" fontSize={13}>☠️</text>
    </g>
  );
}

export default function Board({ s, myColor, vertexSpots, edgeSpots, hexSpots, onVertex, onEdge, onHex, shipSpots, onShipSpot, movableShips, selectedShip, onShipPick, choose, onAmbiguous, portSpots, onPortSpot }: Props) {
  const b = s.board;
  const base = s.scenario === 'base';
  const hexPts = (h: typeof b.hexes[number]) => h.vertices.map(v => `${px(b.vertices[v].x)},${px(b.vertices[v].y)}`).join(' ');
  const sf = s.sf;

  // viewBox: the base board keeps its fixed frame; scenario maps fit their hex extents
  const vb = useMemo(() => boardViewBox(b, base), [base, b]);

  // rendered px per viewBox unit, to keep tap targets >= ~44 CSS px
  const ref = useRef<SVGSVGElement>(null); const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const upd = () => { const r = el.getBoundingClientRect(); if (r.width > 0) setScale(Math.min(r.width / vb.w, r.height / vb.h)); };
    upd(); const ro = new ResizeObserver(upd); ro.observe(el); return () => ro.disconnect();
  }, [vb.w, vb.h]);
  const vHit = clamp(24 / scale, 34, 62);

  // Edge taps (road / ship ghosts / own ships to move) are resolved at the svg level: the NEAREST spot to the tap wins,
  // and a tap that lands between two spots opens a small A/B chooser instead of guessing (fixes mis-taps on phones).
  const onSvgClick = (ev: React.MouseEvent) => {
    const svg = ref.current; const ctm = svg?.getScreenCTM(); if (!svg || !ctm) return;
    const kinds = new Map<number, 'ship' | 'pick' | 'road' | 'port'>();
    edgeSpots.forEach(e => kinds.set(e, 'road')); movableShips?.forEach(e => kinds.set(e, 'pick')); shipSpots?.forEach(e => kinds.set(e, 'ship')); portSpots?.forEach(e => kinds.set(e, 'port'));
    if (!kinds.size) return;
    const act = (id: number) => { const k = kinds.get(id); if (k === 'ship') onShipSpot?.(id); else if (k === 'pick') onShipPick?.(id); else if (k === 'port') onPortSpot?.(id); else onEdge(id); };
    // synthetic clicks (keyboard / el.click(), no coordinates): trust the element that was hit
    const hit = (ev.target as Element).closest?.('[data-testid^="edge-"]');
    if (ev.detail === 0 && hit) { const id = Number(hit.getAttribute('data-testid')!.slice(5)); if (kinds.has(id)) act(id); return; }
    const cands = [...kinds.keys()].map(id => {
      const e = b.edges[id]; const A = b.vertices[e.a], B = b.vertices[e.b];
      const p = new DOMPoint(px((A.x + B.x) / 2), px((A.y + B.y) / 2)).matrixTransform(ctm);
      return { id, x: p.x, y: p.y };
    });
    const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    const r = pickTap(ev.clientX, ev.clientY, cands, coarse ? 44 : 36, coarse ? 16 : 10);
    if (r.kind === 'none') return;
    if (r.kind === 'choose') { onAmbiguous?.(ev.clientX, ev.clientY, r.ids); return; }
    act(r.id);
  };

  const center = (hid: number) => { const h = b.hexes[hid]; return { x: px(Math.sqrt(3) * (h.q + h.r / 2)), y: px(1.5 * h.r) }; };
  const warships = new Set(sf.pirates?.warships ?? []);
  const villageOf = (hid: number) => sf.cloth?.villages.find(v => v.hex === hid);
  const track = sf.pirates?.track ?? [];
  const fleetHex = sf.pirates ? track[sf.pirates.pos] : undefined;
  const wonderOwner = (id: string) => { const o = sf.wonders?.tiles.find(t => t.id === id)?.owner; return o == null ? null : s.players[o]?.color ?? null; };

  return (
    <svg ref={ref} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} aria-label="board" className="board" data-scenario={s.scenario} onClick={onSvgClick}>
      <defs>
        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9" /></filter>
        <filter id="drop"><feDropShadow dx="0" dy="2" stdDeviation="1.5" floodOpacity=".45" /></filter>
        <pattern id="wave" width="44" height="26" patternUnits="userSpaceOnUse"><path d="M0 13 Q11 5 22 13 T44 13" stroke="#ffffff1c" strokeWidth="2" fill="none" /></pattern>
        <pattern id="wave2" width="30" height="18" patternUnits="userSpaceOnUse"><path d="M0 9 Q7.5 2 15 9 T30 9" stroke="#ffffff55" strokeWidth="1.8" fill="none" /></pattern>
        <radialGradient id="mist" cx="50%" cy="45%" r="65%"><stop offset="0%" stopColor="#e4e9ee" /><stop offset="100%" stopColor="#8e9aa6" /></radialGradient>
        <linearGradient id="goldgrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#ffe98a" /><stop offset="55%" stopColor="#f0aa12" /><stop offset="100%" stopColor="#b9740a" /></linearGradient>
      </defs>
      <rect x="-1200" y="-1000" width="2400" height="2000" fill="url(#wave)" />
      {/* open sea (Seafarers): deeper water so the frame and sea lanes read clearly */}
      {!base && b.hexes.filter(h => h.terrain === 'sea').map(h => (
        <g key={'sea' + h.id}>
          <polygon points={hexPts(h)} fill="#1f78c4" stroke="#7cc4f2" strokeOpacity={0.55} strokeWidth={1.5} strokeLinejoin="round" />
          <polygon points={hexPts(h)} fill="url(#wave2)" opacity={0.5} />
        </g>
      ))}
      {/* land: glow + sand rim (never around open sea) */}
      <g strokeLinejoin="round">
        {b.hexes.filter(h => h.terrain !== 'sea').map(h => <polygon key={'g' + h.id} points={hexPts(h)} fill="#7fe4ff" stroke="#7fe4ff" strokeWidth={30} filter="url(#glow)" opacity={h.terrain === 'fog' ? 0.35 : 0.8} />)}
        {b.hexes.filter(h => h.terrain !== 'sea').map(h => <polygon key={'r' + h.id} points={hexPts(h)} fill={h.terrain === 'fog' ? '#c3ccd5' : '#ecc785'} stroke={h.terrain === 'fog' ? '#c3ccd5' : '#ecc785'} strokeWidth={20} />)}
      </g>
      {b.hexes.map(h => {
        const { x: cx, y: cy } = center(h.id);
        const hot = h.number === 6 || h.number === 8; const can = hexSpots.has(h.id);
        const sea = h.terrain === 'sea', fog = h.terrain === 'fog';
        const vil = h.village ? villageOf(h.id) : undefined;
        return (
          <g key={h.id} data-testid={`hex-${h.id}`} data-terrain={h.terrain} onClick={() => can && onHex(h.id)} style={{ cursor: can ? 'pointer' : 'default' }}>
            {!sea && <polygon points={hexPts(h)} fill={fog ? 'url(#mist)' : h.terrain === 'gold' ? 'url(#goldgrad)' : TERRAIN_COLOR[h.terrain]} stroke={TERRAIN_DARK[h.terrain]} strokeWidth={2} strokeLinejoin="round" />}
            {h.terrain === 'gold' && <g fill="#fff6c8" opacity={0.9} pointerEvents="none"><text x={cx - 34} y={cy - 18} fontSize={14}>✦</text><text x={cx + 24} y={cy - 4} fontSize={11}>✦</text><text x={cx - 24} y={cy + 36} fontSize={11}>✦</text><text x={cx + 20} y={cy + 40} fontSize={14}>✦</text></g>}
            {sea && <polygon points={hexPts(h)} fill="transparent" />}
            {fog && <g opacity={0.7} fill="#fff"><circle cx={cx - 22} cy={cy - 14} r={14} /><circle cx={cx + 20} cy={cy - 18} r={11} /><circle cx={cx - 8} cy={cy + 20} r={13} /><circle cx={cx + 26} cy={cy + 14} r={10} /></g>}
            {fog && <text x={cx} y={cy + 14} textAnchor="middle" fontSize={40} fontWeight={900} fill="#56626e" stroke="#fff" strokeWidth={1}>?</text>}
            {!sea && !fog && <text x={cx} y={h.number ? cy - 21 : cy + 8} textAnchor="middle" fontSize={h.number ? 20 : 30} opacity={0.9}>{RES_ICON[h.terrain]}</text>}
            {h.number && (<g filter="url(#drop)">
              <circle cx={cx} cy={cy + 8} r={18} fill="#f8f1dc" stroke="#cdbb8a" strokeWidth={1.5} />
              <text x={cx} y={cy + 13} textAnchor="middle" fontSize={17} fontWeight={800} fill={hot ? '#c8202a' : '#2a2a2a'}>{h.number}</text>
              <g fill={hot ? '#c8202a' : '#444'}>{Array.from({ length: PIPS[h.number!] }).map((_, i) => <circle key={i} cx={cx + (i - (PIPS[h.number!] - 1) / 2) * 4.4} cy={cy + 20} r={1.4} />)}</g>
            </g>)}
            {h.village && (
              <g data-testid={`village-${h.id}`} filter="url(#drop)">
                <rect x={cx - 31} y={cy + 28} width={62} height={19} rx={9.5} fill="#5b2a86" stroke="#fff" strokeWidth={1.5} />
                <text x={cx - 17} y={cy + 42} textAnchor="middle" fontSize={13}>🏘️</text>
                <text x={cx + 7} y={cy + 42} fontSize={12} fontWeight={800} fill="#fff">{vil ? vil.cloth : '?'}🧵</text>
                {vil?.traders.map((t, i) => <circle key={t} cx={cx - 22 + i * 11} cy={cy + 52} r={4.2} fill={s.players[t]?.color} stroke="#000" strokeWidth={1} />)}
              </g>
            )}
            {s.robber === h.id && <g filter="url(#drop)" transform={`translate(${cx + (h.number ? 22 : 0)},${cy + (h.number ? -2 : 4)})`}>
              <ellipse cx={0} cy={14} rx={9} ry={4} fill="#0004" /><path d="M-8 14 Q-8 0 0 -2 Q8 0 8 14 Z" fill="#222" stroke="#000" /><circle cx={0} cy={-8} r={6.5} fill="#2b2b2b" stroke="#000" /></g>}
            {sf.pirate === h.id && <PiratePiece x={cx} y={cy - 6} />}
            {fleetHex === h.id && <PiratePiece x={cx} y={cy - 6} fleet />}
            {can && <polygon points={hexPts(h)} fill="#fff" fillOpacity={0.3} stroke="#fff" strokeOpacity={0.8} strokeWidth={2} className="pulse" />}
          </g>
        );
      })}
      {/* Pirate Islands: the fleet's track */}
      {track.map((hid, i) => {
        const h = b.hexes[hid]; if (!h) return null; const { x, y } = center(hid); const cur = i === sf.pirates!.pos;
        return (
          <g key={'tr' + i} pointerEvents="none">
            <polygon points={hexPts(h)} fill={cur ? '#ff3b30' : 'none'} fillOpacity={0.22} stroke="#ff6b61" strokeWidth={cur ? 4 : 2} strokeDasharray={cur ? undefined : '6 5'} strokeOpacity={cur ? 1 : 0.7} />
            <circle cx={x} cy={y - 40} r={9} fill={cur ? '#b3261e' : '#000a'} stroke="#fff" strokeWidth={1} />
            <text x={x} y={y - 36} textAnchor="middle" fontSize={11} fontWeight={800} fill="#fff">{i + 1}</text>
          </g>
        );
      })}
      {b.harbors.map((h, i) => {
        const e = b.edges[h.edge]; const A = b.vertices[e.a], B = b.vertices[e.b];
        const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
        let dx = mx, dy = my; // base board: away from the board centre
        if (!base) { // away from the land hex on this edge
          const land = e.hexes.find(x => isLand(b.hexes[x].terrain)) ?? e.hexes[0]; const c = center(land);
          dx = mx - c.x / S; dy = my - c.y / S;
        }
        const len = Math.hypot(dx, dy) || 1;
        const hx = px(mx + (dx / len) * 0.8), hy = px(my + (dy / len) * 0.8);
        return (
          <g key={i} filter="url(#drop)" data-testid={`harbor-${i}`}>
            <line x1={px(A.x)} y1={px(A.y)} x2={hx} y2={hy} stroke="#8a5a2b" strokeWidth={4} strokeLinecap="round" />
            <line x1={px(B.x)} y1={px(B.y)} x2={hx} y2={hy} stroke="#8a5a2b" strokeWidth={4} strokeLinecap="round" />
            <circle cx={hx} cy={hy} r={19} fill={h.type === 'any' ? '#f4ead0' : TERRAIN_COLOR[h.type]} stroke="#fff" strokeWidth={2.5} />
            {h.type !== 'any' && <text x={hx} y={hy - 3} textAnchor="middle" fontSize={13}>{RES_ICON[h.type]}</text>}
            <text x={hx} y={hy + (h.type === 'any' ? 5 : 12)} textAnchor="middle" fontSize={h.type === 'any' ? 13 : 10} fontWeight={800} fill={h.type === 'any' ? '#333' : '#fff'} stroke={h.type === 'any' ? 'none' : '#0006'} strokeWidth={0.4}>{h.type === 'any' ? '3:1' : '2:1'}</text>
          </g>
        );
      })}
      {b.edges.map(e => {
        const A = b.vertices[e.a], B = b.vertices[e.b]; const owner = s.roads[e.id]; const ship = sf.ships[e.id];
        const can = edgeSpots.has(e.id), canShip = !!shipSpots?.has(e.id), pick = !!movableShips?.has(e.id), canPort = !!portSpots?.has(e.id);
        if (owner === null && ship === null && !can && !canShip && !canPort) return null;
        const l = { x1: px(A.x), y1: px(A.y), x2: px(B.x), y2: px(B.y) };
        if (ship !== null) {
          const sel = selectedShip === e.id;
          return (
            <g key={e.id} data-testid={`edge-${e.id}`} data-ship={ship} style={{ cursor: pick ? 'pointer' : 'default' }}>
              {pick && !sel && <ellipse cx={(l.x1 + l.x2) / 2} cy={(l.y1 + l.y2) / 2} rx={28} ry={19} fill="#ffffff22" stroke="#ffd75e" strokeWidth={2.5} className="pulse" />}
              <g filter="url(#drop)"><ShipPiece {...l} color={s.players[ship].color} warship={warships.has(e.id)} selected={sel} /></g>
            </g>
          );
        }
        if (owner !== null) {
          return (
            <g key={e.id} data-testid={`edge-${e.id}`}>
              <line {...l} stroke="#000a" strokeWidth={11} strokeLinecap="round" /><line {...l} stroke={s.players[owner].color} strokeWidth={7} strokeLinecap="round" />
            </g>
          );
        }
        if (canPort) { // New World: drop the next port here
          const mx = px((A.x + B.x) / 2), my = px((A.y + B.y) / 2);
          return (
            <g key={e.id} data-testid={`edge-${e.id}`} data-kind="port" style={{ cursor: 'pointer' }}>
              <line {...l} stroke="#fff" strokeOpacity={0.18} strokeWidth={14} strokeLinecap="round" strokeDasharray="3 8" />
              <g filter="url(#drop)" className="pulse">
                <circle cx={mx} cy={my} r={19} fill="#fff" fillOpacity={0.3} stroke="#ffd75e" strokeWidth={3} />
                <text x={mx} y={my + 7} textAnchor="middle" fontSize={20}>⚓</text>
              </g>
              <circle cx={mx} cy={my} r={30} fill="transparent" />
            </g>
          );
        }
        if (canShip) {
          return (
            <g key={e.id} data-testid={`edge-${e.id}`} data-kind="ship" style={{ cursor: 'pointer' }}>
              <line {...l} stroke="#fff" strokeOpacity={0.2} strokeWidth={14} strokeLinecap="round" strokeDasharray="3 8" />
              <ShipPiece {...l} color={myColor} ghost />
            </g>
          );
        }
        return (
          <g key={e.id} data-testid={`edge-${e.id}`} data-kind="road" style={{ cursor: 'pointer' }}>
            <line {...l} stroke="#fff" strokeOpacity={0.22} strokeWidth={16} strokeLinecap="round" /><line {...l} stroke={myColor} strokeOpacity={0.75} strokeWidth={7} strokeLinecap="round" className="pulse" />
          </g>
        );
      })}
      {/* Forgotten Tribe tokens lying on sea edges */}
      {Object.entries(sf.tokens).map(([eid, t]) => {
        const e = b.edges[Number(eid)]; if (!e) return null; const A = b.vertices[e.a], B = b.vertices[e.b];
        const x = px((A.x + B.x) / 2), y = px((A.y + B.y) / 2);
        const fill = t.kind === 'vp' ? '#f3c53a' : t.kind === 'dev' ? '#7a4fc2' : '#f4ead0';
        return (
          <g key={'tk' + eid} pointerEvents="none" data-testid={`token-${eid}`} data-kind={t.kind} filter="url(#drop)">
            <circle cx={x} cy={y} r={14} fill={fill} stroke="#fff" strokeWidth={2} />
            {t.kind === 'vp' && <text x={x} y={y + 5} textAnchor="middle" fontSize={13} fontWeight={900} fill="#4a3500">★</text>}
            {t.kind === 'dev' && <text x={x} y={y + 5} textAnchor="middle" fontSize={13}>🃏</text>}
            {t.kind === 'port' && <><text x={x} y={y - 1} textAnchor="middle" fontSize={11}>⚓</text><text x={x} y={y + 10} textAnchor="middle" fontSize={8} fontWeight={800} fill="#222">{t.port === 'any' ? '3:1' : RES_ICON[t.port]}</text></>}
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
            {can && <circle cx={x} cy={y - 3} r={vHit} fill="transparent" />}
            {can && bd && <circle cx={x} cy={y - 3} r={20} fill="none" stroke="#fff" strokeWidth={3} strokeDasharray="4 4" className="pulse" />}
          </g>
        );
      })}
      {/* Pirate Islands: fortresses and beachheads */}
      {sf.pirates?.fortresses.map(f => {
        const v = b.vertices[f.vertex]; if (!v) return null; const x = px(v.x), y = px(v.y); const col = s.players[f.player]?.color ?? '#999';
        return (
          <g key={'fort' + f.vertex} pointerEvents="none" data-testid={`fortress-${f.player}`} filter="url(#drop)">
            <path d={`M${x - 15} ${y + 11} V${y - 8} h6 v5 h6 v-5 h6 v5 h6 v-5 h6 V${y + 11} Z`} fill={f.captured ? '#9aa' : '#3a3a3f'} stroke={col} strokeWidth={3} strokeLinejoin="round" />
            <text x={x} y={y + 5} textAnchor="middle" fontSize={10} fontWeight={900} fill="#fff">{f.captured ? '✓' : ''}</text>
            <text x={x} y={y - 14} textAnchor="middle" fontSize={11}>🏴‍☠️</text>
            {!f.captured && <g><circle cx={x + 17} cy={y - 12} r={10} fill="#b3261e" stroke="#fff" strokeWidth={1.8} /><text x={x + 17} y={y - 8} textAnchor="middle" fontSize={12} fontWeight={900} fill="#fff" data-testid={`lairs-${f.player}`}>{f.lairs}</text></g>}
          </g>
        );
      })}
      {sf.pirates?.beachheads.map(bh => {
        const v = b.vertices[bh.vertex]; if (!v) return null; const x = px(v.x), y = px(v.y);
        return <g key={'bh' + bh.vertex} pointerEvents="none" data-testid="beachhead" filter="url(#drop)"><polygon points={`${x - 11},${y + 8} ${x},${y - 12} ${x + 11},${y + 8}`} fill="#e9dba6" stroke={s.players[bh.player]?.color ?? '#000'} strokeWidth={3} strokeLinejoin="round" /></g>;
      })}
      {/* Wonders of Catan: bridge / wall / X markers on vertices */}
      {sf.wonders && ([['bridge', sf.wonders.bridgeMarkers, 'B'], ['wall', sf.wonders.wallMarkers, 'W'], ['x', sf.wonders.xMarkers, '✕']] as const).flatMap(([kind, list, glyph]) => list.map(vid => {
        const v = b.vertices[vid]; if (!v) return null; const x = px(v.x), y = px(v.y); const col = (kind === 'x' ? null : wonderOwner(kind)) ?? '#d8d8d8';
        return (
          <g key={kind + vid} pointerEvents="none" data-testid={`marker-${kind}-${vid}`} filter="url(#drop)">
            <polygon points={`${x},${y - 12} ${x + 12},${y} ${x},${y + 12} ${x - 12},${y}`} fill={kind === 'x' ? '#2b2b2b' : col} stroke="#000" strokeWidth={1.8} strokeLinejoin="round" />
            <text x={x} y={y + 4.5} textAnchor="middle" fontSize={12} fontWeight={900} fill={kind === 'x' ? '#ff6b61' : '#111'}>{glyph}</text>
          </g>
        );
      }))}
      {/* ambiguous tap: label the candidate edges A/B/C (the chooser buttons live in GameView) */}
      {choose?.map((id, i) => {
        const e = b.edges[id]; if (!e) return null; const A = b.vertices[e.a], B = b.vertices[e.b];
        const x = px((A.x + B.x) / 2), y = px((A.y + B.y) / 2); const r = clamp(13 / scale, 14, 40);
        return <g key={'ch' + id} pointerEvents="none" data-testid={`choice-${id}`}><circle cx={x} cy={y} r={r + 3} fill="none" stroke="#ffd75e" strokeWidth={3} /><circle cx={x} cy={y} r={r} fill="#f06a00" stroke="#fff" strokeWidth={2} /><text x={x} y={y + r * 0.36} textAnchor="middle" fontSize={r * 1.1} fontWeight={900} fill="#fff">{'ABC'[i]}</text></g>;
      })}
    </svg>
  );
}

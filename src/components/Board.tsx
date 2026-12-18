'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ClientState } from '@/engine';
import { pickTap } from '@/lib/sfui';

const S = 60;
export const TERRAIN_COLOR: Record<string, string> = {
  lumber: '#2b8a3e', wool: '#9ed34f', grain: '#f6c42c', brick: '#e2662c', ore: '#93a7ba', desert: '#eddba4',
  gold: '#f0b310', sea: '#1874c6', fog: '#aeb8c2', paper: '#d9c9a2', cloth: '#a56ccf', coin: '#e7b61c',
};
export const TERRAIN_DARK: Record<string, string> = {
  lumber: '#135c28', wool: '#5f9620', grain: '#a9790a', brick: '#9c3a10', ore: '#4f6377', desert: '#b9a066',
  gold: '#8a5a00', sea: '#4aa0e0', fog: '#7f8b97', paper: '#8d7a4a', cloth: '#5a2f80', coin: '#8d6a00',
};
export const RES_ICON: Record<string, string> = { lumber: '🌲', wool: '🐑', grain: '🌾', brick: '🧱', ore: '⛰️', desert: '🌵', gold: '🪙', paper: '📜', cloth: '🧵', coin: '🪙' };
export const RES_NAME: Record<string, string> = { lumber: 'Lumber', wool: 'Wool', grain: 'Grain', brick: 'Brick', ore: 'Ore', gold: 'Gold', paper: 'Paper', cloth: 'Cloth', coin: 'Coin' };
/** Bold flat illustrated terrain icons drawn as SVG (no emoji on hexes). Centred on 0,0; roughly ±24 x ±20. */
export function TerrainArt({ terrain, x, y, scale = 1 }: { terrain: string; x: number; y: number; scale?: number }) {
  let art: React.ReactNode = null;
  if (terrain === 'lumber') {
    const pine = (dx: number, sc: number, tone: string) => (
      <g transform={`translate(${dx},0) scale(${sc})`}>
        <rect x={-2.6} y={5} width={5.2} height={11} fill="#5b3a1a" />
        <path d="M0,-25 L13,-7 L6.5,-7 L16,7 L-16,7 L-6.5,-7 L-13,-7 Z" fill={tone} stroke="#0c3a1a" strokeWidth={1.7} strokeLinejoin="round" />
      </g>
    );
    art = <>{pine(-20, 0.7, '#1e7a37')}{pine(20, 0.7, '#1e7a37')}{pine(0, 0.98, '#145f2b')}</>;
  } else if (terrain === 'wool') {
    art = (
      <>
        <path d="M-13,8 v10 M-4,10 v9 M8,10 v9 M16,8 v10" stroke="#4a4030" strokeWidth={3} strokeLinecap="round" />
        <g fill="#fffdf6" stroke="#8a7640" strokeWidth={1.8} strokeLinejoin="round">
          <ellipse cx={2} cy={-2} rx={20} ry={12.5} />
          <circle cx={-12} cy={-9} r={7} /><circle cx={0} cy={-13} r={8} /><circle cx={12} cy={-9} r={7} /><circle cx={17} cy={1} r={6.5} /><circle cx={-16} cy={1} r={6} />
        </g>
        <ellipse cx={-21} cy={-4} rx={6.5} ry={5} fill="#3d3a35" stroke="#fffdf6" strokeWidth={1.4} />
        <circle cx={-23} cy={-5.5} r={1.4} fill="#fff" />
      </>
    );
  } else if (terrain === 'grain') {
    const stalk = (dx: number, rot: number) => (
      <g transform={`translate(${dx},0) rotate(${rot})`}>
        <path d="M0,19 Q-2,6 0,-13" stroke="#7a4a04" strokeWidth={2.6} fill="none" strokeLinecap="round" />
        {[-13, -6, 1, 8].map((gy, i) => (
          <g key={i}>
            <ellipse cx={-5} cy={gy} rx={4.4} ry={2.7} transform={`rotate(-32 ${-5} ${gy})`} fill="#ffe680" stroke="#7a4a04" strokeWidth={1.4} />
            <ellipse cx={5} cy={gy} rx={4.4} ry={2.7} transform={`rotate(32 ${5} ${gy})`} fill="#ffe680" stroke="#7a4a04" strokeWidth={1.4} />
          </g>
        ))}
        <ellipse cx={0} cy={-17} rx={3} ry={5} fill="#ffe680" stroke="#7a4a04" strokeWidth={1.4} />
      </g>
    );
    art = <>{stalk(-19, -22)}{stalk(19, 22)}{stalk(0, 0)}</>;
  } else if (terrain === 'brick') {
    art = (
      <g stroke="#74220a" strokeWidth={1.7} strokeLinejoin="round">
        <rect x={-23} y={6} width={22} height={11} rx={1.5} fill="#b23a12" />
        <rect x={1} y={6} width={22} height={11} rx={1.5} fill="#b23a12" />
        <rect x={-23} y={-6} width={22} height={11} rx={1.5} fill="#cf501c" />
        <rect x={1} y={-6} width={22} height={11} rx={1.5} fill="#cf501c" />
        <rect x={-11} y={-18} width={22} height={11} rx={1.5} fill="#e56b2e" />
      </g>
    );
  } else if (terrain === 'ore') {
    art = (
      <g strokeLinejoin="round" strokeWidth={1.7}>
        <path d="M-27,15 L-9,-15 L9,15 Z" fill="#63788d" stroke="#36485a" />
        <path d="M-9,-15 L-16.5,-4 L-12.5,-3 L-9,-7 L-5,-3 L-1.5,-4 Z" fill="#f1f6fa" stroke="#36485a" />
        <path d="M-2,15 L14,-20 L29,15 Z" fill="#9db0c1" stroke="#36485a" />
        <path d="M14,-20 L7.5,-8.5 L11.5,-7.5 L14,-11 L16.5,-7.5 L20.5,-8.5 Z" fill="#f7fafc" stroke="#36485a" />
      </g>
    );
  } else if (terrain === 'desert') {
    art = (
      <>
        <path d="M-24,15 Q-14,11 -2,14 T24,14" stroke="#c9ad6a" strokeWidth={2.4} fill="none" strokeLinecap="round" />
        <g stroke="#1f5a26" strokeWidth={2} fill="#3f9a48" strokeLinejoin="round">
          <rect x={-5} y={-18} width={10} height={30} rx={5} />
          <rect x={-16} y={-16} width={7} height={17} rx={3.5} />
          <rect x={-11} y={1} width={9} height={6} rx={2} />
          <rect x={9} y={-12} width={7} height={17} rx={3.5} />
          <rect x={2} y={2} width={10} height={6} rx={2} />
        </g>
      </>
    );
  } else if (terrain === 'gold') {
    art = (
      <g stroke="#7a4a00" strokeWidth={1.7} strokeLinejoin="round">
        <ellipse cx={-13} cy={6} rx={11} ry={7} fill="#ffe066" />
        <ellipse cx={11} cy={8} rx={12} ry={7.5} fill="#ffd23e" />
        <ellipse cx={-1} cy={-7} rx={12} ry={8} fill="#ffe98a" />
        <path d="M-6,-9 l4,-2 l1,4" stroke="#fff8c8" strokeWidth={2} fill="none" strokeLinecap="round" />
      </g>
    );
  } else if (terrain === 'paper') { // Cities & Knights commodities: scroll / bolt of cloth / coin stack
    art = (
      <g stroke="#5b4a1e" strokeWidth={1.7} strokeLinejoin="round">
        <rect x={-15} y={-15} width={30} height={30} rx={3} fill="#fff6dc" />
        <rect x={-19} y={-18} width={38} height={9} rx={4.5} fill="#e8d6a0" /><rect x={-19} y={9} width={38} height={9} rx={4.5} fill="#e8d6a0" />
        <path d="M-9,-3 H9 M-9,3 H9 M-9,-9 H3" stroke="#8a7440" fill="none" strokeLinecap="round" />
      </g>
    );
  } else if (terrain === 'cloth') {
    art = (
      <g stroke="#3a1c58" strokeWidth={1.7} strokeLinejoin="round">
        <rect x={-18} y={-12} width={36} height={24} rx={4} fill="#c18be6" />
        <ellipse cx={-18} cy={0} rx={5} ry={12} fill="#8c52bd" /><ellipse cx={-18} cy={0} rx={2} ry={5} fill="#e8d3f8" stroke="none" />
        <path d="M-10,-12 Q0,-5 10,-12 M-10,12 Q0,5 10,12 M-6,0 H14" stroke="#e8d3f8" fill="none" strokeLinecap="round" />
      </g>
    );
  } else if (terrain === 'coin') {
    art = (
      <g stroke="#6d4a00" strokeWidth={1.7} strokeLinejoin="round">
        <ellipse cx={0} cy={10} rx={16} ry={6} fill="#d79c0f" /><rect x={-16} y={2} width={32} height={8} fill="#e7b61c" stroke="none" /><ellipse cx={0} cy={2} rx={16} ry={6} fill="#f6d14a" />
        <ellipse cx={0} cy={-6} rx={16} ry={6} fill="#f6d14a" /><rect x={-16} y={-6} width={32} height={8} fill="#e7b61c" stroke="none" /><ellipse cx={0} cy={-6} rx={16} ry={6} fill="#ffe27a" />
        <text x={0} y={-3} textAnchor="middle" fontSize={9} fontWeight={900} fill="#8a5a00" stroke="none">$</text>
      </g>
    );
  }
  return <g transform={`translate(${x},${y}) scale(${scale})`} pointerEvents="none">{art}</g>;
}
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
  /** Cities & Knights: tap a knight (when it is not a highlighted target) and which own knight is currently selected */
  onKnight?: (v: number) => void; selKnight?: number | null;
  /** C&K: vertex targets are knight destinations (draw knight ghosts, not settlement ghosts) */
  ghostKnight?: boolean;
  /** C&K barbarian pillage: `pick` = own cities that may be chosen (red ring), `safe` = own metropolis cities that are protected */
  pillage?: { pick: Set<number>; safe: Set<number> };
}

export const TRACK_COLOR: Record<string, string> = { trade: '#e0a319', politics: '#2f72d0', science: '#2b9a58' };
export const TRACK_LETTER: Record<string, string> = { trade: 'T', politics: 'P', science: 'S' };

/** Knight piece: a shield in the owner's colour; 1-3 chevrons = basic / strong / mighty; active = bright and upright, inactive = faded and laid back. */
export function KnightPiece({ x, y, color, level, active, selected, ghost }: { x: number; y: number; color: string; level: number; active?: boolean; selected?: boolean; ghost?: boolean }) {
  const shield = 'M-10,-13 L10,-13 L10,1 Q10,10 0,15 Q-10,10 -10,1 Z';
  return (
    <g transform={`translate(${x},${y - 4}) scale(1.3)`} opacity={ghost ? 0.8 : 1} className={ghost ? 'pulse' : undefined}>
      <ellipse cx={0} cy={15} rx={11} ry={3.5} fill="#0004" />
      {selected && !ghost && <circle cx={0} cy={0} r={19} fill="none" stroke="#fff" strokeWidth={3.5} strokeDasharray="5 4" />}
      <g transform={active || ghost ? undefined : 'rotate(-24) scale(.92)'} opacity={active || ghost ? 1 : 0.62}>
        <path d={shield} fill={color} stroke="#fff" strokeWidth={2.6} strokeLinejoin="round" />
        <path d={shield} fill="none" stroke="#000" strokeOpacity={0.5} strokeWidth={1} strokeLinejoin="round" />
        {Array.from({ length: level }).map((_, i) => <path key={i} d={`M-6,${-7 + i * 5.2} L0,${-11 + i * 5.2} L6,${-7 + i * 5.2}`} fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />)}
      </g>
    </g>
  );
}

const HARBOR_DIST = 0.46, HARBOR_R = 15;
/** Harbour token anchor (board units): edge midpoint pushed outward, away from the board centre (base) or the land hex. */
function harborAnchor(b: ClientState['board'], i: number, base: boolean) {
  const h = b.harbors[i]; const e = b.edges[h.edge]; const A = b.vertices[e.a], B = b.vertices[e.b];
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
  let dx = mx, dy = my;
  if (!base) {
    const land = e.hexes.find(x => isLand(b.hexes[x].terrain)) ?? e.hexes[0];
    const lc = b.hexes[land]; const cxh = Math.sqrt(3) * (lc.q + lc.r / 2), cyh = 1.5 * lc.r;
    dx = mx - cxh; dy = my - cyh;
  }
  const len = Math.hypot(dx, dy) || 1;
  return { x: mx + (dx / len) * HARBOR_DIST, y: my + (dy / len) * HARBOR_DIST, mx, my };
}
/** SVG viewBox for a board: tight around vertices + harbour tokens (base) or vertex extents (scenario maps). */
export function boardViewBox(b: ClientState['board'], base: boolean) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const v of b.vertices) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
  if (base) {
    const r = (HARBOR_R + 1) / S;
    for (let i = 0; i < b.harbors.length; i++) {
      const a = harborAnchor(b, i, true);
      x0 = Math.min(x0, a.x - r); x1 = Math.max(x1, a.x + r); y0 = Math.min(y0, a.y - r); y1 = Math.max(y1, a.y + r);
    }
    const pad = 3;
    return { x: x0 * S - pad, y: y0 * S - pad, w: (x1 - x0) * S + 2 * pad, h: (y1 - y0) * S + 2 * pad };
  }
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

export default function Board({ s, myColor, vertexSpots, edgeSpots, hexSpots, onVertex, onEdge, onHex, shipSpots, onShipSpot, movableShips, selectedShip, onShipPick, choose, onAmbiguous, portSpots, onPortSpot, onKnight, selKnight, ghostKnight, pillage }: Props) {
  const b = s.board;
  const base = s.scenario === 'base';
  const hexPts = (h: typeof b.hexes[number]) => h.vertices.map(v => `${px(b.vertices[v].x)},${px(b.vertices[v].y)}`).join(' ');
  const sf = s.sf;
  const both = edgeSpots.size > 0 && !!shipSpots && shipSpots.size > 0; // free placing: road and ship edge sets shown together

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
  // phone portrait: pin compact boards to the TOP of their box (like colonist) so the spare ocean sits below, where the trade dock / dice overlay it
  const [top, setTop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 820px) and (min-height: 501px), (max-width: 599px)');
    const upd = () => setTop(mq.matches); upd(); mq.addEventListener('change', upd); return () => mq.removeEventListener('change', upd);
  }, []);
  const par = top && vb.w / vb.h <= 1.15 ? 'xMidYMin meet' : 'xMidYMid meet';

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
    // X-035: with road AND ship spots shown together the sea edge next to a settlement is only a few px from its two
    // coastal (road) edges — ask "which one?" only when the tap is really on top of two spots, so a direct tap places.
    const margin = both ? (coarse ? 9 : 6) : (coarse ? 16 : 10);
    const r = pickTap(ev.clientX, ev.clientY, cands, coarse ? 44 : 36, margin);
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
    <svg ref={ref} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} aria-label="board" className="board" preserveAspectRatio={par} data-scenario={s.scenario} onClick={onSvgClick}>
      <defs>
        <filter id="drop"><feDropShadow dx="0" dy="2" stdDeviation="1.5" floodOpacity=".45" /></filter>
        <filter id="landshadow" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="3" stdDeviation="2.5" floodOpacity=".35" /></filter>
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
      {/* land: thin sandy coastline + soft shadow (no glow) */}
      <g strokeLinejoin="round" filter="url(#landshadow)">
        {b.hexes.filter(h => h.terrain !== 'sea').map(h => <polygon key={'r' + h.id} points={hexPts(h)} fill={h.terrain === 'fog' ? '#c3ccd5' : '#ecdcae'} stroke={h.terrain === 'fog' ? '#c3ccd5' : '#ecdcae'} strokeWidth={12} />)}
      </g>
      {b.hexes.map(h => {
        const { x: cx, y: cy } = center(h.id);
        const hot = h.number === 6 || h.number === 8; const can = hexSpots.has(h.id);
        const sea = h.terrain === 'sea', fog = h.terrain === 'fog';
        const vil = h.village ? villageOf(h.id) : undefined;
        return (
          <g key={h.id} data-testid={`hex-${h.id}`} data-terrain={h.terrain} onClick={() => can && onHex(h.id)} style={{ cursor: can ? 'pointer' : 'default' }}>
            {!sea && <polygon points={hexPts(h)} fill={fog ? 'url(#mist)' : h.terrain === 'gold' ? 'url(#goldgrad)' : TERRAIN_COLOR[h.terrain]} stroke={fog ? '#8e9aa6' : TERRAIN_DARK[h.terrain]} strokeWidth={2.5} strokeLinejoin="round" />}
            {sea && <polygon points={hexPts(h)} fill="transparent" />}
            {fog && <g opacity={0.7} fill="#fff"><circle cx={cx - 22} cy={cy - 14} r={14} /><circle cx={cx + 20} cy={cy - 18} r={11} /><circle cx={cx - 8} cy={cy + 20} r={13} /><circle cx={cx + 26} cy={cy + 14} r={10} /></g>}
            {fog && <text x={cx} y={cy + 14} textAnchor="middle" fontSize={40} fontWeight={900} fill="#56626e" stroke="#fff" strokeWidth={1}>?</text>}
            {!sea && !fog && <TerrainArt terrain={h.terrain} x={cx} y={h.number ? cy - 22 : cy} scale={h.number ? 0.84 : 1.08} />}
            {h.number && (<g filter="url(#drop)" data-testid={`num-${h.id}`}>
              <circle cx={cx} cy={cy + 14} r={22} fill="#fff" stroke="#8d7a4c" strokeWidth={2} />
              <text x={cx} y={cy + 13} textAnchor="middle" fontSize={23} fontWeight={900} fill={hot ? '#d00000' : '#111'}>{h.number}</text>
              <g fill={hot ? '#d00000' : '#111'}>{Array.from({ length: PIPS[h.number!] }).map((_, i) => <circle key={i} cx={cx + (i - (PIPS[h.number!] - 1) / 2) * 5.4} cy={cy + 26.5} r={1.9} />)}</g>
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
            {s.ck?.merchant?.hex === h.id && <g data-testid="merchant-piece" filter="url(#drop)" transform={`translate(${cx - (h.number ? 25 : 0)},${cy + (h.number ? -4 : 4)}) scale(1.35)`}>
              <ellipse cx={0} cy={14} rx={10} ry={3.5} fill="#0004" />
              <path d="M-9,13 Q-12,0 -4,-3 L4,-3 Q12,0 9,13 Z" fill="#c9923a" stroke="#4a2f0a" strokeWidth={1.6} strokeLinejoin="round" />
              <path d="M-4,-3 Q0,-9 4,-3" fill="none" stroke="#4a2f0a" strokeWidth={1.8} /><circle cx={0} cy={-9} r={4.5} fill="#f6d9ae" stroke="#4a2f0a" strokeWidth={1.4} />
              <circle cx={0} cy={6} r={4.6} fill="#ffe27a" stroke="#6d4a00" strokeWidth={1.2} /><text x={0} y={8.5} textAnchor="middle" fontSize={7} fontWeight={900} fill="#6d4a00">$</text>
              <circle cx={10} cy={-6} r={4.2} fill={s.players[s.ck.merchant.owner].color} stroke="#fff" strokeWidth={1.4} />
            </g>}
            {sf.pirate === h.id && <PiratePiece x={cx} y={cy - 6} />}
            {fleetHex === h.id && <PiratePiece x={cx} y={cy - 6} fleet />}
            {can && <g className="hexhot" transform={`translate(${cx},${cy}) scale(0.88) translate(${-cx},${-cy})`}><polygon points={hexPts(h)} fill="#fff" fillOpacity={0.2} stroke="#ffd75e" strokeOpacity={0.7} strokeWidth={10} strokeLinejoin="round" vectorEffect="non-scaling-stroke" /><polygon points={hexPts(h)} fill="none" stroke="#fff" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></g>}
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
        const a = harborAnchor(b, i, base);
        const hx = px(a.x), hy = px(a.y);
        return (
          <g key={i} filter="url(#drop)" data-testid={`harbor-${i}`}>
            <line x1={px(b.vertices[b.edges[h.edge].a].x)} y1={px(b.vertices[b.edges[h.edge].a].y)} x2={hx} y2={hy} stroke="#8a5a2b" strokeWidth={4} strokeLinecap="round" />
            <line x1={px(b.vertices[b.edges[h.edge].b].x)} y1={px(b.vertices[b.edges[h.edge].b].y)} x2={hx} y2={hy} stroke="#8a5a2b" strokeWidth={4} strokeLinecap="round" />
            <circle cx={hx} cy={hy} r={HARBOR_R} fill={h.type === 'any' ? '#f6edd2' : TERRAIN_COLOR[h.type]} stroke="#fff" strokeWidth={2.5} />
            {h.type !== 'any' && <TerrainArt terrain={h.type} x={hx} y={hy - 4.5} scale={0.4} />}
            <text x={hx} y={hy + (h.type === 'any' ? 5 : 10.5)} textAnchor="middle" fontSize={h.type === 'any' ? 13.5 : 9.5} fontWeight={900} fill={h.type === 'any' ? '#3a2f18' : '#fff'} stroke={h.type === 'any' ? 'none' : '#000a'} strokeWidth={0.5}>{h.type === 'any' ? '3:1' : '2:1'}</text>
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
              {(pick || can) && !sel && <ellipse cx={(l.x1 + l.x2) / 2} cy={(l.y1 + l.y2) / 2} rx={28} ry={19} fill="#ffffff22" stroke="#ffd75e" strokeWidth={2.5} className="pulse" />}
              <g filter="url(#drop)"><ShipPiece {...l} color={s.players[ship].color} warship={warships.has(e.id)} selected={sel} /></g>
            </g>
          );
        }
        if (owner !== null) {
          // No SVG filter here: a filter on a <g> whose bbox is a straight vertical (or horizontal) line has a
          // zero-width (zero-height) filter region and vanishes in browsers. Draw the drop shadow as an offset line.
          return (
            <g key={e.id} data-testid={`edge-${e.id}`} style={{ cursor: can ? 'pointer' : undefined }}>
              {can && <ellipse cx={(l.x1 + l.x2) / 2} cy={(l.y1 + l.y2) / 2} rx={28} ry={19} fill="#ffd75e33" stroke="#ffd75e" strokeWidth={3} className="pulse" />}
              <line x1={l.x1} y1={l.y1 + 2.4} x2={l.x2} y2={l.y2 + 2.4} stroke="#0006" strokeWidth={12} strokeLinecap="round" />
              <line {...l} stroke="#fff" strokeWidth={12} strokeLinecap="round" /><line {...l} stroke={s.players[owner].color} strokeWidth={7.5} strokeLinecap="round" />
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
              {/* X-035: when road AND ship spots are shown together (free placing), ship edges get a cyan band so the two sets read apart */}
              {both && <line {...l} stroke="#35b7f3" strokeWidth={20} strokeLinecap="round" className="pulse" />}
              <line {...l} stroke="#fff" strokeOpacity={both ? 0.75 : 0.2} strokeWidth={both ? 10 : 14} strokeLinecap="round" strokeDasharray={both ? undefined : '3 8'} />
              <ShipPiece {...l} color={both ? '#e8f7ff' : myColor} ghost />
            </g>
          );
        }
        return (
          <g key={e.id} data-testid={`edge-${e.id}`} data-kind="road" style={{ cursor: 'pointer' }}>
            <line {...l} stroke="transparent" strokeWidth={24} strokeLinecap="round" /><line {...l} stroke="#fff" strokeWidth={12} strokeLinecap="round" className="pulse" /><line {...l} stroke={both ? '#f59a16' : myColor} strokeOpacity={both ? 0.95 : 0.55} strokeWidth={both ? 9 : 8} strokeLinecap="round" className="pulse" />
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
        const kn = s.ck?.knights.find(k => k.vertex === v.id);
        if (!bd && !can && !kn) return null;
        const x = px(v.x), y = px(v.y);
        const col = bd ? s.players[bd.owner].color : myColor;
        const settle = `${x - 12},${y + 10} ${x - 12},${y - 4} ${x},${y - 16} ${x + 12},${y - 4} ${x + 12},${y + 10}`;
        const city = `${x - 17},${y + 11} ${x - 17},${y - 7} ${x - 7},${y - 7} ${x - 7},${y - 18} ${x + 5},${y - 26} ${x + 16},${y - 18} ${x + 16},${y - 7} ${x + 17},${y - 7} ${x + 17},${y + 11}`;
        if (kn || (can && ghostKnight && !bd)) {
          // Cities & Knights: a knight stands here, or this is a destination for one
          const own = kn ? kn.owner : -1;
          return (
            <g key={v.id} data-testid={`vertex-${v.id}`} data-knight={kn ? `${kn.owner}:${kn.level}:${kn.active ? 'on' : 'off'}` : undefined}
              onClick={() => { if (can) onVertex(v.id); else if (kn) onKnight?.(v.id); }} style={{ cursor: can || kn ? 'pointer' : 'default' }} filter="url(#drop)">
              {kn ? <KnightPiece x={x} y={y} color={s.players[own].color} level={kn.level} active={kn.active} selected={selKnight === v.id} />
                : <><circle cx={x} cy={y} r={14} fill="#fff" fillOpacity={0.25} /><KnightPiece x={x} y={y} color={myColor} level={1} active ghost /></>}
              {can && kn && <circle cx={x} cy={y - 4} r={22} fill="none" stroke="#fff" strokeWidth={3} strokeDasharray="4 4" className="pulse" />}
              <circle cx={x} cy={y - 4} r={can ? vHit : 20} fill="transparent" />
            </g>
          );
        }
        return (
          <g key={v.id} data-testid={`vertex-${v.id}`} data-metropolis={bd?.metropolis} data-wall={bd?.wall ? '1' : undefined} onClick={() => can && onVertex(v.id)} style={{ cursor: can ? 'pointer' : 'default' }} filter={bd ? 'url(#drop)' : undefined}>
            {bd?.wall && <g data-testid={`wall-${v.id}`}>
              <rect x={x - 22} y={y + 9} width={44} height={9} rx={2.5} fill="#9a958b" stroke="#3f3b34" strokeWidth={2} />
              <path d={`M${x - 11},${y + 9} v9 M${x},${y + 9} v9 M${x + 11},${y + 9} v9 M${x - 22},${y + 13.5} h44`} stroke="#3f3b34" strokeWidth={1.1} fill="none" />
            </g>}
            {bd ? <><polygon points={bd.kind === 'settlement' ? settle : city} fill={col} stroke="#fff" strokeWidth={3} strokeLinejoin="round" />
              {bd.kind === 'settlement'
                ? <><polygon points={`${x - 12},${y - 4} ${x},${y - 16} ${x + 12},${y - 4}`} fill="#fff" fillOpacity={0.3} /><rect x={x - 3} y={y + 2} width={6} height={8} rx={1} fill="#000" fillOpacity={0.28} /></>
                : <><polygon points={`${x - 7},${y - 18} ${x + 5},${y - 26} ${x + 16},${y - 18}`} fill="#fff" fillOpacity={0.3} /><rect x={x - 12} y={y - 2} width={5} height={6} rx={1} fill="#000" fillOpacity={0.28} /><rect x={x + 2} y={y - 2} width={5} height={13} rx={1} fill="#000" fillOpacity={0.28} /></>}</>
              : <><circle cx={x} cy={y} r={22} fill="#fff" fillOpacity={0.01} /><circle cx={x} cy={y} r={15} fill="#fff" fillOpacity={0.4} className="pulse" /><polygon points={settle} fill={col} fillOpacity={0.9} stroke="#fff" strokeWidth={3} strokeLinejoin="round" className="pulse" /></>}
            {bd && sf.islandBonus > 0 && (sf.bonusVertices ?? []).includes(v.id) && <g data-testid={`island-bonus-${v.id}`}>
              <title>{`New island bonus (+${sf.islandBonus} VP)`}</title>
              <circle cx={x + 15} cy={y - 19} r={10.5} fill="#e0a319" stroke="#fff" strokeWidth={2.2} />
              <text x={x + 15} y={y - 15.4} textAnchor="middle" fontSize={10} fontWeight={900} fill="#2a2216">+{sf.islandBonus}</text>
            </g>}
            {bd?.metropolis && <g data-testid={`metropolis-${v.id}`} transform={`translate(${x + 5},${y - 34}) scale(0.58)`}>
              <title>{`Metropolis (${bd.metropolis})`}</title>
              {/* a small star crowning the roof peak: dark outline + white rim keep it readable on any player colour; track colour inside */}
              <path d="M0,-11 L3.2,-3.6 L11,-3.4 L4.9,1.5 L7,9 L0,4.7 L-7,9 L-4.9,1.5 L-11,-3.4 L-3.2,-3.6 Z" fill="none" stroke="#1d1a14" strokeWidth={3.6} strokeLinejoin="round" />
              <path d="M0,-11 L3.2,-3.6 L11,-3.4 L4.9,1.5 L7,9 L0,4.7 L-7,9 L-4.9,1.5 L-11,-3.4 L-3.2,-3.6 Z" fill={TRACK_COLOR[bd.metropolis]} stroke="#fff" strokeWidth={1.8} strokeLinejoin="round" />
            </g>}
            {can && <circle cx={x} cy={y - 3} r={vHit} fill="transparent" />}
            {can && bd && !pillage?.pick.has(v.id) && <circle cx={x} cy={y - 3} r={20} fill="none" stroke="#fff" strokeWidth={3} strokeDasharray="4 4" className="pulse" />}
            {pillage?.pick.has(v.id) && <g data-testid={`pillage-${v.id}`}>
              <circle cx={x} cy={y - 6} r={27} fill="#d32f2f" fillOpacity={0.32} stroke="#ff3b30" strokeWidth={4.5} strokeDasharray="5 4" className="pulse" />
              {bd?.wall && <g data-testid={`pillage-wall-${v.id}`}><title>Its wall is lost too</title>
                <path d={`M${x + 14},${y - 24} h14 v8 q0,8 -7,11 q-7,-3 -7,-11 Z`} fill="#fff" stroke="#d32f2f" strokeWidth={2} />
                <path d={`M${x + 17},${y - 17} l8,-0.1 M${x + 21},${y - 21} v10`} stroke="#d32f2f" strokeWidth={1.6} /></g>}
            </g>}
            {pillage?.safe.has(v.id) && <g data-testid={`pillage-safe-${v.id}`}><title>Metropolis — protected</title>
              <circle cx={x + 19} cy={y - 22} r={9} fill="#fffdf6" stroke="#2a2216" strokeWidth={1.8} />
              <text x={x + 19} y={y - 18} textAnchor="middle" fontSize={11}>🔒</text></g>}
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

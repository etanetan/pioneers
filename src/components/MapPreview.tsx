'use client';
import { useMemo } from 'react';
import { newGame } from '@/engine';
import type { ScenarioId } from '@/engine';
import { TERRAIN_COLOR } from './Board';

/** Mini map of a scenario's board (a sample layout from a fixed seed; random scenarios shuffle per game). */
export default function MapPreview({ scenario, players = 4, className }: { scenario: ScenarioId; players?: number; className?: string }) {
  const g = useMemo(() => {
    try {
      const n = Math.min(Math.max(players, 3), 6);
      const s = newGame(7, Array.from({ length: n }, (_, i) => 'P' + i), { scenario });
      const b = s.board;
      const land = new Set(b.hexes.filter(hx => hx.terrain !== 'sea').flatMap(hx => hx.vertices));
      const lv = b.vertices.filter(v => land.has(v.id));
      const xs = lv.map(v => v.x), ys = lv.map(v => v.y);
      const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
      return { b, x0, y0, w, h };
    } catch { return null; }
  }, [scenario, players]);
  if (!g) return null;
  const { b, x0, y0, w, h } = g, pad = Math.max(w, h) * 0.07;
  return (
    <svg className={'mappv ' + (className ?? '')} data-testid={`mappreview-${scenario}`} viewBox={`${x0 - pad} ${y0 - pad} ${w + pad * 2} ${h + pad * 2}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <rect x={x0 - pad} y={y0 - pad} width={w + pad * 2} height={h + pad * 2} rx={pad} fill="#1874c6" />
      {b.hexes.filter(hx => hx.terrain !== 'sea').map(hx => (
        <polygon key={hx.id} points={hx.vertices.map(v => `${b.vertices[v].x},${b.vertices[v].y}`).join(' ')} fill={TERRAIN_COLOR[hx.terrain] ?? '#888'} stroke="#f6edd0" strokeWidth={pad * 0.08} strokeLinejoin="round" />
      ))}
    </svg>
  );
}

'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface Row { rank: number; name: string; won: boolean; turns: number; vp: number; me: boolean }
interface Board { date: string; label: string; players: number; wins: number; top: Row[]; me: Row | null }

/** Today's daily mode + leaderboard (fewest turns wins). `refreshKey` re-fetches, e.g. right after finishing. */
export default function DailyBoard({ refreshKey = 0, showMode = true }: { refreshKey?: number; showMode?: boolean }) {
  const [b, setB] = useState<Board | null>(null);
  useEffect(() => { let on = true; api<Board>('/api/daily').then(r => { if (on && !r.error) setB(r); }); return () => { on = false; }; }, [refreshKey]);
  if (!b) return null;
  const meInTop = b.top.some(r => r.me);
  const line = (r: Row) => <div key={r.rank} className={`row-link${r.me ? ' me' : ''}`} style={{ display: 'flex', gap: 8, fontWeight: r.me ? 700 : 400 }}>
    <span style={{ width: 24 }}>{r.rank}.</span><span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</span>
    <span>{r.won ? `${r.turns} turns` : `lost · ${r.vp} VP`}</span></div>;
  return <div data-testid="daily-board">
    {showMode && <p className="hint"><b>Today: {b.label}</b> · {b.players} played, {b.wins} won</p>}
    {b.top.length === 0 ? <p className="hint">No scores yet. Be the first.</p> : b.top.map(line)}
    {b.me && !meInTop && <>{<div className="hint" style={{ textAlign: 'center' }}>…</div>}{line(b.me)}</>}
  </div>;
}

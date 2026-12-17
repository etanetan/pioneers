'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { COLORS, ReplayCursor, viewFor } from '@/engine';
import type { ReplayLog } from '@/engine';
import type { RoomView } from '@/lib/api';
import { api } from '@/lib/api';
import GameView from './GameView';

const SPEEDS = [1, 2, 4, 8];
const noop = () => {};

/** Post-game replay: re-runs the seeded action log on the client with the pure engine and renders the normal read-only spectator board. */
export default function ReplayViewer({ code }: { code: string }) {
  const [data, setData] = useState<{ replay: ReplayLog; seats: { name: string; bot?: string }[]; winner: number | null } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    api(`/api/room/${encodeURIComponent(code)}/replay`).then((j: any) => {
      if (!alive) return;
      if (j.error || !j.replay) setErr(j.error || 'No replay available'); else setData(j);
    });
    return () => { alive = false; };
  }, [code]);
  if (err) return <div className="home"><div className="panel"><h2>Replay unavailable</h2><p>{err}</p><a className="cta" href={`/room/${code}`}>Back to game</a></div></div>;
  if (!data) return <div className="home"><div className="panel">Loading replay…</div></div>;
  return <Player code={code} data={data} />;
}

function Player({ code, data }: { code: string; data: { replay: ReplayLog; seats: { name: string; bot?: string }[]; winner: number | null } }) {
  const cursor = useMemo(() => new ReplayCursor(data.replay), [data.replay]);
  const n = cursor.length;
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const iRef = useRef(0); iRef.current = i;

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      if (iRef.current >= n) { setPlaying(false); return; }
      setI(x => Math.min(n, x + 1));
    }, Math.max(60, 900 / speed));
    return () => clearInterval(t);
  }, [playing, speed, n]);
  useEffect(() => { if (i >= n) setPlaying(false); }, [i, n]);

  const state = useMemo(() => cursor.at(i), [cursor, i]);
  const room: RoomView = useMemo(() => ({
    code, settings: { ruleset: 'base', scenario: state.scenario, maxPlayers: Math.min(6, Math.max(2, data.seats.length)) as 2, vpTarget: state.vpTarget, bots: 0, botLevel: 'smart', isPublic: false, turnTimer: 0, ck: !!state.ck },
    status: 'playing', hostSeat: 0, mySeat: null,
    seats: data.seats.map((s, k) => ({ name: s.name, color: COLORS[k], online: true, isGuest: true, bot: s.bot as any })),
    canRejoin: false, game: viewFor(state, null), chat: [], deadline: null, now: 0, botDue: null, botSeat: null, stall: null,
  }), [code, state, data.seats]);

  const go = (k: number) => { setPlaying(false); setI(Math.max(0, Math.min(n, k))); };
  const winner = data.winner !== null ? data.seats[data.winner]?.name : null;
  return (
    <div className="replaywrap" data-testid="replay">
      <GameView room={room} send={noop} act={noop} error="" connected />
      <div className="rpbar" data-testid="replay-bar">
        <input type="range" className="rpscrub" aria-label="Replay position" min={0} max={n} value={i} data-testid="replay-scrub" onChange={e => go(Number(e.target.value))} />
        <div className="rpbtns">
          <button className="rpb" aria-label="Restart" onClick={() => go(0)}>⏮</button>
          <button className="rpb" aria-label="Step back" data-testid="replay-back" onClick={() => go(i - 1)}>◀</button>
          <button className="rpb rpplay" aria-label={playing ? 'Pause' : 'Play'} data-testid="replay-play" onClick={() => { if (i >= n) setI(0); setPlaying(p => !p); }}>{playing ? '⏸' : '▶'}</button>
          <button className="rpb" aria-label="Step forward" data-testid="replay-fwd" onClick={() => go(i + 1)}>▶|</button>
          <button className="rpb" aria-label="Jump to end" onClick={() => go(n)}>⏭</button>
          <button className="rpb rpspeed" data-testid="replay-speed" aria-label="Playback speed" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>{speed}×</button>
          <span className="rpcount" data-testid="replay-count">{i}/{n}</span>
          <a className="rpb rpexit" href={`/room/${code}`}>Exit</a>
        </div>
        {i >= n && winner && <div className="rpend" data-testid="replay-end">🏆 {winner} wins</div>}
      </div>
    </div>
  );
}

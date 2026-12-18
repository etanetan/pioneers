'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { COLORS, ReplayCursor, viewFor } from '@/engine';
import type { ReplayLog } from '@/engine';
import type { RoomView } from '@/lib/api';
import { api } from '@/lib/api';
import GameView from './GameView';

const SPEEDS = [1, 2, 4, 8];
const noop = () => {};

type BestStep = { turn: number; from: number; to: number; roll: number | null; lines: string[] };
type ReplayData = { replay: ReplayLog; seats: { name: string; bot?: string }[]; winner: number | null; steps?: BestStep[]; startAt?: number; myTurns?: number; won?: boolean; linesWon?: number; linesTried?: number };

/** Post-game replay: re-runs the seeded action log on the client with the pure engine and renders the normal read-only spectator board.
 *  With `src` set (Daily "best line") the log comes from there and comes with per-turn decisions to breeze through. */
export default function ReplayViewer({ code, src }: { code: string; src?: string }) {
  const [data, setData] = useState<ReplayData | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    api(src ?? `/api/room/${encodeURIComponent(code)}/replay`).then((j: any) => {
      if (!alive) return;
      if (j.error || !j.replay) setErr(j.error || 'No replay available'); else setData(j);
    });
    return () => { alive = false; };
  }, [code, src]);
  if (err) return <div className="home"><div className="panel"><h2>Replay unavailable</h2><p>{err}</p><a className="cta" href={`/room/${code}`}>Back to game</a></div></div>;
  if (!data) return <div className="home"><div className="panel">{src ? 'Working out a strong line… (a few seconds)' : 'Loading replay…'}</div></div>;
  return <Player code={code} data={data} />;
}

function Player({ code, data }: { code: string; data: ReplayData }) {
  const cursor = useMemo(() => new ReplayCursor(data.replay), [data.replay]);
  const n = cursor.length;
  const steps = data.steps ?? [];
  const [i, setI] = useState(data.startAt ?? 0);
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
  // Daily best line: jump turn by turn. A turn "ends" at step.to (after your last action); caption = the latest turn that has started.
  const nextTurn = steps.find(s => s.to > i), prevEnd = [...steps].reverse().find(s => s.to < i);
  const curStep = [...steps].reverse().find(s => s.from < i);
  const caption = steps.length === 0 ? null : curStep
    ? <><b>Turn {curStep.turn}</b>{curStep.roll !== null && <> · rolled {curStep.roll}</>}: {curStep.lines.length ? curStep.lines.join(' · ') : 'nothing to build, hold cards and wait'}</>
    : <>Your start. Step through to see what a strong player does on each turn, without knowing the next roll.</>;
  return (
    <div className="replaywrap" data-testid="replay">
      <GameView room={room} send={noop} act={noop} error="" connected />
      {steps.length > 0 && (
        <div className="rpbest" data-testid="best-caption" style={{ position: 'fixed', left: 8, right: 8, bottom: 126, zIndex: 40, background: '#2b2316f2', color: '#f6ecd2', border: '1.5px solid #4a3d28', borderRadius: 10, padding: '8px 10px', fontSize: 13, lineHeight: 1.35 }}>
          <div style={{ fontSize: 11, opacity: .75, marginBottom: 2 }}>💡 {data.won ? `A strong line wins in ${data.myTurns} turns` : 'Best line found (no win)'} · {data.linesWon}/{data.linesTried} lines won · picked in hindsight; the bot never sees upcoming rolls</div>
          <div>{caption}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <button className="rpb" data-testid="best-prev" disabled={!prevEnd && i <= (data.startAt ?? 0)} onClick={() => go(prevEnd ? prevEnd.to : data.startAt ?? 0)}>◀ Turn</button>
            <button className="rpb rpplay" data-testid="best-next" disabled={!nextTurn} onClick={() => nextTurn && go(nextTurn.to)}>Next turn ▶▶</button>
          </div>
        </div>
      )}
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
          <a className="rpb rpexit" href={code ? `/room/${code}` : '/'}>Exit</a>
        </div>
        {i >= n && winner && <div className="rpend" data-testid="replay-end">🏆 {winner} wins</div>}
      </div>
    </div>
  );
}

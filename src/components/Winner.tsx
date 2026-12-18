'use client';
import { ArmyIcon, CityIcon, DevIcon, HouseIcon, ProgressIcon, RoadIcon, ShieldIcon } from './Icons';
import { useState } from 'react';
import type { ClientState } from '@/engine';
import { CARD_KINDS, GAIN_SOURCES, LOSS_SOURCES, type CardKind, type GameStats, type VpParts } from '@/engine';
import type { RoomView } from '@/lib/api';
import DailyBoard from './DailyBoard';
import './winner.css';

/** Game-over screen: winner, standings with VP breakdown, and stats tabs (dice, resources, timeline). Seated humans can tap Rematch; spectators just see the result. */
type Tab = 'standings' | 'dice' | 'resources' | 'timeline';

const VP_ITEMS: { k: keyof VpParts; label: string; icon: React.ReactNode; color: string; always?: boolean }[] = [
  { k: 'settlements', label: 'Settlements', icon: <HouseIcon size={16} />, color: '#5aa0d6', always: true },
  { k: 'cities', label: 'Cities (2 VP each)', icon: <CityIcon size={16} />, color: '#2f6fb0', always: true },
  { k: 'longestRoad', label: 'Longest Road', icon: <RoadIcon size={16} />, color: '#c98a2b', always: true },
  { k: 'largestArmy', label: 'Largest Army', icon: <ArmyIcon size={16} />, color: '#b5473a', always: true },
  { k: 'vpCards', label: 'VP cards', icon: <DevIcon size={16} />, color: '#8a5cc2', always: true },
  { k: 'bonus', label: 'Island / bonus', icon: '🏝️', color: '#2aa198' },
  { k: 'cloth', label: 'Cloth', icon: '🧵', color: '#e68ab8' },
  { k: 'defenders', label: 'Defender tokens', icon: <ShieldIcon size={16} />, color: '#6b8e23' },
  { k: 'merchant', label: 'Merchant', icon: '⚖️', color: '#d4a017' },
  { k: 'metropolis', label: 'Metropolis', icon: '🏛️', color: '#7b3f98' },
  { k: 'progressVp', label: 'Progress VP', icon: <ProgressIcon size={16} />, color: '#a0522d' },
  { k: 'other', label: 'Other', icon: '✨', color: '#888' },
];
const KIND_COLOR: Record<CardKind, string> = { brick: '#c4552d', lumber: '#2f7a3a', wool: '#9bd45a', grain: '#e8c43a', ore: '#8a8f98', paper: '#b08ad8', cloth: '#e68ab8', coin: '#4aa3c9' };
const KIND_ICON: Record<CardKind, string> = { brick: '🧱', lumber: '🪵', wool: '🐑', grain: '🌾', ore: '⛏️', paper: '📄', cloth: '🧶', coin: '🪙' };
const SRC_LABEL: Record<string, string> = { production: 'Dice', trade: 'Player trades', bank: 'Bank / ports', steal: 'Stolen', dev: 'Dev / progress cards', gold: 'Gold', other: 'Other', robber: 'Stolen by robber', discard: 'Discarded on 7', monopoly: 'Monopoly' };
const SRC_COLOR: Record<string, string> = { production: '#4f9d4f', trade: '#3b82c4', bank: '#c98a2b', steal: '#b5473a', dev: '#8a5cc2', gold: '#d4a017', other: '#999', robber: '#b5473a', discard: '#e08a1e', monopoly: '#8a5cc2' };

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

function dailyShare(s: ClientState, room: RoomView): string {
  const d = room.daily!, won = s.winner === 0, me = s.players[0];
  const top = [...s.players].sort((a, b) => b.vp - a.vp)[0];
  return [`Pioneers Daily ${d.date} · ${d.label}`, won ? `🏆 Won in ${d.turns} turns` : `❌ ${s.players[s.winner!].name} won first (I had ${me.vp}/${top.vp} VP after ${d.turns} turns)`, `Final VP: ${s.players.map(p => `${p.id === 0 ? 'me' : p.name.replace(' (bot)', '')} ${p.vp}`).join(' · ')}`].join('\n');
}
function DailyResult({ s, room }: { s: ClientState; room: RoomView }) {
  const [copied, setCopied] = useState(false);
  const text = dailyShare(s, room);
  const share = async () => {
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch { /* cancelled: fall through to copy */ }
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  };
  return <div className="wn-daily" data-testid="daily-result">
    <pre style={{ whiteSpace: 'pre-wrap', margin: '0 0 8px', font: 'inherit' }}>{text}</pre>
    <button className="cta" data-testid="daily-share" onClick={share}>{copied ? 'Copied!' : 'Share result'}</button>
    <a className="link" data-testid="daily-best" href={`/daily/best/${room.code}`} style={{ display: 'inline-block', marginLeft: 10 }}>💡 See a strong line</a>
    <DailyBoard showMode={false} refreshKey={1} />
  </div>;
}

export default function Winner({ s, room, send }: { s: ClientState; room: RoomView; send: (m: object) => void }) {
  const [tab, setTab] = useState<Tab>('standings');
  const [peek, setPeek] = useState(false); // collapse the sheet to a pill so the final board is visible
  const ranked = [...s.players].sort((a, b) => b.vp - a.vp || a.id - b.id);
  const seated = room.mySeat !== null;
  const st = s.stats && s.stats.rolls > 0 ? s.stats : null;
  const winner = s.players[s.winner!];
  const tabs: [Tab, string][] = [['standings', 'Standings'], ...(st ? [['dice', 'Dice'], ['resources', 'Cards'], ['timeline', 'Timeline']] as [Tab, string][] : [])];
  if (peek) return (
    <div className="wn-pill" data-testid="winner-pill" role="status">
      <span className="wn-pill-t">🏆 {winner.name} wins · {winner.vp} VP</span>
      <a className="wn-pill-lobby" data-testid="pill-back-to-lobby" href="/">Lobby</a>
      <button className="cta" data-testid="show-results" onClick={() => setPeek(false)}>Results</button>
    </div>
  );
  return (
    <div className="modal win" data-testid="winner"><div className="panel wn">
      <div className="wn-head">
        <span className="wn-trophy">🏆</span>
        <div style={{ minWidth: 0 }}>
          <h2 data-testid="winner-name">{winner.name} wins!</h2>
          <div className="wn-sub">{winner.vp} VP · {s.turn} turns · game {room.code}</div>
        </div>
        <button className="wn-board" data-testid="view-board" onClick={() => setPeek(true)} aria-label="View the final board">🗺 Board</button>
      </div>
      {room.daily && <DailyResult s={s} room={room} />}
      <div className="wn-tabs" role="tablist">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab${tab === k ? ' on' : ''}`} data-testid={`stats-tab-${k}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div className="wn-body" data-testid={`stats-${tab}`}>
        {tab === 'standings' && <Standings s={s} ranked={ranked} st={st} />}
        {tab === 'dice' && st && <Dice st={st} />}
        {tab === 'resources' && st && <Cards s={s} st={st} />}
        {tab === 'timeline' && st && <Timeline s={s} st={st} />}
      </div>
      <div className="wn-actions">
        {seated && !room.daily && <button className="cta" data-testid="rematch-btn" onClick={() => send({ t: 'rematch' })}>Rematch</button>}
        {!room.daily && <a className="link" data-testid="watch-replay" href={`/replay/${room.code}`}>▶ Replay</a>}
        <a className={seated ? 'link' : 'cta'} data-testid="back-to-lobby" href="/">Back to lobby</a>
      </div>
    </div></div>
  );
}

function Standings({ s, ranked, st }: { s: ClientState; ranked: ClientState['players']; st: GameStats | null }) {
  const used = VP_ITEMS.filter(it => it.always || s.players.some(p => (p.vpParts?.[it.k] ?? 0) > 0));
  return <>
    {ranked.map((p, i) => {
      const parts = p.vpParts; const ps = st?.players[p.id];
      return (
        <div key={p.id} className={`wn-row${p.id === s.winner ? ' win1' : ''}`} data-testid={`standing-${p.id}`}>
          <div className="wn-top">
            <span className="wn-rank">{i + 1}</span><span className="wn-dot" style={{ background: p.color }} />
            <span className="wn-name">{p.name}{p.id === s.me ? ' (you)' : ''}</span>
            <span className="wn-total">{p.vp} <small>VP</small></span>
          </div>
          {parts && <>
            <div className="wn-bar" role="img" aria-label={`${p.name}: ${p.vp} victory points`}>
              {used.map(it => parts[it.k] > 0 && <i key={it.k} title={`${it.label}: ${parts[it.k]}`} style={{ flex: parts[it.k], background: it.color }} />)}
            </div>
            <div className="wn-chips">
              {used.map(it => <span key={it.k} className="wn-chip" style={parts[it.k] ? undefined : { opacity: 0.4 }}><i style={{ background: it.color }} />{it.icon} {it.label} <b>{parts[it.k]}</b></span>)}
            </div>
          </>}
          <div className="wn-chips">
            <span className="wn-chip"><ArmyIcon size={16} /> Knights <b>{p.knightsPlayed}</b></span>
            {ps && <>
              <span className="wn-chip"><RoadIcon size={16} /> Longest road reached <b>{ps.longestRoad}</b></span>
              <span className="wn-chip">🎲 Turns <b>{ps.turns}</b></span>
              <span className="wn-chip">🤝 Trades <b>{ps.trades}</b></span>
              <span className="wn-chip">🥷 Blocked by robber <b>{ps.blocked}</b></span>
            </>}
          </div>
        </div>
      );
    })}
  </>;
}

function Dice({ st }: { st: GameStats }) {
  const W = 360, H = 200, L = 28, B = 24, T = 14, R = 8; const cw = (W - L - R) / 11;
  const exp = (n: number) => (6 - Math.abs(n - 7)) / 36 * st.rolls;
  const counts = Array.from({ length: 11 }, (_, i) => st.dice[i + 2] ?? 0);
  const max = Math.max(1, ...counts, ...counts.map((_, i) => exp(i + 2)));
  const top = Math.ceil(max / 2) * 2 || 2;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const x = (i: number) => L + cw * i + cw / 2;
  const line = counts.map((_, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(exp(i + 2)).toFixed(1)}`).join(' ');
  const common = counts.indexOf(Math.max(...counts)) + 2;
  return <>
    <svg className="wn-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Dice roll histogram" data-testid="dice-chart">
      {[0, 0.5, 1].map(f => <g key={f}><line x1={L} x2={W - R} y1={y(top * f)} y2={y(top * f)} stroke="#e2d3ad" /><text x={L - 4} y={y(top * f) + 3} fontSize="9" textAnchor="end" fill="#8a7a55">{Math.round(top * f)}</text></g>)}
      {counts.map((c, i) => {
        const n = i + 2, h = (H - T - B) * (c / top);
        return <g key={n}>
          <rect x={x(i) - cw * 0.36} y={y(c)} width={cw * 0.72} height={Math.max(h, 0)} rx="3" fill={n === 7 ? '#b5473a' : n === 6 || n === 8 ? '#e8720c' : '#4f86c6'} />
          <text x={x(i)} y={y(c) - 3} fontSize="10" fontWeight="700" textAnchor="middle" fill="#2a2216">{c}</text>
          <text x={x(i)} y={H - 8} fontSize="11" fontWeight="700" textAnchor="middle" fill="#4a3c26">{n}</text>
        </g>;
      })}
      <path d={line} fill="none" stroke="#2a2216" strokeWidth="2" strokeDasharray="4 3" />
      {counts.map((_, i) => <circle key={i} cx={x(i)} cy={y(exp(i + 2))} r="2.5" fill="#2a2216" />)}
    </svg>
    <p className="wn-note">Bars: rolls of each number ({st.rolls} total). Dashed line: what the dice should give on average. Most common roll: <b>{common}</b> ({st.dice[common]}×). Sevens: <b>{st.dice[7]}</b> (expected {exp(7).toFixed(1)}).</p>
  </>;
}

function Cards({ s, st }: { s: ClientState; st: GameStats }) {
  const maxGain = Math.max(1, ...st.players.map(p => sum(p.gained)));
  return <>
    {s.players.map(pl => {
      const p = st.players[pl.id]; const total = sum(p.gained);
      return (
        <div key={pl.id} className="wn-row" data-testid={`cards-${pl.id}`}>
          <div className="wn-top"><span className="wn-dot" style={{ background: pl.color }} /><span className="wn-name">{pl.name}</span><span className="wn-total">{total} <small>cards gained</small></span></div>
          <div className="wn-bar" style={{ width: `${Math.max(8, (total / maxGain) * 100)}%` }}>
            {CARD_KINDS.map(k => p.gained[k] > 0 && <i key={k} title={`${k}: ${p.gained[k]}`} style={{ flex: p.gained[k], background: KIND_COLOR[k] }} />)}
          </div>
          <div className="wn-chips">{CARD_KINDS.filter(k => p.gained[k] > 0).map(k => <span key={k} className="wn-chip"><i style={{ background: KIND_COLOR[k] }} />{KIND_ICON[k]} <b>{p.gained[k]}</b></span>)}</div>
          <div className="wn-chips">{GAIN_SOURCES.filter(k => p.gainedBy[k] > 0).map(k => <span key={k} className="wn-chip"><i style={{ background: SRC_COLOR[k] }} />{SRC_LABEL[k]} <b>{p.gainedBy[k]}</b></span>)}</div>
          <div className="wn-chips" style={{ color: '#8a2f24' }}>
            {LOSS_SOURCES.filter(k => p.lostBy[k] > 0).map(k => <span key={k} className="wn-chip">− {SRC_LABEL[k]} <b>{p.lostBy[k]}</b></span>)}
            <span className="wn-chip">🥷 Production blocked <b>{p.blocked}</b></span>
            {p.lostBy.robber === 0 && p.lostBy.discard === 0 && p.lostBy.monopoly === 0 && <span className="wn-chip">Nothing lost</span>}
          </div>
        </div>
      );
    })}
  </>;
}

function Timeline({ s, st }: { s: ClientState; st: GameStats }) {
  const n = s.players.length;
  const pts: [number, number[]][] = [...st.history, [s.turn, s.players.map(p => p.vp)]];
  const W = 360, H = 210, L = 26, B = 24, T = 12, R = 10;
  const maxT = Math.max(2, pts[pts.length - 1][0]), maxV = Math.max(s.vpTarget, ...pts.flatMap(p => p[1])) + 1;
  const X = (t: number) => L + (W - L - R) * ((t - 1) / (maxT - 1 || 1)), Y = (v: number) => T + (H - T - B) * (1 - v / maxV);
  const rounds = Math.max(1, Math.floor((s.turn - 1) / n));
  return <>
    <svg className="wn-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Victory points over time" data-testid="timeline-chart">
      {Array.from({ length: maxV + 1 }, (_, v) => v).filter(v => v % 2 === 0).map(v => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="#eadfc2" /><text x={L - 4} y={Y(v) + 3} fontSize="9" textAnchor="end" fill="#8a7a55">{v}</text></g>)}
      <line x1={L} x2={W - R} y1={Y(s.vpTarget)} y2={Y(s.vpTarget)} stroke="#b5473a" strokeDasharray="3 3" />
      <text x={W - R} y={Y(s.vpTarget) - 3} fontSize="9" textAnchor="end" fill="#b5473a">{s.vpTarget} VP to win</text>
      {s.players.map(p => <g key={p.id}>
        <path d={pts.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v[p.id]).toFixed(1)}`).join(' ')} fill="none" stroke={p.color} strokeWidth={p.id === s.winner ? 3.5 : 2.2} strokeLinejoin="round" />
        <circle cx={X(pts[pts.length - 1][0])} cy={Y(pts[pts.length - 1][1][p.id])} r="3.5" fill={p.color} stroke="#fff" />
      </g>)}
      <text x={L} y={H - 7} fontSize="10" fill="#4a3c26">turn 1</text>
      <text x={W - R} y={H - 7} fontSize="10" textAnchor="end" fill="#4a3c26">turn {s.turn} · ~{rounds} rounds</text>
    </svg>
    <p className="wn-note">Victory points each round (hidden VP cards count only in the final point).</p>
    <div className="wn-scroll"><table className="wn-table"><thead><tr><th>Player</th><th>Knights</th><th>Dev bought</th><th>Trades</th><th>Robbed</th><th>Blocked</th></tr></thead>
      <tbody>{s.players.map(p => { const x = st.players[p.id]; return <tr key={p.id}><td><span className="wn-dot" style={{ background: p.color, display: 'inline-block', marginRight: 6 }} />{p.name}</td><td>{p.knightsPlayed}</td><td>{x.devBought}</td><td>{x.trades}</td><td>{x.robbed}</td><td>{x.blocked}</td></tr>; })}</tbody></table></div>
  </>;
}

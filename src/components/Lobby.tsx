'use client';
import { useState } from 'react';
import { roomBotNames } from '@/lib/botnames';
import type { RoomView } from '@/lib/api';
import ScenarioPicker, { CkOption, ModePicker, scenarioVp, ckAllowed } from './ScenarioPicker';
import { ckVpTarget, hasScenario56 } from '@/engine';

export default function Lobby({ room, send, error }: { room: RoomView; send: (m: object) => void; error: string }) {
  const host = room.mySeat === room.hostSeat;
  const [copied, setCopied] = useState(false);
  const link = typeof location !== 'undefined' ? `${location.origin}/join/${room.code}` : '';
  const set = (p: object) => send({ t: 'settings', settings: { ...room.settings, ...p } });
  const vpOpts = room.settings.maxPlayers === 2 ? [10, 12, 15] : [8, 10, 12];
  const choosePlayers = (n: number) => {
    const patch: Record<string, unknown> = { maxPlayers: n, bots: Math.min(room.settings.bots, n - 1) };
    if (n >= 5 && !hasScenario56(room.settings.scenario ?? 'base')) patch.scenario = 'base';
    if (n === 2) {
      if (![10, 12, 15].includes(room.settings.vpTarget)) patch.vpTarget = 15;
      else if (room.settings.maxPlayers !== 2 && room.settings.vpTarget === 10) patch.vpTarget = 15;
    } else if (room.settings.vpTarget === 15) patch.vpTarget = 10;
    set(patch);
  };
  const minNeeded = room.settings.maxPlayers === 2 ? 2 : room.settings.maxPlayers >= 5 ? 5 : 3;
  const totalSeats = room.seats.length + room.settings.bots;
  return (
    <div className="home">
      <div className="hero"><div className="logo">PIONEERS</div></div>
      <div className="homegrid">
        <div className="panel">
          <h2>Game {room.code}</h2>
          <p className="hint">Share this link — friends can join as guests:</p>
          <div className="invite"><input readOnly data-testid="invite-link" value={link} onFocus={e => e.target.select()} />
            <button onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied!' : 'Copy'}</button></div>
          <h3>Players ({room.seats.length + room.settings.bots}/{room.settings.maxPlayers})</h3>
          {room.seats.map((s, i) => (
            <div key={i} className="seat"><span className="dot" style={{ background: s.color }} /> <b>{s.name}</b>
              {i === room.hostSeat && <span className="badge">host</span>}{s.isGuest && <span className="badge">guest</span>}
              <span className={s.online ? 'on-dot' : 'off-dot'} /></div>
          ))}
          {Array.from({ length: room.settings.bots }).map((_, i) => <div key={'b' + i} className="seat" data-testid="bot-seat"><span className="dot" style={{ background: '#888' }} /> <b>{roomBotNames(room.code, room.settings.bots, room.settings.botNames)[i]} (bot)</b><span className="badge">{room.settings.botLevel}</span><span className="on-dot" /></div>)}
          {Array.from({ length: Math.max(0, room.settings.maxPlayers - room.settings.bots - room.seats.length) }).map((_, i) => <div key={i} className="seat empty">Waiting for player…</div>)}
        </div>
        <div className="panel">
          <h2>Settings</h2>
          <div className="sl">Game</div>
          <ModePicker scenario={room.settings.scenario ?? 'base'} ck={!!room.settings.ck} players={room.settings.maxPlayers} disabled={!host} onChange={m => set(m)} />
          <ScenarioPicker ck={!!room.settings.ck} value={room.settings.scenario ?? 'base'} disabled={!host} players={room.settings.maxPlayers} onChange={s => set(ckAllowed(s, room.settings.maxPlayers) ? { scenario: s } : { scenario: s, ck: false })} />
          <CkOption host={host} scenario={room.settings.scenario ?? 'base'} value={!!room.settings.ck} onChange={v => set({ ck: v })} disabled={!ckAllowed(room.settings.scenario ?? 'base', room.settings.maxPlayers)}
            why={'Cities & Knights works with the base game, Heading for New Shores and Through the Desert (the scenarios the rulebook recommends).'} />
          <label>Players <span className="seg">{[2, 3, 4, 5, 6].map(n => <button key={n} data-testid={`lobby-players-${n}`} disabled={!host} className={room.settings.maxPlayers === n ? 'tab on' : 'tab'} onClick={() => choosePlayers(n)}>{n}</button>)}</span></label>
          {room.settings.maxPlayers >= 5 && <>
            <p className="hint" data-testid="lobby-p56-note">5-6 player extension: {(room.settings.scenario ?? 'base') === 'base' ? '30-hex board' : 'official Seafarers 5-6 map (15 ships per player)'}, 5+ players needed to start. {room.settings.classicSbp && (room.settings.scenario ?? 'base') === 'base' ? 'Classic Special Building Phase: after each turn every other player may build once (no trading).' : 'Paired Players (official): player 1 rolls and plays a full turn, then player 2 (3rd seat to the left) may build and trade with the bank only.'}</p>
            {(room.settings.scenario ?? 'base') === 'base' && <label>5-6 turn rule <span className="seg"><button data-testid="lobby-paired" disabled={!host} className={!room.settings.classicSbp ? 'tab on' : 'tab'} onClick={() => set({ classicSbp: false })}>Paired players</button><button data-testid="lobby-sbp" disabled={!host} className={room.settings.classicSbp ? 'tab on' : 'tab'} onClick={() => set({ classicSbp: true })}>Classic special building</button></span></label>}
            {(room.settings.scenario ?? 'base') === 'base' && <label>5-6 board <span className="seg"><button data-testid="lobby-board-variable" disabled={!host} className={!room.settings.beginnerBoard ? 'tab on' : 'tab'} onClick={() => set({ beginnerBoard: false })}>Variable (shuffled)</button><button data-testid="lobby-board-beginner" disabled={!host} className={room.settings.beginnerBoard ? 'tab on' : 'tab'} onClick={() => set({ beginnerBoard: true })}>Beginner layout</button></span></label>}
            {(room.settings.scenario ?? 'base') === 'base' && <label>Harbors <span className="seg"><button data-testid="lobby-harbors-fixed" disabled={!host} className={!room.settings.randomHarbors ? 'tab on' : 'tab'} onClick={() => set({ randomHarbors: false })}>Official</button><button data-testid="lobby-harbors-random" disabled={!host} className={room.settings.randomHarbors ? 'tab on' : 'tab'} onClick={() => set({ randomHarbors: true })}>Random</button></span></label>}
          </>}
          {room.settings.maxPlayers === 2 && !room.settings.ck && (room.settings.scenario ?? 'base') !== 'base' && <p className="hint" data-testid="lobby-two-player-sf-note">2-player Seafarers (house rule): the rulebook has no 2-player rules, so the scenario is played as printed for 3 players — same map and scenario VP target, 7-card limit — with no Friendly Robber and no 9-card limit.</p>}
          {room.settings.maxPlayers === 2 && room.settings.ck && (room.settings.scenario ?? 'base') !== 'base' && <p className="hint" data-testid="lobby-two-player-sfck-note">2-player Seafarers + Cities &amp; Knights (house rule): the scenario map as for 3 players, scenario VP + 2, 7-card limit (+2 per city wall), barbarians strength = all cities — no Friendly Robber, no 9-card limit.</p>}
          {room.settings.maxPlayers === 2 && !room.settings.ck && (room.settings.scenario ?? 'base') === 'base' && <p className="hint" data-testid="lobby-two-player-note">2-player variant: base board, Friendly Robber, 9-card hand limit, 15 VP to win by default.</p>}
          {room.settings.maxPlayers === 2 && room.settings.ck && (room.settings.scenario ?? 'base') === 'base' && <p className="hint" data-testid="lobby-two-player-ck-note">2-player Cities &amp; Knights (house rule): the rulebook is written for 3–4 players, so we play it as printed — 13 VP, 7-card limit (+2 per city wall), barbarians strength = all cities — with no Friendly Robber and no 9-card limit.</p>}
          {room.settings.ck
            ? <label>Victory points <b data-testid="lobby-ck-vp">{ckVpTarget(room.settings.scenario ?? 'base')} (Cities &amp; Knights{(room.settings.scenario ?? 'base') === 'base' ? '' : ', scenario +2'})</b></label>
            : (room.settings.scenario ?? 'base') === 'base'
            ? <label>Victory points <span className="seg">{vpOpts.map(n => <button key={n} disabled={!host} className={room.settings.vpTarget === n ? 'tab on' : 'tab'} onClick={() => set({ vpTarget: n })}>{n}</button>)}</span></label>
            : <label>Victory points <b>{scenarioVp(room.settings.scenario)} (set by scenario)</b></label>}
          <label>Turn timer <span className="seg">{[[0, 'Off'], [60, '60s'], [120, '2m']].map(([n, l]) => <button key={n} disabled={!host} className={room.settings.turnTimer === n ? 'tab on' : 'tab'} onClick={() => set({ turnTimer: n })}>{l}</button>)}</span></label>
          <label>Bots <span className="seg">{[0, 1, 2, 3, 4, 5].map(n => <button key={n} data-testid={`lobby-bots-${n}`} disabled={!host || n > room.settings.maxPlayers - room.seats.length} className={room.settings.bots === n ? 'tab on' : 'tab'} onClick={() => set({ bots: n })}>{n}</button>)}</span></label>
          {room.settings.bots > 0 && <label>Bot level <span className="seg">{['random', 'greedy', 'smart'].map(l => <button key={l} disabled={!host} className={room.settings.botLevel === l ? 'tab on' : 'tab'} onClick={() => set({ botLevel: l })}>{l}</button>)}</span></label>}
          <label className="chk"><input type="checkbox" disabled={!host} checked={room.settings.isPublic} onChange={e => set({ isPublic: e.target.checked })} /> Public</label>
          {host
            ? <button className="cta" data-testid="start-game" disabled={totalSeats < minNeeded} onClick={() => send({ t: 'start' })}>{totalSeats < minNeeded ? (room.settings.maxPlayers === 2 ? 'Need 2 players (add a bot)' : `Need ${minNeeded}+ players (add bots)`) : 'Start game'}</button>
            : <p className="hint">Waiting for the host to start…</p>}
          <button className="link" onClick={() => { send({ t: 'leave' }); location.href = '/'; }}>Leave</button>
          {error && <div className="err">{error}</div>}
        </div>
      </div>
    </div>
  );
}

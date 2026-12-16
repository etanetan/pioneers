'use client';
import { SCENARIOS } from '@/engine';
import type { Action, ClientState } from '@/engine';

export const SC_ICON: Record<string, string> = { base: '🏝️', newShores: '⛵', fourIslands: '🗺️', fogIslands: '🌫️', desert: '🏜️', tribe: '🗿', cloth: '🧵', pirates: '🏴‍☠️', wonders: '🏛️' };
const WONDER_NAME: Record<string, string> = { bridge: 'Great Bridge', wall: 'Great Wall', theater: 'Grand Theater', castle: 'Castle', monument: 'Monument' };

/** Collapsible rules sheet + live scenario state (cloth supply, pirate fleet, wonders race). */
export function RulesSheet({ s, me, act, onClose }: { s: ClientState; me: number | null; act: (a: Action) => void; onClose: () => void }) {
  if (s.scenario === 'base') return null;
  const def = SCENARIOS[s.scenario];
  const myTurn = me !== null && s.current === me && s.phase === 'main';
  const sf = s.sf;
  return (
    <div className="modal" data-testid="rules-sheet" onClick={onClose}><div className="panel wide" onClick={e => e.stopPropagation()}>
      <div className="mh"><h3>{SC_ICON[s.scenario]} {def.name}</h3><button className="link" data-testid="rules-close" onClick={onClose}>✕</button></div>
      <p className="hint">{def.blurb} <b>{s.vpTarget} VP to win.</b></p>
      <ul className="sr big">{def.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
      {s.fogLeft > 0 && <p className="hint">🌫️ {s.fogLeft} undiscovered fog hexes left.</p>}
      {sf.cloth && (
        <div className="info" data-testid="cloth-info">
          <b>🧵 Cloth</b> — supply {sf.cloth.supply} · {sf.cloth.villages.filter(v => v.cloth === 0).length}/{sf.cloth.villages.length} villages empty
          <div className="row">{s.players.map(p => <span key={p.id} className="badge" style={{ borderLeft: `4px solid ${p.color}` }}>{p.name}: {sf.cloth!.held[p.id] ?? 0} 🧵</span>)}</div>
          <div className="row">{sf.cloth.villages.map(v => <span key={v.hex} className="badge">🏘️ #{v.hex}: {v.cloth} left · {v.traders.length} traders</span>)}</div>
        </div>
      )}
      {sf.pirates && (
        <div className="info" data-testid="pirates-info">
          <b>🏴‍☠️ Pirate fleet</b> — space {sf.pirates.pos + 1}/{sf.pirates.track.length}{sf.pirates.lastDice ? ` · last dice ${sf.pirates.lastDice[0]}+${sf.pirates.lastDice[1]}` : ''} · warships: {sf.pirates.warships.length}
          <div className="row">{sf.pirates.fortresses.map(f => <span key={f.vertex} className="badge" style={{ borderLeft: `4px solid ${s.players[f.player]?.color}` }}>{s.players[f.player]?.name}: {f.captured ? 'fortress captured ✓' : `${f.lairs} lairs`}</span>)}</div>
        </div>
      )}
      {sf.wonders && (
        <div className="info" data-testid="wonders-panel">
          <b>🏛️ Wonders</b>
          {sf.wonders.tiles.map(t => (
            <div key={t.id} className="seat" data-testid={`wonder-${t.id}`}>
              <b>{WONDER_NAME[t.id] ?? t.id}</b>
              {t.owner === null ? <span className="hint">unclaimed</span> : <span className="badge" style={{ background: s.players[t.owner].color }}>{s.players[t.owner].name} · level {t.level}</span>}
              <span style={{ marginLeft: 'auto' }} className="row">
                {t.owner === null && <button className="sm" disabled={!myTurn} data-testid={`claim-${t.id}`} onClick={() => act({ type: 'claimWonder', wonder: t.id })}>Claim</button>}
                {t.owner !== null && t.owner === me && <button className="sm cta" disabled={!myTurn} data-testid="build-wonder-level" onClick={() => act({ type: 'buildWonderLevel' })}>Build level</button>}
              </span>
            </div>
          ))}
          <p className="hint">Each level costs 5 resources (the server checks the exact cost).</p>
        </div>
      )}
      {sf.bonus.some(b => b > 0) && <p className="hint">🎖️ Bonus VP: {s.players.map(p => `${p.name} +${sf.bonus[p.id] ?? 0}`).join(' · ')}</p>}
    </div></div>
  );
}

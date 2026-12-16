'use client';
import { SCENARIOS } from '@/engine';
import type { Action, ClientState, Hand } from '@/engine';
import { RES_ICON } from './Board';
import { WONDER_ICON, WONDER_NAME, attackText, clothStatus, lineStatus, tokenCounts, wonderRows } from '@/lib/sfui';

export const SC_ICON: Record<string, string> = { base: '🏝️', newShores: '⛵', fourIslands: '🗺️', fogIslands: '🌫️', desert: '🏜️', tribe: '🗿', cloth: '🧵', pirates: '🏴‍☠️', wonders: '🏛️', newWorld: '🌍' };

const Cost = ({ c }: { c: Partial<Hand> }) => <span className="costrow" data-testid="wonder-cost">{(Object.keys(c) as (keyof Hand)[]).filter(r => c[r]).map(r => <span key={r} className="costi">{c[r]}{RES_ICON[r]}</span>)}</span>;
const Pips = ({ n, total }: { n: number; total: number }) => <span className="pips" data-testid="wonder-pips" aria-label={`level ${n} of ${total}`}>{Array.from({ length: total }).map((_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span>;

/** The Wonders race: per tile requirement, cost, level pips, owner and Claim / Build-level buttons that are only enabled when legal. */
export function WondersPanel({ s, me, act }: { s: ClientState; me: number | null; act: (a: Action) => void }) {
  const rows = wonderRows(s, me);
  if (!rows.length) return null;
  return (
    <div className="info wonders" data-testid="wonders-panel">
      <b>🏛️ Wonders of Catan</b>
      <p className="hint">Claim one wonder you qualify for (free), then pay its cost once per level. Level 4 wins at once; or reach {s.vpTarget} VP with the highest level.</p>
      {rows.map(r => (
        <div key={r.id} className={'wrow' + (r.mine ? ' mine' : '')} data-testid={`wonder-${r.id}`} style={r.owner !== null ? { borderLeft: `5px solid ${s.players[r.owner].color}` } : undefined}>
          <div className="wtop">
            <span className="wname">{WONDER_ICON[r.id]} {WONDER_NAME[r.id]}</span>
            <Pips n={r.level} total={r.levels} />
            {r.owner === null ? <span className="hint">unclaimed</span> : <span className="badge" style={{ background: s.players[r.owner].color }}>{s.players[r.owner].name} · L{r.level}</span>}
          </div>
          <div className="wreq" data-testid={`wonder-req-${r.id}`}>Needs: {r.req} {me !== null && r.owner === null && <b className={r.reqMet ? 'ok' : 'no'}>{r.reqMet ? '✓ met' : '✗ not yet'}</b>}</div>
          <div className="wcost">Each level: <Cost c={r.cost} /></div>
          {r.owner === null && <button className="sm cta" disabled={!r.canClaim} title={r.why ?? 'Claim this wonder'} data-testid={`claim-${r.id}`} onClick={() => act({ type: 'claimWonder', wonder: r.id })}>Claim</button>}
          {r.mine && <button className="sm cta" disabled={!r.canBuild} title={r.why ?? 'Pay for the next level'} data-testid="build-wonder-level" onClick={() => act({ type: 'buildWonderLevel' })}>{r.level >= r.levels ? 'Complete ✓' : `Build level ${r.level + 1}`}</button>}
          {r.why && (r.owner === null || r.mine) && <div className="hint wwhy">{r.why}</div>}
        </div>
      ))}
    </div>
  );
}

/** Collapsible rules sheet + live scenario state (cloth supply, pirate fleet, wonders race). */
export function RulesSheet({ s, me, act, onClose }: { s: ClientState; me: number | null; act: (a: Action) => void; onClose: () => void }) {
  if (s.scenario === 'base') return null;
  const def = SCENARIOS[s.scenario];
  const sf = s.sf; const tk = tokenCounts(s); const cl = clothStatus(s);
  return (
    <div className="modal" data-testid="rules-sheet" onClick={onClose}><div className="panel wide" onClick={e => e.stopPropagation()}>
      <div className="mh"><h3>{SC_ICON[s.scenario]} {def.name}</h3><button className="link" data-testid="rules-close" onClick={onClose}>✕</button></div>
      <p className="hint">{def.blurb} <b>{s.vpTarget} VP to win.</b></p>
      <ul className="sr big">{def.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
      {s.scenario === 'fogIslands' && <p className="hint" data-testid="fog-left">🌫️ {s.fogLeft} undiscovered fog hex{s.fogLeft === 1 ? '' : 'es'} left in the stack.</p>}
      {tk && <TribeLegend s={s} />}
      {sf.cloth && cl && (
        <div className="info" data-testid="cloth-info">
          <b>🧵 Cloth</b> — supply {cl.supply} · <span data-testid="villages-empty">villages empty: {cl.empty}/5</span> <span className="hint">(game ends when 5 of {cl.total} are empty)</span>
          <div className="row">{s.players.map(p => <span key={p.id} className="badge" style={{ borderLeft: `4px solid ${p.color}` }}>{p.name}: {sf.cloth!.held[p.id] ?? 0} 🧵</span>)}</div>
          <div className="row">{sf.cloth.villages.map(v => <span key={v.hex} className="badge">🏘️ #{v.hex}: {v.cloth} left · {v.traders.length} trader{v.traders.length === 1 ? '' : 's'}</span>)}</div>
        </div>
      )}
      {sf.pirates && <PiratesInfo s={s} me={me} />}
      {sf.wonders && <WondersPanel s={s} me={me} act={act} />}
      {sf.bonus.some(b => b > 0) && <p className="hint">🎖️ Bonus VP: {s.players.map(p => `${p.name} +${sf.bonus[p.id] ?? 0}`).join(' · ')}</p>}
    </div></div>
  );
}

export function TribeLegend({ s }: { s: ClientState }) {
  const tk = tokenCounts(s); if (!tk) return null;
  return (
    <div className="info" data-testid="tribe-legend">
      <b>🗿 Tokens on the water</b> — {tk.total} left. Sail a ship onto one to take it:
      <div className="row">
        <span className="badge"><i className="tkdot vp">★</i> Victory point ×{tk.vp}</span>
        <span className="badge"><i className="tkdot dev">🃏</i> Development card ×{tk.dev}</span>
        <span className="badge"><i className="tkdot port">⚓</i> Harbour (2:1 / 3:1) ×{tk.port}</span>
      </div>
    </div>
  );
}

export function PiratesInfo({ s, me }: { s: ClientState; me: number | null }) {
  const P = s.sf.pirates; if (!P) return null;
  const atk = attackText(s);
  return (
    <div className="info" data-testid="pirates-info">
      <b>🏴‍☠️ Pirate fleet</b> — {P.track.length ? <>space {P.pos + 1}/{P.track.length}{P.lastDice ? ` · last roll ${P.lastDice[0]}+${P.lastDice[1]} (moves ${Math.min(...P.lastDice)})` : ''}</> : 'all fortresses recaptured: the fleet is gone'} · warships on board: {P.warships.length}
      {atk && <div className="hint" data-testid="last-attack">Last fortress battle: {atk}</div>}
      {P.fortresses.map(f => {
        const st = lineStatus(s, f.player);
        return <div key={f.vertex} className="badge line" data-testid={`line-${f.player}`} style={{ borderLeft: `4px solid ${s.players[f.player]?.color}` }}>
          {s.players[f.player]?.name}{f.player === me ? ' (you)' : ''}: {f.captured ? 'fortress captured ✓' : `${f.lairs} lair${f.lairs === 1 ? '' : 's'}`} · {st?.text}</div>;
      })}
    </div>
  );
}

/** Compact always-visible state chips for the scenario (fog stack, villages empty, pirate fleet, token legend ...). */
export function ScenarioHud({ s, me, onOpen }: { s: ClientState; me: number | null; onOpen: () => void }) {
  const cl = clothStatus(s); const tk = tokenCounts(s); const P = s.sf.pirates;
  const chips: React.ReactNode[] = [];
  if (s.scenario === 'fogIslands' || s.fogLeft > 0) chips.push(<span key="fog" className="chip sm2" data-testid="hud-fog" title="Undiscovered fog hexes left">🌫️ fog stack {s.fogLeft}</span>);
  if (cl) chips.push(<span key="cl" className={'chip sm2' + (cl.empty >= 4 ? ' warn' : '')} data-testid="hud-villages" title="The game ends when 5 villages are empty">🏘️ villages empty: {cl.empty}/5</span>);
  if (P) {
    chips.push(<span key="fl" className="chip sm2" data-testid="hud-fleet" title="Pirate fleet position on its track">🏴‍☠️ fleet {P.track.length ? `${P.pos + 1}/${P.track.length}` : 'gone'}{P.lastDice ? ` · rolled ${Math.min(...P.lastDice)}` : ''}</span>);
    if (me !== null) { const st = lineStatus(s, me); if (st?.hasFort) chips.push(<span key="ln" className={'chip sm2' + (st.reached ? ' warn' : '')} data-testid="hud-line" title="Your ship line to your fortress">⛵ {st.captured ? 'fortress ✓' : st.reached ? `at fortress · ⚔${st.warships}` : `line ${st.ships} · ⚔${st.warships}`}</span>); }
    const atk = attackText(s); if (atk) chips.push(<span key="at" className="chip sm2" data-testid="hud-attack">{atk}</span>);
  }
  if (tk) chips.push(<span key="tk" className="chip sm2" data-testid="hud-tokens" title="Tokens still on the water: ★ VP, 🃏 development card, ⚓ harbour">★{tk.vp} 🃏{tk.dev} ⚓{tk.port}</span>);
  if (s.scenario === 'wonders' && s.sf.wonders) chips.push(<span key="wd" className="chip sm2" data-testid="hud-wonders">🏛️ {s.sf.wonders.tiles.filter(t => t.owner !== null).length}/{s.sf.wonders.tiles.length} claimed</span>);
  if (s.scenario === 'newWorld' && s.sf.portPool.length) chips.push(<span key="pp" className="chip sm2" data-testid="hud-ports" title="Port tiles left to place">⚓ {s.sf.portPool.length} port{s.sf.portPool.length === 1 ? '' : 's'} to place</span>);
  if (!chips.length) return null;
  return <div className="schud" data-testid="scenario-hud" onClick={onOpen}>{chips}</div>;
}

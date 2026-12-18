'use client';
import { useEffect, useState } from 'react';
import { COSTS, RESOURCES } from '@/engine';
import type { Hand } from '@/engine';
import type { ClientState } from '@/engine/view';
import { SoundToggle } from './Fx';

const RES_ICON: Record<string, string> = { brick: '🧱', lumber: '🪵', wool: '🐑', grain: '🌾', ore: '⛰️' };
const RES_NAME: Record<string, string> = { brick: 'Brick', lumber: 'Lumber', wool: 'Wool', grain: 'Grain', ore: 'Ore' };
const DEV_LABEL: Record<string, string> = { knight: 'Knight', victoryPoint: 'Victory Point', roadBuilding: 'Road Building', yearOfPlenty: 'Year of Plenty', monopoly: 'Monopoly' };
const DEV_ICON: Record<string, string> = { knight: '⚔️', victoryPoint: '🏆', roadBuilding: '🛤️', yearOfPlenty: '🎁', monopoly: '💰' };
const costText = (c: Partial<Hand>) => RESOURCES.filter(r => c[r]).map(r => `${RES_ICON[r]}${c[r]! > 1 ? c[r] : ''}`).join(' ');

type Sheet = null | 'settings' | 'info' | 'build' | 'dev';

/** One compact top row: gear + info (left), bank counts + dev deck (centre), build-cost / dev-card dropdowns (right).
 *  Sheets are absolutely positioned over the board (never push layout) and close on outside tap. */
export default function Hud({ s, code, mine, onRules, scenarioName, dismissKey, desktop, children }: {
  children?: React.ReactNode;
  dismissKey?: string; s: ClientState; code: string; mine: ClientState['players'][number] | null; onRules?: () => void; scenarioName?: string; desktop?: boolean;
}) {
  const [open, setOpen] = useState<Sheet>(null);
  // close popovers whenever any other sheet/modal/panel opens or the phase changes
  useEffect(() => { setOpen(null); }, [dismissKey]);
  // close on any pointerdown outside the HUD buttons/popover (other layers sit above the scrim), and on Escape
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { const el = e.target as Element | null; if (!el?.closest('.hud-sheet, .hbtn')) setOpen(null); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key); };
  }, [open]);
  const tog = (k: Exclude<Sheet, null>) => setOpen(open === k ? null : k);
  const ck = !!s.ck;
  const showShip = s.scenario !== 'base';
  const dev = mine?.dev, nd = mine?.newDev;
  const ownDev = dev && nd ? Object.keys(dev).filter(k => dev[k as keyof typeof dev] + nd[k as keyof typeof nd] > 0) : [];
  const lowBank = (n: number) => (n === 0 ? ' out' : n <= 3 ? ' low' : '');
  const [fs, setFs] = useState(false);
  useEffect(() => {
    const on = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on); return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFs = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const COMM = s.ck ? (['paper', 'cloth', 'coin'] as const) : [];
  const COMM_ICON: Record<string, string> = { paper: '📜', cloth: '🧵', coin: '🪙' };
  const COMM_NAME: Record<string, string> = { paper: 'Paper', cloth: 'Cloth', coin: 'Coin' };
  const costs = [['🛤️', 'Road', COSTS.road], ...(showShip ? [['⛵', 'Ship', COSTS.ship]] : []), ['🏠', 'Settlement', COSTS.settlement], ['🏰', 'City', COSTS.city], ...(ck ? [] : [['📜', 'Dev card', COSTS.dev]])] as [string, string, Partial<Hand>][];
  // X-031 A: desktop shell — a left icon rail and a bank strip that lives in the right column (positioned by CSS).
  if (desktop) {
    const railBtn = (k: Exclude<Sheet, null>, icon: string, label: string, _id: string, tid: string) => (
      <button className={'hbtn railb' + (open === k ? ' on' : '')} data-testid={tid} aria-label={label} title={label} aria-expanded={open === k} onClick={() => tog(k)}>{icon}</button>
    );
    return (
      <div className="hud hud-d" data-testid="hud">
        <div className="rail" role="toolbar" aria-label="Game controls">
          {railBtn('settings', '⚙', 'Settings', 'hud-settings', 'hud-settings')}
          {railBtn('info', 'ℹ', 'Game info', 'hud-info', 'hud-info')}
          {railBtn('build', '🔨', 'Build costs', 'hud-build', 'hud-build')}
          {railBtn('dev', '📜', ck ? 'Progress cards' : 'Development cards', 'hud-dev', 'hud-dev')}
          {onRules && <button className="hbtn railb" data-testid="hud-rules" aria-label="Rulebook" title="Rulebook" onClick={() => onRules()}>📖</button>}
          <button className={'hbtn railb' + (fs ? ' on' : '')} data-testid="hud-fullscreen" aria-label={fs ? 'Exit fullscreen' : 'Fullscreen'} title={fs ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleFs}>{fs ? '🗗' : '⛶'}</button>
        </div>
        <div className="rbank" data-testid="bank-strip" aria-label="Bank">
          {RESOURCES.map(r => (
            <div key={r} className={'bk' + lowBank(s.bank[r])} data-testid={`bank-${r}`} title={`${RES_NAME[r]}: ${s.bank[r]} left in the bank`}>
              <span className="bki">{RES_ICON[r]}</span><b>{s.bank[r]}</b>
            </div>
          ))}
          {COMM.map(c => (
            <div key={c} className={'bk comm' + lowBank(s.ck!.supply[c])} data-testid={`bank-${c}`} title={`${COMM_NAME[c]}: ${s.ck!.supply[c]} left in the bank`}>
              <span className="bki">{COMM_ICON[c]}</span><b>{s.ck!.supply[c]}</b>
            </div>
          ))}
          {!ck
            ? <div className={'bk dv' + (s.devDeckCount === 0 ? ' out' : '')} data-testid="bank-dev" title={`${s.devDeckCount} development cards left`}><span className="bki">📜</span><b>{s.devDeckCount}</b></div>
            : (['trade', 'politics', 'science'] as const).map(d => (
              <div key={d} className="bk dv" data-testid={`bank-${d}`} title={`${d[0].toUpperCase() + d.slice(1)} progress deck: ${s.ck!.decks[d].length} left`}><span className="bki">{d === 'trade' ? '⚖' : d === 'politics' ? '🏛' : '🔬'}</span><b>{s.ck!.decks[d].length}</b></div>
            ))}
        </div>
        {open && <div className="hud-scrim" data-testid="hud-scrim" onClick={() => setOpen(null)} />}
        {open === 'settings' && (
          <div className="hud-sheet left" data-testid="sheet-settings" role="dialog" aria-label="Settings">
            <div className="hs-row"><span>Sound</span><SoundToggle /></div>
            {onRules && <div className="hs-row"><span>{scenarioName ?? 'Scenario'} rules</span><button className="chip" onClick={() => { setOpen(null); onRules(); }}>Open</button></div>}
            {children}
          </div>
        )}
        {open === 'info' && (
          <div className="hud-sheet left" data-testid="sheet-info" role="dialog" aria-label="Game info">
            <div className="hs-row"><span>Game code</span><b data-testid="code-chip">{code}</b></div>
            <div className="hs-row"><span>Victory points to win</span><b data-testid="vp-target">🏆 {s.vpTarget}</b></div>
            <div className="hs-row"><span>Players</span><b>{s.players.length}</b></div>
            {scenarioName && <div className="hs-row"><span>Scenario</span><b>{scenarioName}</b></div>}
          </div>
        )}
        {open === 'build' && (
          <div className="hud-sheet right" data-testid="sheet-build" role="dialog" aria-label="Build costs">
            <div className="hs-title">Build costs</div>
            {costs.map(([i, n, c]) => (
              <div key={n} className="hs-row" data-testid={`cost-${n.toLowerCase().replace(' ', '')}`}><span>{i} {n}</span><b>{costText(c)}</b></div>
            ))}
          </div>
        )}
        {open === 'dev' && (
          <div className="hud-sheet right" data-testid="sheet-dev" role="dialog" aria-label="Development cards">
            <div className="hs-title">Development cards</div>
            <div className="hs-row"><span>Left in deck</span><b data-testid="dev-left">{s.devDeckCount}</b></div>
            {mine && (ownDev.length === 0
              ? <div className="hs-row dim"><span>You hold none</span></div>
              : ownDev.map(k => {
                const n = dev![k as keyof typeof dev], f = nd![k as keyof typeof nd];
                return <div key={k} className="hs-row" data-testid={`devlist-${k}`}><span>{DEV_ICON[k]} {DEV_LABEL[k]}</span><b>×{n + f}{f ? ` (${f} new)` : ''}</b></div>;
              }))}
            <div className="hs-note">Play cards from your hand strip. A card bought this turn can be played next turn.</div>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="hud" data-testid="hud">
      <div className="hud-row">
        <div className="hud-side">
          <button className={'hbtn' + (open === 'settings' ? ' on' : '')} data-testid="hud-settings" aria-label="Settings" aria-expanded={open === 'settings'} onClick={() => tog('settings')}>⚙️</button>
          <button className={'hbtn' + (open === 'info' ? ' on' : '')} data-testid="hud-info" aria-label="Game info" aria-expanded={open === 'info'} onClick={() => tog('info')}>ℹ️</button>
        </div>
        <div className="bank" data-testid="bank-strip" aria-label="Bank">
          {RESOURCES.map(r => (
            <div key={r} className={'bk' + lowBank(s.bank[r])} data-testid={`bank-${r}`} title={`${RES_NAME[r]}: ${s.bank[r]} left in the bank`}>
              <span className="bki">{RES_ICON[r]}</span><b>{s.bank[r]}</b>
            </div>
          ))}
          {!ck && <div className={'bk dv' + (s.devDeckCount === 0 ? ' out' : '')} data-testid="bank-dev" title={`${s.devDeckCount} development cards left`}><span className="bki">📜</span><b>{s.devDeckCount}</b></div>}
        </div>
        <div className="hud-side">
          <button className={'hbtn chev' + (open === 'build' ? ' on' : '')} data-testid="hud-build" aria-label="Build costs" aria-expanded={open === 'build'} onClick={() => tog('build')}>🔨<span>▾</span></button>
          {!ck && <button className={'hbtn chev' + (open === 'dev' ? ' on' : '')} data-testid="hud-dev" aria-label="Development cards" aria-expanded={open === 'dev'} onClick={() => tog('dev')}>📜<span>▾</span></button>}
        </div>
      </div>
      {open && <div className="hud-scrim" data-testid="hud-scrim" onClick={() => setOpen(null)} />}
      {open === 'settings' && (
        <div className="hud-sheet left" data-testid="sheet-settings" role="dialog" aria-label="Settings">
          <div className="hs-row"><span>Sound</span><SoundToggle /></div>
          {onRules && <div className="hs-row"><span>{scenarioName ?? 'Scenario'} rules</span><button className="chip" onClick={() => { setOpen(null); onRules(); }}>Open</button></div>}
          {children}
        </div>
      )}
      {open === 'info' && (
        <div className="hud-sheet left" data-testid="sheet-info" role="dialog" aria-label="Game info">
          <div className="hs-row"><span>Game code</span><b data-testid="code-chip">{code}</b></div>
          <div className="hs-row"><span>Victory points to win</span><b data-testid="vp-target">🏆 {s.vpTarget}</b></div>
          <div className="hs-row"><span>Players</span><b>{s.players.length}</b></div>
          {scenarioName && <div className="hs-row"><span>Scenario</span><b>{scenarioName}</b></div>}
        </div>
      )}
      {open === 'build' && (
        <div className="hud-sheet right" data-testid="sheet-build" role="dialog" aria-label="Build costs">
          <div className="hs-title">Build costs</div>
          {costs.map(([i, n, c]) => (
            <div key={n} className="hs-row" data-testid={`cost-${n.toLowerCase().replace(' ', '')}`}><span>{i} {n}</span><b>{costText(c)}</b></div>
          ))}
        </div>
      )}
      {open === 'dev' && (
        <div className="hud-sheet right" data-testid="sheet-dev" role="dialog" aria-label="Development cards">
          <div className="hs-title">Development cards</div>
          <div className="hs-row"><span>Left in deck</span><b data-testid="dev-left">{s.devDeckCount}</b></div>
          {mine && (ownDev.length === 0
            ? <div className="hs-row dim"><span>You hold none</span></div>
            : ownDev.map(k => {
              const n = dev![k as keyof typeof dev], f = nd![k as keyof typeof nd];
              return <div key={k} className="hs-row" data-testid={`devlist-${k}`}><span>{DEV_ICON[k]} {DEV_LABEL[k]}</span><b>×{n + f}{f ? ` (${f} new)` : ''}</b></div>;
            }))}
          <div className="hs-note">Play cards from your hand strip. A card bought this turn can be played next turn.</div>
        </div>
      )}
    </div>
  );
}

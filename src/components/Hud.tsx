'use client';
import { useState } from 'react';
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
export default function Hud({ s, code, mine, unread, onChat, onRules, scenarioName }: {
  s: ClientState; code: string; mine: ClientState['players'][number] | null; unread: number; onChat: () => void; onRules?: () => void; scenarioName?: string;
}) {
  const [open, setOpen] = useState<Sheet>(null);
  const tog = (k: Exclude<Sheet, null>) => setOpen(open === k ? null : k);
  const ck = !!s.ck;
  const showShip = s.scenario !== 'base';
  const dev = mine?.dev, nd = mine?.newDev;
  const ownDev = dev && nd ? Object.keys(dev).filter(k => dev[k as keyof typeof dev] + nd[k as keyof typeof nd] > 0) : [];
  const lowBank = (n: number) => (n === 0 ? ' out' : n <= 3 ? ' low' : '');
  const costs = [['🛤️', 'Road', COSTS.road], ...(showShip ? [['⛵', 'Ship', COSTS.ship]] : []), ['🏠', 'Settlement', COSTS.settlement], ['🏰', 'City', COSTS.city], ...(ck ? [] : [['📜', 'Dev card', COSTS.dev]])] as [string, string, Partial<Hand>][];
  return (
    <div className="hud" data-testid="hud">
      <div className="hud-row">
        <div className="hud-side">
          <button className={'hbtn' + (open === 'settings' ? ' on' : '')} data-testid="hud-settings" aria-label="Settings" aria-expanded={open === 'settings'} onClick={() => tog('settings')}>⚙️</button>
          <button className={'hbtn' + (open === 'info' ? ' on' : '')} data-testid="hud-info" aria-label="Game info" aria-expanded={open === 'info'} onClick={() => tog('info')}>ℹ️{unread > 0 && <i className="unread" data-testid="unread">{unread}</i>}</button>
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
        </div>
      )}
      {open === 'info' && (
        <div className="hud-sheet left" data-testid="sheet-info" role="dialog" aria-label="Game info">
          <div className="hs-row"><span>Game code</span><b data-testid="code-chip">{code}</b></div>
          <div className="hs-row"><span>Victory points to win</span><b data-testid="vp-target">🏆 {s.vpTarget}</b></div>
          <div className="hs-row"><span>Players</span><b>{s.players.length}</b></div>
          {scenarioName && <div className="hs-row"><span>Scenario</span><b>{scenarioName}</b></div>}
          <div className="hs-row"><span>Chat &amp; log</span><button className="chip" data-testid="feed-toggle" onClick={() => { setOpen(null); onChat(); }}>💬 Open{unread > 0 ? ` (${unread})` : ''}</button></div>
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

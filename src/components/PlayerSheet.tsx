'use client';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { ClientState, Improvement } from '@/engine';
import { publicStats } from '@/lib/pstats';
import type { PStats } from '@/lib/pstats';
import { ArmyIcon, CardsIcon, CityIcon, DevIcon, HouseIcon, ProgressIcon, RoadIcon, ShieldIcon } from './Icons';
import { RES_ICON, RES_NAME } from './Board';
import './playersheet.css';

const DEV_LABEL: Record<string, string> = { knight: 'Knight', victoryPoint: 'Victory Point', roadBuilding: 'Road Building', yearOfPlenty: 'Year of Plenty', monopoly: 'Monopoly' };
const DEV_ICON: Record<string, string> = { knight: '⚔️', victoryPoint: '🏆', roadBuilding: '🛤️', yearOfPlenty: '🎁', monopoly: '💰' };
const TRACK_ICON: Record<Improvement, string> = { trade: '🪙', politics: '🏛️', science: '📖' };
const PIECE: Record<string, { name: string; icon: React.ReactNode }> = {
  settlement: { name: 'Settlements', icon: <HouseIcon size={15} /> }, city: { name: 'Cities', icon: <CityIcon size={15} /> },
  road: { name: 'Roads', icon: <RoadIcon size={15} /> }, ship: { name: 'Ships', icon: <span>⛵</span> },
};

function Cell({ icon, label, value, sub, hold, testid }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: React.ReactNode; hold?: boolean; testid?: string }) {
  return (
    <div className={'psc' + (hold ? ' hold' : '')} data-testid={testid}>
      <span className="psi">{icon}</span>
      <span className="pst"><span className="psl">{label}</span><b>{value}</b>{sub && <small>{sub}</small>}</span>
    </div>
  );
}

export default function PlayerSheet({ s, id, online, isCurrent, onClose }: { s: ClientState; id: number; online: boolean; isCurrent: boolean; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const p: PStats = publicStats(s, id);
  const el = (
    <div className="topsheet psheet-bd" data-testid="player-sheet-backdrop" onClick={onClose}>
      <div className="psheet" role="dialog" aria-label={`${p.name} stats`} data-testid="player-sheet" data-player={id} style={{ ['--pc' as string]: p.color }} onClick={e => e.stopPropagation()}>
        <div className="psh-h" style={{ background: p.color }}>
          <span className="psh-vp" title="Victory points" data-testid="player-sheet-vp">{p.vp}</span>
          <span className="psh-n">{p.name}{p.bot && <span aria-label="bot"> 🤖</span>}{p.me && <span className="psh-you"> (you)</span>}</span>
          <span className={'psh-st' + (online ? '' : ' off')}>{s.phase === 'over' ? 'Game over' : isCurrent ? 'Playing' : online ? 'Online' : 'Offline'}</span>
          <button className="psh-x" type="button" aria-label="Close" data-testid="player-sheet-close" onClick={onClose}>✕</button>
        </div>
        <div className="psh-b">
          {p.totalVp !== null && p.hiddenVp > 0 && <div className="psh-note" data-testid="player-sheet-total">Total {p.totalVp} VP incl. {p.hiddenVp} hidden VP card{p.hiddenVp > 1 ? 's' : ''} (only you see this)</div>}
          <div className="psh-g">
            <Cell icon={<CardsIcon size={20} />} label="Cards in hand" value={p.cards} testid="ps-cards" />
            <Cell icon={p.ck ? <ProgressIcon size={20} /> : <DevIcon size={20} />} label={p.ck ? 'Progress cards' : 'Dev cards'} value={p.ck ? p.ck.progress : p.devCount} testid="ps-dev" sub={p.ck && p.devCount ? `+${p.devCount} dev cards` : undefined} />
            {p.ck
              ? <Cell icon={<ShieldIcon size={20} />} label="Knights (active / all)" value={`${p.ck.active}/${p.ck.total}`} sub={`L1 ${p.ck.knights[0]} · L2 ${p.ck.knights[1]} · L3 ${p.ck.knights[2]}`} testid="ps-army" />
              : <Cell icon={<ArmyIcon size={20} />} label="Knights played" value={p.knights} sub={p.hasArmy ? `Largest Army${p.armyLen ? ` (${p.armyLen})` : ''}` : s.largestArmy.holder !== null ? `${s.players[s.largestArmy.holder].name.replace(/ \(bot\)$/, '')} holds it (${s.largestArmy.size})` : 'needs 3'} hold={p.hasArmy} testid="ps-army" />}
            <Cell icon={<RoadIcon size={20} />} label="Longest road" value={p.roadLen} sub={p.hasRoad ? 'Longest Road holder' : s.longestRoad.holder !== null ? `${s.players[s.longestRoad.holder].name.replace(/ \(bot\)$/, '')} holds it (${s.longestRoad.length})` : 'needs 5'} hold={p.hasRoad} testid="ps-road" />
          </div>
          {p.hand && (
            <div className="psh-sec" data-testid="ps-hand"><span className="psh-t">Your hand</span>
              <div className="psh-chips">{Object.entries(p.hand).filter(([, n]) => n > 0).map(([k, n]) => <span key={k} className="psh-chip" title={RES_NAME[k] ?? k}>{RES_ICON[k]} {n}</span>)}{p.cards === 0 && <span className="psh-mute">empty</span>}</div></div>
          )}
          {p.dev && (!p.ck || p.devCount > 0) && (
            <div className="psh-sec" data-testid="ps-devkinds"><span className="psh-t">{p.me ? 'Your dev cards' : 'Dev cards'}</span>
              <div className="psh-chips">{Object.entries(p.dev).map(([k, n]) => <span key={k} className="psh-chip" title={DEV_LABEL[k]}>{DEV_ICON[k]} {DEV_LABEL[k]} {n}</span>)}{p.devCount === 0 && <span className="psh-mute">none</span>}</div></div>
          )}
          <div className="psh-sec"><span className="psh-t">Pieces built</span>
            <div className="psh-pieces" data-testid="ps-pieces">{p.pieces.map(x => (
              <span key={x.key} className="psh-pc" title={`${PIECE[x.key].name}: ${x.built} built, ${x.max - x.built} left`} data-testid={`ps-piece-${x.key}`}>{PIECE[x.key].icon}<b>{x.built}/{x.max}</b><small>{x.max - x.built} left</small></span>))}</div></div>
          <div className="psh-sec"><span className="psh-t">Ports</span>
            <div className="psh-chips" data-testid="ps-ports">{p.ports.length ? p.ports.map(o => <span key={o.type} className="psh-chip" title={o.type === 'any' ? '3:1 any resource' : `2:1 ${RES_NAME[o.type]}`}>⚓ {o.type === 'any' ? '3:1' : <>{RES_ICON[o.type]} 2:1</>}</span>) : <span className="psh-mute">none</span>}</div></div>
          {p.ck && (
            <div className="psh-sec" data-testid="ps-ck"><span className="psh-t">Cities &amp; Knights</span>
              <div className="psh-chips">
                {(Object.keys(TRACK_ICON) as Improvement[]).map(t => <span key={t} className="psh-chip" title={`${t} improvements`}>{TRACK_ICON[t]} {p.ck!.improve[t]}/5</span>)}
                <span className="psh-chip" title="Metropolises">🏙️ {p.ck.metros}</span>
                <span className="psh-chip" title="City walls">🧱 {p.ck.walls}</span>
                <span className="psh-chip" title="Commodity cards in hand">📜 {p.ck.comm}</span>
                {p.ck.defenders > 0 && <span className="psh-chip" title="Defender of Pioneers tokens">⭐ {p.ck.defenders}</span>}
                {p.ck.merchant && <span className="psh-chip" title="Controls the merchant">💰 Merchant</span>}
              </div></div>
          )}
          {p.sf && (p.sf.cloth !== undefined || p.sf.wonder || p.sf.fort || p.sf.bonus > 0) && (
            <div className="psh-sec" data-testid="ps-sf"><span className="psh-t">Seafarers</span>
              <div className="psh-chips">
                {p.sf.bonus > 0 && <span className="psh-chip" title="Bonus VP (island / token)">🎖️ +{p.sf.bonus}</span>}
                {p.sf.cloth !== undefined && <span className="psh-chip" title="Cloth tokens (2 = 1 VP)">🧵 {p.sf.cloth}</span>}
                {p.sf.wonder && <span className="psh-chip" title="Wonder level">🏛️ {p.sf.wonder}</span>}
                {p.sf.fort && <span className="psh-chip" title="Pirate fortress">🏴‍☠️ {p.sf.fort}</span>}
              </div></div>
          )}
          <div className="psh-sec"><span className="psh-t">Victory points{p.totalVp !== null && p.hiddenVp > 0 ? ' (public)' : ''}</span>
            <div className="psh-vpl" data-testid="ps-vplines">{p.vpLines.map(l => <span key={l.label}><span>{l.label}</span><b>{l.vp}</b></span>)}{p.vpLines.length === 0 && <span className="psh-mute">no points yet</span>}</div></div>
        </div>
      </div>
    </div>
  );
  return typeof document === 'undefined' ? el : createPortal(el, document.body);
}

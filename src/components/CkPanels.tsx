'use client';
import { useEffect, useMemo, useState } from 'react';
import { SBP_ACTIONS, ckPillageCandidates, CK_BARBARIAN_TRACK, CK_COSTS, CK_KNIGHT_LIMITS, CK_MAX_WALLS, CK_PROGRESS_LIMIT, CK_TRACK_COMMODITY, COMMODITIES, RESOURCES, ckBarbarianStrength, ckDefenderStrength, ckFreeCities, ckHandLimit, ckKnightCount, ckMetropolisAt, ckTotalDefenderStrength, knightAt, publicVP } from '@/engine';
import type { Action, Card as CardKind, ClientState, Commodity, GameState, Improvement, ProgressCard, Resource } from '@/engine';
import { ckMainActions } from '@/bots/legal';
import { RES_ICON, RES_NAME, TERRAIN_COLOR, TERRAIN_DARK, TRACK_COLOR, TerrainArt } from './Board';
import { CARD_INFO, DECK_LABEL, NO_ARG_CARDS, TRACK_ABILITY } from '@/lib/ckui';
import type { CkPick } from '@/lib/ckui';

const TRACKS: Improvement[] = ['trade', 'politics', 'science'];
const TRACK_NAME: Record<Improvement, string> = { trade: 'Trade', politics: 'Politics', science: 'Science' };
const TRACK_ICON: Record<Improvement, string> = { trade: '🪙', politics: '🏛️', science: '📖' };
const LVL_NAME = ['Basic', 'Basic', 'Strong', 'Mighty'];
const kindName = (k: CardKind) => RES_NAME[k] ?? k;

/** Small card face (resource or commodity) used in the C&K sheets and modals. */
export function KindCard({ k, n, dim, onClick, sel }: { k: CardKind; n?: number; dim?: boolean; onClick?: () => void; sel?: boolean }) {
  // Display-only cards must NOT be a (disabled) <button>: a disabled button swallows pointer events, so a display card nested in
  // another button (the discard picker's tile) would never deliver the click to it, and nested buttons are invalid HTML anyway.
  const common = { className: 'kcard' + (dim ? ' dim' : '') + (sel ? ' sel' : ''), 'data-testid': `kcard-${k}`, title: kindName(k), style: { background: `linear-gradient(165deg, ${TERRAIN_COLOR[k]}, ${TERRAIN_DARK[k]})` } };
  const inner = (
    <>
      <svg viewBox="-30 -28 60 52" aria-hidden="true"><TerrainArt terrain={k} x={0} y={0} /></svg>
      <span className="kn">{kindName(k)}</span>
      {n !== undefined && <i className="kb">{n}</i>}
    </>
  );
  return onClick ? <button type="button" {...common} onClick={onClick}>{inner}</button> : <div {...common}>{inner}</div>;
}
const Cost = ({ items }: { items: [CardKind, number][] }) => <span className="cost">{items.map(([k, n], i) => <span key={i}>{RES_ICON[k]}{n > 1 ? n : ''}</span>)}</span>;

// ------------------------------------------------------------------ HUD: event die + barbarian track
const FACE_ICON: Record<string, string> = { ship: '🏴‍☠️', science: '📖', trade: '🪙', politics: '🏛️' };
export function EventDie({ face, red }: { face: string | null; red?: number | null }) {
  if (!face) return null;
  const col = face === 'ship' ? '#f2ead0' : TRACK_COLOR[face];
  return (
    <span className="evd" data-testid="event-die" data-face={face} title={face === 'ship' ? 'Event die: barbarian ship moves' : `Event die: ${face} — players whose ${face} track covers the red die (${red ?? '?'}) draw a ${face} card`}>
      <span className="evface" style={{ background: col }}>{face === 'ship' ? <ShipSvg /> : FACE_ICON[face]}</span>
    </span>
  );
}

function ShipSvg() {
  return (
    <svg viewBox="0 0 30 26" width="26" height="22" aria-hidden="true">
      <path d="M2 14 L28 14 L23 23 L7 23 Z" fill="#1d1d22" stroke="#000" strokeWidth="1.5" strokeLinejoin="round" />
      <line x1="15" y1="14" x2="15" y2="2" stroke="#000" strokeWidth="2" />
      <polygon points="16,2 16,12 27,12" fill="#b3261e" stroke="#000" strokeWidth="1.3" strokeLinejoin="round" />
      <polygon points="14,4 14,12 6,12" fill="#b3261e" stroke="#000" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

export function CkHud({ s, onOpen, onImprove, dot, children }: { s: ClientState; onOpen: () => void; onImprove?: () => void; dot?: boolean; children?: React.ReactNode }) {
  const ck = s.ck!; const g = s as unknown as GameState;
  const barb = ckBarbarianStrength(g), def = ckTotalDefenderStrength(g);
  const [flash, setFlash] = useState<string[] | null>(null);
  // attack banner: shown for a few seconds whenever the attack counter goes up
  useEffect(() => {
    if (ck.attacks === 0) return;
    const i = s.log.map(l => l.startsWith('Barbarians attack!')).lastIndexOf(true); if (i < 0) return;
    const lines: string[] = [];
    for (let j = i; j < Math.min(s.log.length, i + 5); j++) { if (/^Production|rolls/.test(s.log[j])) break; lines.push(s.log[j]); }
    setFlash(lines); const t = setTimeout(() => setFlash(null), 7000); return () => clearTimeout(t);
  }, [ck.attacks]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="cktop" data-testid="ck-hud">
      <div className="ckrow1">
      <button type="button" className="ckhud" onClick={onOpen} aria-label="Barbarians and knights" data-testid="ck-hud-btn">
        <span className="btrack" data-testid="barbarian-track" data-pos={ck.barbarian} title={`Barbarian ship: space ${ck.barbarian} of ${CK_BARBARIAN_TRACK}`}>
          {Array.from({ length: CK_BARBARIAN_TRACK + 1 }).map((_, i) => (
            <i key={i} className={'bcell' + (i === CK_BARBARIAN_TRACK ? ' shore' : '') + (i === ck.barbarian ? ' here' : '')}>
              {i === ck.barbarian ? <ShipSvg /> : i === CK_BARBARIAN_TRACK ? '⚔' : ''}
            </i>
          ))}
        </span>
        <span className={'bstr' + (barb > def ? ' bad' : ' ok')} data-testid="barb-strength" title="Barbarian strength (cities) vs defenders (active knights)">🏰 {barb} <b>vs</b> 🛡 {def}</span>
        <EventDie face={ck.eventDie} red={ck.redDie} />
      </button>
      {onImprove && <button type="button" className="ck-imp-btn" onClick={onImprove} aria-label="City improvements" title="City improvements" data-testid="ck-improve-btn">🏙️<ImproveDot on={!!dot} /></button>}
      </div>
      {children}
      {flash && <div className="atkflash" data-testid="attack-flash">{flash.map((l, i) => <div key={i}>{l}</div>)}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ city improvements: shared info, desktop dock, phone menu rows
export type ImproveInfo = { t: Improvement; lvl: number; c: Commodity; cost: number; have: number; can: boolean; takes: boolean; pick: boolean; holder: number | null };
/** Per-track improvement state for seat `me` (same legality as the engine's improveCity: a city, enough commodities, a free city for a metropolis). */
export function ckImproveInfo(s: ClientState, me: number | null, myTurn: boolean): { rows: ImproveInfo[]; live: boolean; hasCity: boolean; any: boolean } {
  const empty = { rows: [] as ImproveInfo[], live: false, hasCity: false, any: false };
  if (!s.ck || me === null || !s.players[me]?.comm) return empty;
  const g = s as unknown as GameState; const ck = s.ck; const comm = s.players[me].comm!;
  const live = myTurn && (s.phase === 'main' || s.phase === 'sbp');
  const hasCity = s.buildings.some(b => b && b.owner === me && b.kind === 'city');
  const rows = TRACKS.map(t => {
    const lvl = ck.improvements[me][t]; const c = CK_TRACK_COMMODITY[t]; const cost = lvl + 1;
    const hv = ckMetropolisAt(g, t); const holder = hv >= 0 ? s.buildings[hv]!.owner : null;
    const takes = (lvl + 1 === 4 && holder === null) || (lvl + 1 === 5 && (holder === null || (holder !== me && ck.improvements[holder][t] < 5)));
    const free = takes && lvl < 5 ? ckFreeCities(g, me).length : 1;
    const can = live && hasCity && lvl < 5 && comm[c] >= cost && free > 0;
    return { t, lvl, c, cost, have: comm[c], can, takes, pick: takes && free > 1, holder };
  });
  return { rows, live, hasCity, any: s.phase === 'main' && rows.some(r => r.can) };
}
/** Small gold dot: you can afford at least one improvement right now. */
export function ImproveDot({ on }: { on: boolean }) { return on ? <i className="impdot" data-testid="improve-dot" aria-label="You can afford an improvement" /> : null; }

export const DOCK_KEY = 'ck-dock-collapsed';
export function CkImproveDock({ s, me, myTurn, onImprove }: { s: ClientState; me: number; myTurn: boolean; onImprove: (r: ImproveInfo) => void }) {
  const [col, setCol] = useState(false);
  useEffect(() => { try { setCol(localStorage.getItem(DOCK_KEY) === '1'); } catch { /* ignore */ } }, []);
  const toggle = () => setCol(c => { const n = !c; try { localStorage.setItem(DOCK_KEY, n ? '1' : '0'); } catch { /* ignore */ } return n; });
  const { rows, live, hasCity, any } = ckImproveInfo(s, me, myTurn);
  if (!rows.length) return null;
  return (
    <div className={'impdock' + (col ? ' col' : '')} data-testid="ck-improve-dock" data-collapsed={col ? '1' : '0'}>
      <button type="button" className="imph" data-testid="ck-improve-dock-toggle" aria-expanded={!col} onClick={toggle} title={col ? 'Show city improvements' : 'Hide city improvements'}>
        <b>🏙️ City improvements</b>{col && <ImproveDot on={any} />}<span className="chev">{col ? '▸' : '▾'}</span>
      </button>
      {!col && rows.map(r => {
        const nm = r.holder === null ? 'free' : r.holder === me ? 'you' : s.players[r.holder].name.replace(/ \(bot\)$/, '');
        const why = !live ? (myTurn ? 'Roll first' : 'Wait for your turn') : !hasCity ? 'Needs a city' : r.have < r.cost ? `Need ${r.cost}, have ${r.have}` : 'Needs a free city';
        return (
          <div key={r.t} className="impr" data-testid={`improve-dock-row-${r.t}`} data-level={r.lvl} style={{ borderLeftColor: TRACK_COLOR[r.t] }}>
            <div className="imp-l">
              <span className="imp-n" title={`${TRACK_NAME[r.t]}: ${TRACK_ABILITY[r.t].name} at level 3 — ${TRACK_ABILITY[r.t].l3}`}>{TRACK_ICON[r.t]} {TRACK_NAME[r.t]}</span>
              <span className="imp-pips" aria-label={`${TRACK_NAME[r.t]} level ${r.lvl} of 5`}>{[1, 2, 3, 4, 5].map(n => <i key={n} className={n <= r.lvl ? 'on' : ''} style={n <= r.lvl ? { background: TRACK_COLOR[r.t] } : undefined} />)}</span>
              <span className="imp-m" data-testid={`improve-dock-metro-${r.t}`} title="Metropolis holder (levels 4–5)">🏙 {nm}</span>
            </div>
            {r.lvl < 5 ? (
              <button type="button" className={'imp-b' + (r.can ? ' go' : '')} data-testid={`improve-dock-${r.t}`} disabled={!r.can} title={r.can ? `Improve ${TRACK_NAME[r.t]} to level ${r.lvl + 1}${r.takes ? ' — takes the metropolis' : ''}` : why} onClick={() => onImprove(r)}>
                <span className="imp-lv">L{r.lvl + 1}{r.takes ? '★' : ''}</span><span className="imp-cost">{RES_ICON[r.c]}<b className={r.have < r.cost ? 'short' : ''}>{r.have}/{r.cost}</b></span>
              </button>
            ) : <span className="imp-done">Max ✓</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Phone: the three tracks as one row group inside the Build menu. */
export function ImproveMenuRow({ s, me, myTurn, onImprove }: { s: ClientState; me: number; myTurn: boolean; onImprove: (r: ImproveInfo) => void }) {
  const { rows, any } = ckImproveInfo(s, me, myTurn);
  if (!rows.length) return null;
  return (
    <div className="impmenu" role="group" aria-label="Improve city" data-testid="improve-menu">
      <span className="impm-h">🏙️ Improve city <ImproveDot on={any} /></span>
      <div className="impm-row">
        {rows.map(r => (
          <button key={r.t} type="button" role="menuitem" className={'impm-b' + (r.can ? ' go' : ' blocked')} data-testid={`improve-menu-${r.t}`} disabled={r.lvl >= 5 || !r.can} aria-label={`Improve ${TRACK_NAME[r.t]} to level ${r.lvl + 1}, costs ${r.cost} ${kindName(r.c)} (you have ${r.have})`} onClick={() => onImprove(r)} style={{ borderTopColor: TRACK_COLOR[r.t] }}>
            <span>{TRACK_ICON[r.t]}</span><b>{r.lvl >= 5 ? 'Max' : `L${r.lvl + 1}`}</b>{r.lvl < 5 && <small>{RES_ICON[r.c]}{r.have}/{r.cost}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the C&K sheet (knights / city / cards)
type Tab = 'knights' | 'city' | 'cards';
export function CkSheet({ s, me, myTurn, act, tab, setTab, onPick, onPlay, sel, onClose }: {
  s: ClientState; me: number; myTurn: boolean; act: (a: Action) => void; tab: Tab; setTab: (t: Tab) => void; onPick: (p: CkPick) => void; onPlay: (c: ProgressCard) => void; sel: number | null; onClose: () => void;
}) {
  const ck = s.ck!; const g = s as unknown as GameState; const mine = s.players[me];
  const live = myTurn && (s.phase === 'main' || s.phase === 'sbp');
  const legal = useMemo(() => (live ? ckMainActions(g, me).filter(a => s.phase !== 'sbp' || SBP_ACTIONS.has(a.type)) : []), [s, live, me]); // eslint-disable-line react-hooks/exhaustive-deps
  const has = (pred: (a: Action) => boolean) => legal.some(pred);
  const hand = mine.hand!, comm = mine.comm!;
  const myK = ck.knights.filter(k => k.owner === me);
  const imp = ck.improvements[me];
  const nCards = ck.hands[me]?.length ?? 0;
  return (
    <div className="modal cksheet" data-testid="ck-sheet" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="panel wide">
        <div className="mh"><div className="cktabs" role="tablist">
          {([['knights', '⚔️ Knights'], ['city', '🏙️ City'], ['cards', `🃏 Cards${nCards ? ` (${nCards})` : ''}`]] as [Tab, string][]).map(([t, l]) => (
            <button key={t} role="tab" aria-selected={tab === t} className={'tab' + (tab === t ? ' on' : '')} data-testid={`ck-tab-${t}`} onClick={() => setTab(t)}>{l}</button>
          ))}</div>
          <button className="link" aria-label="Close" data-testid="ck-close" onClick={onClose}>✕</button></div>
        {!live && <p className="hint ckwait" data-testid="ck-wait">{myTurn ? 'Roll the dice first — knights, walls and improvements are Action-phase moves.' : 'You can look now; actions are available on your turn.'}</p>}

        {tab === 'knights' && <div className="ckbody" data-testid="knights-tab">
          <div className="ckrow sum">
            <span>Active strength <b>{ckDefenderStrength(g, me)}</b> of {myK.reduce((n, k) => n + k.level, 0)}</span>
            <span>All defenders <b>{ckTotalDefenderStrength(g)}</b> vs barbarians <b>{ckBarbarianStrength(g)}</b></span>
          </div>
          <button className="cta sm" data-testid="knight-recruit" disabled={!has(a => a.type === 'recruitKnight')} onClick={() => onPick({ kind: 'recruit' })}
            title={`Recruit a basic knight: ${CK_COSTS.recruit.wool} wool + ${CK_COSTS.recruit.ore} ore. Starts inactive.`}>
            Recruit a knight <Cost items={[['wool', 1], ['ore', 1]]} /></button>
          {live && !has(a => a.type === 'recruitKnight') && <p className="hint">{ckKnightCount(g, me, 1) >= CK_KNIGHT_LIMITS[1] ? 'Both basic knights are on the board — promote one first.' : hand.wool < 1 || hand.ore < 1 ? 'A knight costs 1 wool and 1 ore.' : 'No free intersection next to your roads.'}</p>}
          {myK.length === 0 && <p className="hint">You have no knights yet. Knights defend against the barbarians and push the robber away.</p>}
          {myK.map(k => {
            const at = (t: 'promoteKnight' | 'activateKnight') => has(a => a.type === t && a.vertex === k.vertex);
            const canPromote = at('promoteKnight'), canAct = at('activateKnight');
            return (
              <div key={k.vertex} className={'kn-row' + (sel === k.vertex ? ' sel' : '')} data-testid={`knight-row-${k.vertex}`} data-level={k.level} data-active={k.active ? '1' : '0'}>
                <div className="kn-h"><b>{LVL_NAME[k.level]} knight</b> <span className="lvl">{'▲'.repeat(k.level)}</span>
                  <span className={'kn-st ' + (k.active ? 'on' : 'off')}>{k.active ? 'Active' : 'Inactive'}</span></div>
                <div className="kn-b">
                  <button className="sm" data-testid={`knight-activate-${k.vertex}`} disabled={!canAct} onClick={() => act({ type: 'activateKnight', vertex: k.vertex })} title="Activate: 1 grain. An activated knight acts from next turn.">Activate <Cost items={[['grain', 1]]} /></button>
                  <button className="sm" data-testid={`knight-promote-${k.vertex}`} disabled={!canPromote} onClick={() => act({ type: 'promoteKnight', vertex: k.vertex })}
                    title={k.level === 2 ? 'Mighty needs Politics level 3 (Fortress)' : 'Promote: 1 wool + 1 ore. Keeps its status.'}>Promote <Cost items={[['wool', 1], ['ore', 1]]} /></button>
                  <button className="sm" data-testid={`knight-move-${k.vertex}`} disabled={!has(a => a.type === 'moveKnight' && a.from === k.vertex)} onClick={() => onPick({ kind: 'move', from: k.vertex })}>Move</button>
                  <button className="sm" data-testid={`knight-displace-${k.vertex}`} disabled={!has(a => a.type === 'displaceKnight' && a.from === k.vertex)} onClick={() => onPick({ kind: 'displace', from: k.vertex })}>Displace</button>
                  <button className="sm" data-testid={`knight-chase-${k.vertex}`} disabled={!has(a => (a.type === 'chaseRobber' || a.type === 'chasePirate') && a.from === k.vertex)} onClick={() => onPick({ kind: 'chase', from: k.vertex })}
                    title="Needs an active knight next to the active robber (or, with Seafarers, the pirate)">{s.scenario !== 'base' ? 'Chase robber / pirate' : 'Chase robber'}</button>
                </div>
                {live && k.active && k.activatedTurn === s.turn && <div className="hint">Activated this turn — it can act next turn.</div>}
              </div>
            );
          })}
        </div>}

        {tab === 'city' && <div className="ckbody" data-testid="city-tab">
          {TRACKS.map(t => {
            const lvl = imp[t]; const c = CK_TRACK_COMMODITY[t]; const cost = lvl + 1;
            const holderV = ckMetropolisAt(g, t); const holder = holderV >= 0 ? s.buildings[holderV]!.owner : null;
            const can = has(a => a.type === 'improveCity' && a.track === t);
            const takes = (lvl + 1 === 4 && holder === null) || (lvl + 1 === 5 && (holder === null || (holder !== me && ck.improvements[holder][t] < 5)));
            return (
              <div key={t} className="trk" data-testid={`track-${t}`} data-level={lvl}>
                <div className="trk-h" style={{ borderLeftColor: TRACK_COLOR[t] }}>
                  <b>{TRACK_ICON[t]} {TRACK_NAME[t]}</b><span className="trk-c">{RES_ICON[c]} {kindName(c)}</span>
                  <span className="trk-m" data-testid={`metro-${t}`}>{holder === null ? 'Metropolis: free' : `Metropolis: ${s.players[holder].name}${ck.improvements[holder][t] >= 5 ? ' (permanent)' : ''}`}</span>
                </div>
                <div className="pips5" aria-label={`${TRACK_NAME[t]} level ${lvl} of 5`}>
                  {[1, 2, 3, 4, 5].map(n => <span key={n} className={'p5' + (n <= lvl ? ' on' : '') + (n === 3 ? ' ab' : '')} style={n <= lvl ? { background: TRACK_COLOR[t] } : undefined} title={n === 3 ? `${TRACK_ABILITY[t].name}: ${TRACK_ABILITY[t].l3}` : n >= 4 ? 'Metropolis' : undefined}>
                    <b>{n}</b><i>{RES_ICON[c]}{n}</i></span>)}
                </div>
                <div className="trk-ab">{lvl >= 3 ? '✅' : '🔒'} <b>{TRACK_ABILITY[t].name}</b> (level 3): {TRACK_ABILITY[t].l3}</div>
                {lvl < 5 ? (
                  <button className="cta sm" data-testid={`improve-${t}`} disabled={!can} onClick={() => (takes && ckFreeCities(g, me).length > 1 ? onPick({ kind: 'metropolis', track: t }) : act({ type: 'improveCity', track: t }))}>
                    Improve to level {lvl + 1} <Cost items={[[c, cost]]} />{takes ? ' · metropolis!' : ''}</button>
                ) : <span className="hint">Track complete</span>}
                {live && lvl < 5 && !can && <p className="hint">{!s.buildings.some(b => b && b.owner === me && b.kind === 'city') ? 'You need a city to improve.' : comm[c] < cost ? `Needs ${cost} ${kindName(c)} (you have ${comm[c]}).` : 'You need a city without a metropolis for this level.'}</p>}
              </div>
            );
          })}
          <div className="trk" data-testid="walls-box">
            <div className="trk-h" style={{ borderLeftColor: '#8d8a84' }}><b>🧱 City walls</b><span className="trk-c">{ck.walls[me]}/{CK_MAX_WALLS} built</span><span className="trk-m">Hand limit on a 7: {ckHandLimit(g, me)}</span></div>
            <button className="cta sm" data-testid="build-wall" disabled={!has(a => a.type === 'buildWall')} onClick={() => onPick({ kind: 'wall' })}>Build a wall <Cost items={[['brick', CK_COSTS.wall.brick!]]} /></button>
            <p className="hint">A wall sits under a city and adds 2 to your hand limit. A pillaged city loses its wall.</p>
          </div>
          <div className="cmp" data-testid="improvements-all">
            <div className="cmp-h"><span /> {TRACKS.map(t => <b key={t} style={{ color: TRACK_COLOR[t] }}>{TRACK_NAME[t][0]}</b>)}<b title="City walls">🧱</b><b title="Defender tokens">⭐</b></div>
            {s.players.map(p => <div key={p.id} className="cmp-r"><span><i className="dot" style={{ background: p.color }} />{p.name}</span>{TRACKS.map(t => <b key={t}>{ck.improvements[p.id][t]}</b>)}<b>{ck.walls[p.id]}</b><b>{ck.defenderTokens[p.id]}</b></div>)}
          </div>
        </div>}

        {tab === 'cards' && <CardsTab s={s} me={me} myTurn={myTurn} onPlay={onPlay} />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ progress cards
export function playableNow(s: ClientState, me: number, card: ProgressCard): string | null {
  if (me !== s.current) return 'Play progress cards on your turn';
  if (card === 'alchemy') return s.phase === 'roll' ? null : 'Alchemy is played before you roll';
  if (s.phase !== 'main') return s.phase === 'roll' ? 'Roll first (only Alchemy before the roll)' : 'Not now';
  if (card === 'taxation' && !s.ck!.robberActive) return 'Waits for the first barbarian attack';
  return null;
}
function CardsTab({ s, me, myTurn, onPlay }: { s: ClientState; me: number; myTurn: boolean; onPlay: (c: ProgressCard) => void }) {
  const ck = s.ck!; const cards = ck.hands[me] ?? []; const vp = ck.vpCards[me] ?? [];
  const over = cards.length - CK_PROGRESS_LIMIT;
  return (
    <div className="ckbody" data-testid="cards-tab">
      <div className="ckrow sum"><span>Progress cards <b data-testid="card-count">{cards.length}</b>/{CK_PROGRESS_LIMIT}</span><span>Draw on the event die icon when the red die is within your track range</span></div>
      {over > 0 && <p className="hint warn" data-testid="over-limit">Over the limit by {over}: play or discard before ending your turn.</p>}
      {cards.length === 0 && <p className="hint">No progress cards. Improve a track, then watch the event die for its icon.</p>}
      {cards.map((c, i) => {
        const info = CARD_INFO[c]; const why = myTurn ? playableNow(s, me, c) : 'Play progress cards on your turn';
        return (
          <div key={c + i} className={'pcard ' + info.deck} data-testid={`pcard-${c}`}>
            <div className="pc-h"><b>{info.name}</b><span className="pc-deck">{DECK_LABEL[info.deck]}</span></div>
            <div className="pc-t">{info.text}</div>
            <div className="pc-f"><span className="hint">{info.when}</span>
              <button className="cta sm" data-testid={`play-${c}`} disabled={!!why} title={why ?? undefined} onClick={() => onPlay(c)}>Play</button></div>
          </div>
        );
      })}
      {vp.length > 0 && <div className="vpcards" data-testid="vp-cards">{vp.map((c, i) => <span key={i} className="chip">🏆 {CARD_INFO[c].name} +1 VP</span>)}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ argument pickers for cards that need them
export function CardFlow({ card, s, me, act, onClose }: { card: ProgressCard; s: ClientState; me: number; act: (a: Action) => void; onClose: () => void }) {
  const ck = s.ck!; const mine = s.players[me]; const info = CARD_INFO[card];
  const g = s as unknown as GameState;
  const [dice, setDice] = useState<[number, number]>([3, 4]);
  const [verts, setVerts] = useState<number[]>([]);
  const [offers, setOffers] = useState<Record<number, Resource>>({});
  const go = (args?: object) => { act({ type: 'playProgress', card, args } as Action); onClose(); };
  const others = s.players.filter(p => p.id !== me);
  const myK = ck.knights.filter(k => k.owner === me);
  const kinds: CardKind[] = [...RESOURCES, ...COMMODITIES];
  let body: React.ReactNode = null;
  if (card === 'alchemy') {
    const Die = ({ i }: { i: 0 | 1 }) => <span className="alchdie"><b>{i === 0 ? 'Red die' : 'Yellow die'}</b><span className="pm">{[1, 2, 3, 4, 5, 6].map(n => <button key={n} className={'tab' + (dice[i] === n ? ' on' : '')} data-testid={`alch-${i}-${n}`} onClick={() => setDice(i === 0 ? [n, dice[1]] : [dice[0], n])}>{n}</button>)}</span></span>;
    body = <><Die i={0} /><Die i={1} /><p className="hint">Production sum {dice[0] + dice[1]}{dice[0] + dice[1] === 7 ? ' — a 7!' : ''}. The red die also decides progress-card draws.</p>
      <button className="cta" data-testid="alchemy-go" onClick={() => go({ dice })}>Set the dice to {dice[0]} + {dice[1]}</button></>;
  } else if (card === 'crane') {
    body = <div className="row">{TRACKS.map(t => { const lvl = ck.improvements[me][t]; const c = CK_TRACK_COMMODITY[t]; return (
      <button key={t} className="cta" data-testid={`crane-${t}`} disabled={lvl >= 5 || mine.comm![c] < Math.max(0, lvl + 1 - 1) || !s.buildings.some(b => b && b.owner === me && b.kind === 'city')} onClick={() => go({ track: t })}>{TRACK_ICON[t]} {TRACK_NAME[t]} → {lvl + 1} <Cost items={[[c, lvl]]} /></button>); })}</div>;
  } else if (card === 'smithing') {
    body = <><p className="hint">Pick up to 2 knights to promote for free.</p><div className="col">{myK.map(k => (
      <button key={k.vertex} className={'tab' + (verts.includes(k.vertex) ? ' on' : '')} data-testid={`smith-${k.vertex}`} disabled={k.level >= 3 || k.promotedTurn === s.turn || (k.level === 2 && ck.improvements[me].politics < 3)}
        onClick={() => setVerts(verts.includes(k.vertex) ? verts.filter(v => v !== k.vertex) : verts.length < 2 ? [...verts, k.vertex] : verts)}>{LVL_NAME[k.level]} knight → {LVL_NAME[k.level + 1] ?? '—'}</button>))}
      {myK.length === 0 && <span className="hint">You have no knights.</span>}</div>
      <button className="cta" data-testid="smithing-go" disabled={verts.length === 0} onClick={() => go({ vertices: verts })}>Promote {verts.length}</button></>;
  } else if (card === 'commercialHarbor') {
    const have = (r: Resource) => mine.hand![r] - Object.values(offers).filter(x => x === r).length;
    body = <><p className="hint">Offer each player 1 resource; they must give you a commodity of their choice. Skip players to keep your card.</p>
      {others.filter(p => (p.commCount ?? 0) > 0).map(p => (
        <div key={p.id} className="offrow"><b><i className="dot" style={{ background: p.color }} />{p.name}</b> <span className="hint">({p.commCount} commodit{p.commCount === 1 ? 'y' : 'ies'})</span>
          <span className="pm">{RESOURCES.map(r => <button key={r} className={'tab' + (offers[p.id] === r ? ' on' : '')} data-testid={`offer-${p.id}-${r}`} disabled={offers[p.id] !== r && have(r) < 1} onClick={() => setOffers(o => { const n = { ...o }; if (n[p.id] === r) delete n[p.id]; else n[p.id] = r; return n; })}>{RES_ICON[r]}</button>)}</span></div>))}
      {others.every(p => (p.commCount ?? 0) === 0) && <p className="hint">Nobody holds a commodity — nothing to gain.</p>}
      <button className="cta" data-testid="harbor-go" onClick={() => go({ offers: Object.entries(offers).map(([to, give]) => ({ to: Number(to), give })) })}>Make {Object.keys(offers).length} offer{Object.keys(offers).length === 1 ? '' : 's'}</button></>;
  } else if (card === 'merchantFleet') {
    body = <div className="srow">{kinds.map(k => <KindCard key={k} k={k} n={k in mine.hand! ? mine.hand![k as Resource] : mine.comm![k as Commodity]} onClick={() => go({ card: k })} />)}</div>;
  } else if (card === 'resourceMonopoly') {
    body = <div className="srow">{RESOURCES.map(r => <KindCard key={r} k={r} onClick={() => go({ resource: r })} />)}</div>;
  } else if (card === 'tradeMonopoly') {
    body = <div className="srow">{COMMODITIES.map(c => <KindCard key={c} k={c} onClick={() => go({ commodity: c })} />)}</div>;
  } else if (card === 'guildDues' || card === 'espionage' || card === 'treason') {
    const ok = (id: number) => card === 'guildDues' ? publicVP(g, id) > publicVP(g, me) && s.players[id].handCount > 0 : card === 'espionage' ? (ck.handCounts?.[id] ?? 0) > 0 : ck.knights.some(k => k.owner === id);
    body = <div className="col">{others.map(p => (
      <button key={p.id} className="cta" style={{ background: p.color }} data-testid={`target-${p.id}`} disabled={!ok(p.id)} onClick={() => go({ target: p.id })}>
        {p.name} <span className="hint2">{card === 'guildDues' ? `${p.vp} VP · ${p.handCount} cards` : card === 'espionage' ? `${ck.handCounts?.[p.id] ?? 0} progress cards` : `${ck.knights.filter(k => k.owner === p.id).length} knights`}</span></button>))}
      {card === 'guildDues' && <p className="hint">Only players with more VPs than you (and a hand to look at).</p>}</div>;
  }
  return (
    <div className="modal" data-testid="card-flow"><div className={'panel pcard-flow ' + info.deck}>
      <div className="mh"><h3>{info.name}</h3><button className="link" data-testid="flow-close" onClick={onClose}>✕</button></div>
      <p className="pc-t">{info.text}</p>{body}
    </div></div>
  );
}

// ------------------------------------------------------------------ pending decisions (phase 'respond')
export function RespondModal({ s, me, act, onSkipPlace }: { s: ClientState; me: number; act: (a: Action) => void; onSkipPlace: () => void }) {
  const ck = s.ck!; const q = ck.queue[0]; const mine = s.players[me];
  const [sel, setSel] = useState<Record<string, number>>({});
  const n = Object.values(sel).reduce((a, b) => a + b, 0);
  if (!q || q.player !== me) return null;
  const respond = (x: object) => { act({ type: 'ckRespond', ...x } as Action); setSel({}); };
  const kinds: CardKind[] = [...RESOURCES, ...COMMODITIES];
  const stepper = (list: CardKind[], max: (k: CardKind) => number, need: number) => (
    <>
      <div className="srow">{list.map(k => (
        <div key={k} className="sc"><KindCard k={k} n={max(k) - (sel[k] ?? 0)} dim={max(k) === 0} />
          <div className="pm"><button data-testid={`pick-${k}-minus`} onClick={() => setSel({ ...sel, [k]: Math.max(0, (sel[k] ?? 0) - 1) })}>−</button><b>{sel[k] ?? 0}</b>
            <button data-testid={`pick-${k}-plus`} disabled={(sel[k] ?? 0) >= max(k) || n >= need} onClick={() => setSel({ ...sel, [k]: (sel[k] ?? 0) + 1 })}>+</button></div></div>))}</div>
      <button className="cta" data-testid="respond-go" disabled={n !== need} onClick={() => respond({ cards: sel })}>Confirm ({n}/{need})</button>
    </>
  );
  switch (q.kind) {
    case 'draw':
      return <div className="modal" data-testid="respond-draw"><div className="panel"><h3>Defenders tied — draw a progress card</h3><p className="hint">Choose the deck you draw from.</p>
        <div className="row">{TRACKS.map(t => <button key={t} className="cta" style={{ background: TRACK_COLOR[t] }} data-testid={`draw-${t}`} onClick={() => respond({ deck: t })}>{TRACK_ICON[t]} {DECK_LABEL[t]}</button>)}</div></div></div>;
    case 'discardCard':
      return <div className="modal" data-testid="respond-discard"><div className="panel"><h3>Too many progress cards — discard {ck.hands[me].length - CK_PROGRESS_LIMIT}</h3><p className="hint">The limit is {CK_PROGRESS_LIMIT}. Tap a card to discard it (it goes to the bottom of its deck).</p>
        <div className="col">{ck.hands[me].map((c, i) => <button key={c + i} className={'pcard mini ' + CARD_INFO[c].deck} data-testid={`discard-${c}`} onClick={() => respond({ card: c })}><b>{CARD_INFO[c].name}</b><span>{CARD_INFO[c].text}</span></button>)}</div></div></div>;
    case 'harbor': {
      const from = s.players[q.from];
      return <div className="modal" data-testid="respond-harbor"><div className="panel"><h3>Commercial Harbor</h3><p className="hint"><b>{from.name}</b> offers you 1 {RES_NAME[q.give]} {RES_ICON[q.give]}. Give 1 commodity of your choice in return.</p>
        <div className="srow">{COMMODITIES.map(c => <KindCard key={c} k={c} n={mine.comm![c]} dim={mine.comm![c] === 0} onClick={mine.comm![c] > 0 ? () => respond({ comm: c }) : undefined} />)}</div></div></div>;
    }
    case 'wedding': {
      const need = Math.min(2, mine.handCount);
      return <div className="modal" data-testid="respond-wedding"><div className="panel wide"><h3>💍 Wedding — give {s.players[q.to].name} {need} card{need === 1 ? '' : 's'}</h3>
        {stepper(kinds, k => (k in mine.hand! ? mine.hand![k as Resource] : mine.comm![k as Commodity]), need)}</div></div>;
    }
    case 'guild': {
      const pk = ck.peek; const t = s.players[q.target]; const need = Math.min(2, t.handCount);
      const th = (k: CardKind) => (pk ? (k in pk.hand ? pk.hand[k as Resource] : pk.comm[k as Commodity]) : 0);
      return <div className="modal" data-testid="respond-guild"><div className="panel wide"><h3>Guild Dues — {t.name}'s hand</h3><p className="hint">Take any {need} card{need === 1 ? '' : 's'}.</p>
        {stepper(kinds.filter(k => th(k) > 0), th, need)}</div></div>;
    }
    case 'spy': {
      const cards = ck.peek?.progress ?? []; const t = s.players[q.target];
      return <div className="modal" data-testid="respond-spy"><div className="panel"><h3>Espionage — {t.name}'s progress cards</h3><p className="hint">Take 1 (VP cards cannot be stolen), or none.</p>
        <div className="col">{cards.map((c, i) => <button key={c + i} className={'pcard mini ' + CARD_INFO[c].deck} data-testid={`spy-${i}`} onClick={() => respond({ index: i })}><b>{CARD_INFO[c].name}</b><span>{CARD_INFO[c].text}</span></button>)}</div>
        <button className="link" data-testid="spy-skip" onClick={() => respond({ index: -1 })}>Take nothing</button></div></div>;
    }
    case 'pillage': {
      const cs = ckPillageCandidates(s as unknown as GameState, me); const walled = cs.filter(v => s.buildings[v]?.wall).length;
      return <div className="promptfloat pillagefloat" data-testid="respond-pillage">🏴‍☠️ Barbarians! Choose a city to lose — tap a red-ringed city.{walled > 0 ? ' A wall on it is lost too.' : ''} <span className="hint">Metropolis cities are protected.</span></div>;
    }
    case 'treason':
      return <div className="promptfloat" data-testid="respond-treason">⚔️ Treason! Tap one of your knights on the board to remove it ({s.players[q.to].name} gets a free knight of that strength).</div>;
    case 'treasonPlace':
      return <div className="promptfloat" data-testid="respond-treasonplace">Place a free {LVL_NAME[q.level].toLowerCase()} knight: tap an intersection next to your road. <button className="sm" data-testid="treason-skip" onClick={onSkipPlace}>Skip</button></div>;
  }
}

/** Waiting banner for everyone else. */
export function respondWaiting(s: ClientState): string | null {
  const q = s.ck?.queue[0]; if (!q || s.phase !== 'respond') return null;
  const n = s.players[q.player].name;
  return ({ draw: `${n} is choosing a deck to draw from…`, discardCard: `${n} is discarding progress cards…`, harbor: `${n} is choosing a commodity…`, wedding: `${n} is choosing wedding gifts…`,
    pillage: `${n} is choosing a city to lose…`, treason: `${n} must remove a knight…`, treasonPlace: `${n} is placing a knight…`, guild: `${n} is picking cards…`, spy: `${n} is spying…` } as Record<string, string>)[q.kind] ?? null;
}

// ------------------------------------------------------------------ a 7 in C&K: discard resources and commodities
export function CkDiscardModal({ owe, s, me, act }: { owe: number; s: ClientState; me: number; act: (a: Action) => void }) {
  const [sel, setSel] = useState<Record<string, number>>({});
  const mine = s.players[me]; const n = Object.values(sel).reduce((a, b) => a + b, 0);
  const kinds: CardKind[] = [...RESOURCES, ...COMMODITIES];
  const have = (k: CardKind) => (k in mine.hand! ? mine.hand![k as Resource] : mine.comm![k as Commodity]);
  return (
    <div className="modal" data-testid="discard-modal"><div className="panel wide dsc-panel">
      <h3>Rolled a 7 — discard {owe} cards <span className="hint">({n}/{owe})</span></h3>
      <div className="dsc-row">{kinds.map(k => {
        const s = sel[k] ?? 0;
        return (
          <div key={k} className={'dsc-t' + (s ? ' picked' : '')}>
            <button type="button" className="dsc-card" data-testid={`discard-${k}-plus`} disabled={have(k) === 0 || s >= have(k) || n >= owe} aria-label={`Discard one ${kindName(k)}`} onClick={() => setSel({ ...sel, [k]: s + 1 })}>
              <KindCard k={k} n={have(k) - s} dim={have(k) === 0} />
            </button>
            {s > 0 && <button type="button" className="dsc-badge" data-testid={`discard-${k}-minus`} aria-label={`Keep one ${kindName(k)}`} onClick={() => setSel({ ...sel, [k]: s - 1 })}>−{s}</button>}
          </div>);
      })}</div>
      <button className="cta dsc-go" data-testid="discard-go" disabled={n !== owe} onClick={() => act({ type: 'discard', player: me, cards: sel })}>{n === owe ? 'Discard' : `Pick ${owe - n} more`}</button>
    </div></div>
  );
}

/** Knights of every colour are listed in the player panels: a tiny summary (knights by level + defender tokens). */
export function ckPlayerBits(s: ClientState, p: number): { active: number; total: number; progress: number; vpCards: number; tokens: number } {
  const ck = s.ck!; const ks = ck.knights.filter(k => k.owner === p);
  return { active: ks.filter(k => k.active).reduce((n, k) => n + k.level, 0), total: ks.reduce((n, k) => n + k.level, 0), progress: ck.handCounts?.[p] ?? ck.hands[p]?.length ?? 0, vpCards: ck.vpCards[p]?.length ?? 0, tokens: ck.defenderTokens[p] };
}
export { knightAt };

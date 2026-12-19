'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, apiDelete, useMe } from '@/lib/api';
import AuthForm from './Auth';
import ScenarioPicker, { CkOption, ModePicker, scenarioVp, ckAllowed, scenarioName } from './ScenarioPicker';
import { ckVpTarget, hasScenario56, SCENARIOS, CK_LOBBY_SCENARIOS } from '@/engine';
import type { ScenarioId } from '@/engine';
import MapPreview from './MapPreview';
import DailyBoard from './DailyBoard';
import Disclaimer from './Disclaimer';

export default function Home() {
  const { me, loaded, refresh } = useMe();
  const router = useRouter();
  const [maxPlayers, setMax] = useState(4); const [vp, setVp] = useState(10); const [timer, setTimer] = useState(0); const [pub, setPub] = useState(false); const [bots, setBots] = useState(3); const [botLevel, setBotLevel] = useState('smart'); const [scenario, setScenario] = useState<ScenarioId>('base'); const [ck, setCk] = useState(false);
  const [mine, setMine] = useState<any[]>([]); const [pubs, setPubs] = useState<any[]>([]); const [code, setCode] = useState('');
  const vpOpts = maxPlayers === 2 ? [10, 12, 15] : [8, 10, 12];
  const ckOk = ckAllowed(scenario, maxPlayers);
  const choosePlayers = (n: number) => {
    setMax(n); setBots(b => Math.min(b, n - 1));
    if (n >= 5 && !hasScenario56(scenario)) setScenario('base');
    if (n === 2) { if (![10, 12, 15].includes(vp)) setVp(15); else if (maxPlayers !== 2 && vp === 10) setVp(15); }
    else if (vp === 15) setVp(10);
  };
  const chooseScenario = (s: ScenarioId) => { setScenario(s); if (!ckAllowed(s, maxPlayers)) setCk(false); };
  const removeMine = async (c: string) => {
    const before = mine;
    setMine(m => m.filter(x => x.code !== c));
    const r = await apiDelete(`/api/rooms/mine/${c}`);
    if (r.error) setMine(before);
  };
  // No polling: each load reads every listed room from Redis. Load on open, when the tab becomes visible again, and on the Refresh button.
  const [refreshing, setRefreshing] = useState(false);
  const loadLists = async () => { setRefreshing(true); try { setPubs((await api('/api/rooms/public')).rooms ?? []); setMine((await api('/api/rooms/mine')).rooms ?? []); } finally { setRefreshing(false); } };
  useEffect(() => {
    loadLists();
    const onVis = () => { if (!document.hidden) loadLists(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [me]);
  const create = async () => {
    const r = await api('/api/rooms', { scenario, maxPlayers, vpTarget: vp, turnTimer: timer, isPublic: pub, bots: Math.min(bots, maxPlayers - 1), botLevel, ck: ck && ckOk });
    if (r.code) router.push(`/room/${r.code}`);
  };
  const [quickBusy, setQuickBusy] = useState(false); const [quickErr, setQuickErr] = useState('');
  const quick = async () => {
    if (quickBusy) return; setQuickBusy(true); setQuickErr('');
    const r = await api('/api/rooms', { scenario: 'base', maxPlayers: 4, vpTarget: 10, turnTimer: 0, isPublic: false, bots: 3, botLevel: 'smart', ck: false });
    if (!r.code) { setQuickErr(r.error ?? 'Could not create the game'); setQuickBusy(false); return; }
    await api(`/api/room/${r.code}`, { t: 'start' });
    router.push(`/room/${r.code}`);
  };
  const [customOpen, setCustomOpen] = useState(false);
  const [dailyBusy, setDailyBusy] = useState(false);
  const daily = async () => {
    if (dailyBusy) return; setDailyBusy(true); setQuickErr('');
    const r = await api('/api/daily', {});
    if (!r.code) { setQuickErr(r.error ?? 'Could not start the daily game'); setDailyBusy(false); return; }
    router.push(`/room/${r.code}`);
  };
  return (
    <div className="home">
      <div className="hero">
        <div className="logo">PIONEERS</div>
        <div className="tag">Settle the island with friends. Share a link, play in your browser.</div>
      </div>
      {!loaded ? null : !me ? <AuthForm onDone={refresh} /> : (
        <div className={'homegrid homewide' + (customOpen ? ' customopen' : '')}>
          <div className="panel">
            <h2>New game</h2>
            <button className="cta" data-testid="play-vs-bots" disabled={quickBusy} onClick={quick}>{quickBusy ? 'Starting…' : 'Play vs bots'}</button>
            <p className="hint">4 players, 3 smart bots, 10 VP. Starts right away.{quickErr && <b> {quickErr}</b>}</p>
            <button className="cta" data-testid="daily-game" disabled={dailyBusy} onClick={daily}>{dailyBusy ? 'Loading…' : '📅 Daily game'}</button>
            <p className="hint dailyhint">One shared puzzle a day: dropped into a mid-game position against bots, same board and dice rolls for everyone. Win in the fewest turns, then share your score.</p>
            <DailyBoard />
          </div>
          <div className={'panel homecustom' + (customOpen ? ' open' : '')}>
            <button className="cta customtoggle" data-testid="custom-toggle" onClick={() => setCustomOpen(o => !o)}>Custom game <span>{customOpen ? '▴' : '▾'}</span></button>
            <h2>Custom game</h2>
            <select className="scsel" data-testid="scenario-select" value={scenario} onChange={e => chooseScenario(e.target.value as ScenarioId)}>
              {(scenario === 'base' ? ['base' as ScenarioId] : (Object.keys(SCENARIOS) as ScenarioId[]).filter(id => !(ck && ckOk) || CK_LOBBY_SCENARIOS.includes(id))).map(id => <option key={id} value={id} disabled={maxPlayers >= 5 && id !== 'base' && !hasScenario56(id)}>{scenarioName(id)} · {scenarioVp(id)} VP</option>)}
            </select>
            <MapPreview scenario={scenario} players={maxPlayers} className="big phonepv" />
            <ModePicker scenario={scenario} ck={ck && ckOk} players={maxPlayers} onChange={m => { setScenario(m.scenario); setCk(m.ck); }} />
            <ScenarioPicker ck={ck && ckOk} value={scenario} onChange={chooseScenario} players={maxPlayers} />
            <CkOption value={ck && ckOk} onChange={setCk} disabled={!ckOk} scenario={scenario} why={'Cities & Knights works with the base game, Heading for New Shores and Through the Desert (the scenarios the rulebook recommends).'} />
            <label>Players <span className="seg">{[2, 3, 4, 5, 6].map(n => <button key={n} data-testid={`players-${n}`} className={maxPlayers === n ? 'tab on' : 'tab'} onClick={() => choosePlayers(n)}>{n}</button>)}</span></label>
            {maxPlayers >= 5 && <p className="hint" data-testid="p56-note">5-6 player extension: bigger board (30-hex base map, or the official Seafarers 5-6 maps); player 1 takes the turn, then player 2 (third seat to the left) builds and trades with the bank (official Paired Players; the older Special Building Phase is a lobby option). Base game, Cities & Knights (base board) or the reproduced Seafarers scenarios.</p>}
            {maxPlayers === 2 && ck && scenario !== 'base' && <p className="hint" data-testid="two-player-sfck-note">2-player Seafarers + Cities &amp; Knights (house rule): the scenario map as for 3 players, scenario VP + 2, 7-card limit (+2 per city wall), barbarians strength = all cities — no Friendly Robber, no 9-card limit.</p>}
            {maxPlayers === 2 && ck && scenario === 'base' && <p className="hint" data-testid="two-player-ck-note">2-player Cities &amp; Knights (house rule): the rulebook is written for 3–4 players, so we play it as printed — 13 VP, 7-card limit (+2 per city wall), barbarians strength = all cities — with no Friendly Robber and no 9-card limit.</p>}
            {maxPlayers === 2 && !ck && scenario !== 'base' && <p className="hint" data-testid="two-player-sf-note">2-player Seafarers (house rule): the rulebook has no 2-player rules, so the scenario is played as printed for 3 players — same map and scenario VP target, 7-card limit — with no Friendly Robber and no 9-card limit.</p>}
            {maxPlayers === 2 && !ck && scenario === 'base' && <p className="hint" data-testid="two-player-note">2-player variant: base board, Friendly Robber (opponents protected until they show 3+ VP), 9-card hand limit, 15 VP to win by default.</p>}
            {ck && ckOk
              ? <label>Victory points <b data-testid="scenario-vp">{ckVpTarget(scenario)} (Cities &amp; Knights{scenario === 'base' ? '' : `, scenario +2`})</b></label>
              : scenario === 'base'
                ? <label>Victory points <span className="seg">{vpOpts.map(n => <button key={n} className={vp === n ? 'tab on' : 'tab'} onClick={() => setVp(n)}>{n}</button>)}</span></label>
                : <label>Victory points <b data-testid="scenario-vp">{scenarioVp(scenario)} (set by scenario)</b></label>}
            <label>Turn timer <span className="seg">{[[0, 'Off'], [60, '60s'], [120, '2m']].map(([n, l]) => <button key={n} className={timer === n ? 'tab on' : 'tab'} onClick={() => setTimer(n as number)}>{l}</button>)}</span></label>
            <label>Bots <span className="seg">{[0, 1, 2, 3, 4, 5].map(n => <button key={n} data-testid={`bots-${n}`} disabled={n > maxPlayers - 1} className={bots === n ? 'tab on' : 'tab'} onClick={() => setBots(n)}>{n}</button>)}</span></label>
            {bots > 0 && <label>Bot level <span className="seg">{['random', 'greedy', 'smart'].map(l => <button key={l} className={botLevel === l ? 'tab on' : 'tab'} onClick={() => setBotLevel(l)}>{l}</button>)}</span></label>}
            <label className="chk"><input type="checkbox" checked={pub} onChange={e => setPub(e.target.checked)} /> Public (listed in lobby)</label>
            <button className="cta" data-testid="create-game" onClick={create}>Create game</button>
            <div className="joinrow"><input placeholder="Invite code" value={code} maxLength={6} onChange={e => setCode(e.target.value.toUpperCase())} /><button onClick={() => code.length === 6 && router.push(`/join/${code}`)}>Join</button></div>
          </div>
          <div className="panel">
            <h2>{me.name}{me.isGuest && <span className="badge">guest</span>}</h2>
            {!me.isGuest && <p className="hint">{me.games} games · {me.wins} wins</p>}
            <h3>Your games <button type="button" className="link" data-testid="home-refresh" disabled={refreshing} onClick={loadLists} style={{ fontSize: 13, fontWeight: 600, marginLeft: 8 }}>{refreshing ? "Refreshing…" : "↻ Refresh"}</button></h3>
            {mine.length === 0 && <p className="hint">None yet.</p>}
            {mine.map(g => (
              <div key={g.code} className="row-wrap" data-testid="mine-row" onKeyDown={e => { if (e.key === 'Delete') { e.preventDefault(); removeMine(g.code); } }}>
                <a className="row-link" href={`/room/${g.code}`}><b>{g.code}</b> {g.status} · {g.players.join(', ')}</a>
                <button type="button" className="row-x" data-testid={`mine-remove-${g.code}`} aria-label={`Remove game ${g.code} from your games`} title="Remove from your list (you can rejoin via its link)"
                  onClick={e => { e.preventDefault(); e.stopPropagation(); removeMine(g.code); }}>✕</button>
              </div>
            ))}
            <h3>Public games</h3>
            {pubs.length === 0 && <p className="hint">No open public games.</p>}
            {pubs.map(g => <a key={g.code} className="row-link" href={`/join/${g.code}`}><b>{g.host}</b> {g.players}/{g.maxPlayers} · {g.scenarioName ?? 'Base game'} · {g.vpTarget} VP</a>)}
            <button className="link" onClick={async () => { await api('/api/logout', {}); refresh(); }}>Sign out</button>
          </div>
        </div>
      )}
      <Disclaimer variant="footer" />
    </div>
  );
}

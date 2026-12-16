'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, useMe } from '@/lib/api';
import AuthForm from './Auth';
import ScenarioPicker, { scenarioVp } from './ScenarioPicker';
import type { ScenarioId } from '@/engine';

export default function Home() {
  const { me, loaded, refresh } = useMe();
  const router = useRouter();
  const [maxPlayers, setMax] = useState(4); const [vp, setVp] = useState(10); const [timer, setTimer] = useState(0); const [pub, setPub] = useState(false); const [bots, setBots] = useState(0); const [botLevel, setBotLevel] = useState('smart'); const [scenario, setScenario] = useState<ScenarioId>('base');
  const [mine, setMine] = useState<any[]>([]); const [pubs, setPubs] = useState<any[]>([]); const [code, setCode] = useState('');
  useEffect(() => {
    const load = async () => { setPubs((await api('/api/rooms/public')).rooms ?? []); setMine((await api('/api/rooms/mine')).rooms ?? []); };
    load(); const t = setInterval(load, 4000); return () => clearInterval(t);
  }, [me]);
  const create = async () => {
    const r = await api('/api/rooms', { scenario, maxPlayers, vpTarget: vp, turnTimer: timer, isPublic: pub, bots: Math.min(bots, maxPlayers - 1), botLevel });
    if (r.code) router.push(`/room/${r.code}`);
  };
  return (
    <div className="home">
      <div className="hero">
        <div className="logo">PIONEERS</div>
        <div className="tag">Settle the island with friends. Share a link, play in your browser.</div>
      </div>
      {!loaded ? null : !me ? <AuthForm onDone={refresh} /> : (
        <div className="homegrid">
          <div className="panel">
            <h2>New game</h2>
            <div className="sl">Game</div>
            <ScenarioPicker value={scenario} onChange={setScenario} />
            <label>Players <span className="seg">{[3, 4].map(n => <button key={n} className={maxPlayers === n ? 'tab on' : 'tab'} onClick={() => setMax(n)}>{n}</button>)}</span></label>
            {scenario === 'base'
              ? <label>Victory points <span className="seg">{[8, 10, 12].map(n => <button key={n} className={vp === n ? 'tab on' : 'tab'} onClick={() => setVp(n)}>{n}</button>)}</span></label>
              : <label>Victory points <b data-testid="scenario-vp">{scenarioVp(scenario)} (set by scenario)</b></label>}
            <label>Turn timer <span className="seg">{[[0, 'Off'], [60, '60s'], [120, '2m']].map(([n, l]) => <button key={n} className={timer === n ? 'tab on' : 'tab'} onClick={() => setTimer(n as number)}>{l}</button>)}</span></label>
            <label>Bots <span className="seg">{[0, 1, 2, 3].map(n => <button key={n} data-testid={`bots-${n}`} disabled={n > maxPlayers - 1} className={bots === n ? 'tab on' : 'tab'} onClick={() => setBots(n)}>{n}</button>)}</span></label>
            {bots > 0 && <label>Bot level <span className="seg">{['random', 'greedy', 'smart'].map(l => <button key={l} className={botLevel === l ? 'tab on' : 'tab'} onClick={() => setBotLevel(l)}>{l}</button>)}</span></label>}
            <label className="chk"><input type="checkbox" checked={pub} onChange={e => setPub(e.target.checked)} /> Public (listed in lobby)</label>
            <button className="cta" data-testid="create-game" onClick={create}>Create game</button>
            <div className="joinrow"><input placeholder="Invite code" value={code} maxLength={6} onChange={e => setCode(e.target.value.toUpperCase())} /><button onClick={() => code.length === 6 && router.push(`/join/${code}`)}>Join</button></div>
          </div>
          <div className="panel">
            <h2>{me.name}{me.isGuest && <span className="badge">guest</span>}</h2>
            {!me.isGuest && <p className="hint">{me.games} games · {me.wins} wins</p>}
            <h3>Your games</h3>
            {mine.length === 0 && <p className="hint">None yet.</p>}
            {mine.map(g => <a key={g.code} className="row-link" href={`/room/${g.code}`}><b>{g.code}</b> {g.status} · {g.players.join(', ')}</a>)}
            <h3>Public games</h3>
            {pubs.length === 0 && <p className="hint">No open public games.</p>}
            {pubs.map(g => <a key={g.code} className="row-link" href={`/join/${g.code}`}><b>{g.host}</b> {g.players}/{g.maxPlayers} · {g.scenarioName ?? 'Base game'} · {g.vpTarget} VP</a>)}
            <button className="link" onClick={async () => { await api('/api/logout', {}); refresh(); }}>Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}

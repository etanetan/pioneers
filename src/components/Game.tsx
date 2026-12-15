'use client';
import { useMemo, useState } from 'react';
import {
  apply, newGame, legalRoad, legalSettlement, setupPlayer, publicVP, totalVP, tradeRatio, COSTS,
  RESOURCES, Action, GameState, Resource, Hand,
} from '@/engine';
import Board, { TERRAIN_COLOR } from './Board';

type Mode = null | 'road' | 'settlement' | 'city';
const total = (h: Partial<Hand>) => Object.values(h).reduce((a, b) => a + (b ?? 0), 0);
const afford = (h: Hand, c: Partial<Hand>) => RESOURCES.every(r => h[r] >= (c[r] ?? 0));

export default function Game() {
  const [s, setS] = useState<GameState | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [msg, setMsg] = useState('');
  const [n, setN] = useState(4);
  const [names, setNames] = useState(['Ada', 'Bo', 'Cy', 'Dee']);

  if (!s) {
    return (
      <div className="start card">
        <h1>Pioneers</h1>
        <p>Hot-seat island settling for 3–4 players.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          {[3, 4].map(k => <button key={k} className={n === k ? 'on' : ''} onClick={() => setN(k)}>{k} players</button>)}
        </div>
        <div style={{ margin: '12px 0' }}>
          {names.slice(0, n).map((nm, i) => <div key={i}><input value={nm} onChange={e => setNames(names.map((x, j) => (j === i ? e.target.value : x)))} /></div>)}
        </div>
        <button onClick={() => setS(newGame(Math.floor(Math.random() * 2 ** 31), names.slice(0, n).map((x, i) => x || `P${i + 1}`)))}>Start game</button>
      </div>
    );
  }
  return <Play s={s} setS={setS} mode={mode} setMode={setMode} msg={msg} setMsg={setMsg} />;
}

function Play({ s, setS, mode, setMode, msg, setMsg }: {
  s: GameState; setS: (s: GameState | null) => void; mode: Mode; setMode: (m: Mode) => void; msg: string; setMsg: (m: string) => void;
}) {
  const me = s.players[s.current];
  const act = (a: Action) => {
    const r = apply(s, a);
    if (!r.ok) { setMsg(r.error); return false; }
    setS(r.state); setMsg(''); return true;
  };
  const setup = s.phase === 'setup';
  const effMode: Mode = setup ? (s.setup.step === 'settlement' ? 'settlement' : 'road') : s.phase === 'roadBuilding' ? 'road' : mode;
  const sp = setup ? setupPlayer(s) : s.current;

  const vertexSpots = useMemo(() => {
    const out = new Set<number>();
    if (effMode === 'settlement' && (setup || s.phase === 'main')) s.board.vertices.forEach(v => legalSettlement(s, sp, v.id, !setup) && out.add(v.id));
    if (effMode === 'city' && s.phase === 'main') s.board.vertices.forEach(v => s.buildings[v.id]?.owner === sp && s.buildings[v.id]!.kind === 'settlement' && out.add(v.id));
    return out;
  }, [s, effMode, setup, sp]);
  const edgeSpots = useMemo(() => {
    const out = new Set<number>();
    if (effMode !== 'road') return out;
    if (setup) s.board.edges.forEach(e => (e.a === s.setup.lastVertex || e.b === s.setup.lastVertex) && s.roads[e.id] === null && out.add(e.id));
    else if (s.phase === 'main' || s.phase === 'roadBuilding') s.board.edges.forEach(e => legalRoad(s, sp, e.id) && out.add(e.id));
    return out;
  }, [s, effMode, setup, sp]);
  const hexSpots = useMemo(() => new Set(s.phase === 'robber' ? s.board.hexes.filter(h => h.id !== s.robber).map(h => h.id) : []), [s]);

  const [victimFor, setVictimFor] = useState<number | null>(null);
  const victimsOf = (hex: number) => {
    const set = new Set<number>();
    s.board.hexes[hex].vertices.forEach(v => { const b = s.buildings[v]; if (b && b.owner !== s.current && total(s.players[b.owner].hand) > 0) set.add(b.owner); });
    return [...set];
  };

  const onHex = (h: number) => {
    const v = victimsOf(h);
    if (v.length > 1) setVictimFor(h);
    else act({ type: 'moveRobber', hex: h, victim: v[0] });
  };
  const onVertex = (v: number) => {
    if (effMode === 'city') { if (act({ type: 'buildCity', vertex: v })) setMode(null); }
    else if (act({ type: 'placeSettlement', vertex: v })) setMode(null);
  };
  const onEdge = (e: number) => { if (act({ type: 'placeRoad', edge: e })) setMode(null); };

  const prompt = (() => {
    if (s.phase === 'over') return `🏆 ${s.players[s.winner!].name} wins!`;
    if (setup) return `${s.players[sp].name}: place a ${s.setup.step}`;
    if (s.phase === 'roll') return `${me.name}: roll the dice`;
    if (s.phase === 'discard') return 'Players with >7 cards must discard';
    if (s.phase === 'robber') return `${me.name}: move the robber (click a hex)`;
    if (s.phase === 'roadBuilding') return `${me.name}: place ${s.freeRoads} free road(s)`;
    return `${me.name}'s turn`;
  })();

  const canBuild = s.phase === 'main';
  return (
    <div className="app">
      <div className="main">
        <div className="card row" style={{ justifyContent: 'space-between' }}>
          <b>{prompt}</b>
          <span className="msg">{msg}</span>
          <button onClick={() => { if (confirm('Quit to menu?')) setS(null); }}>Quit</button>
        </div>
        <div className="boardwrap">
          <Board s={s} vertexSpots={vertexSpots} edgeSpots={edgeSpots} hexSpots={hexSpots} onVertex={onVertex} onEdge={onEdge} onHex={onHex} />
        </div>
        {s.phase === 'discard' ? <Discard s={s} act={act} /> : (
          <div className="card">
            <div className="hand">
              {RESOURCES.map(r => <div key={r} className="res" style={{ background: TERRAIN_COLOR[r] }}>{r}<b>{me.hand[r]}</b></div>)}
              <div className="res" style={{ background: '#cbd5e0' }}>dev cards<b>{Object.values(me.dev).reduce((a, b) => a + b, 0) + Object.values(me.newDev).reduce((a, b) => a + b, 0)}</b></div>
            </div>
            <div style={{ fontSize: 12, margin: '4px 0', color: '#aab' }}>
              Hot-seat: hand shown is {me.name}'s — pass the device each turn. Hidden VP cards: {me.dev.victoryPoint + me.newDev.victoryPoint}.
            </div>
          </div>
        )}
      </div>
      <div className="side">
        <div className="card">
          {s.players.map(p => (
            <div key={p.id} className={'pl' + (p.id === s.current ? ' cur' : '')} style={{ borderColor: p.color }}>
              <span>{p.name} {s.longestRoad.holder === p.id && '🛣️'}{s.largestArmy.holder === p.id && '⚔️'}</span>
              <span>{publicVP(s, p.id)} VP · {total(p.hand)} cards · {p.knightsPlayed}⚔</span>
            </div>
          ))}
        </div>
        <div className="card">
          <div className="row">
            <button disabled={s.phase !== 'roll'} onClick={() => act({ type: 'roll' })}>🎲 Roll</button>
            <b style={{ fontSize: 20 }}>{s.dice ? `${s.dice[0]} + ${s.dice[1]} = ${s.dice[0] + s.dice[1]}` : '–'}</b>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <button className={mode === 'road' ? 'on' : ''} disabled={!canBuild || !afford(me.hand, COSTS.road)} onClick={() => setMode(mode === 'road' ? null : 'road')}>Road</button>
            <button className={mode === 'settlement' ? 'on' : ''} disabled={!canBuild || !afford(me.hand, COSTS.settlement)} onClick={() => setMode(mode === 'settlement' ? null : 'settlement')}>Settlement</button>
            <button className={mode === 'city' ? 'on' : ''} disabled={!canBuild || !afford(me.hand, COSTS.city)} onClick={() => setMode(mode === 'city' ? null : 'city')}>City</button>
            <button disabled={!canBuild || !afford(me.hand, COSTS.dev)} onClick={() => act({ type: 'buyDev' })}>Buy dev ({s.devDeck.length})</button>
          </div>
          <div style={{ fontSize: 11, color: '#99a', marginTop: 4 }}>Road: brick+lumber · Settlement: +wool+grain · City: 3 ore+2 grain · Dev: ore+wool+grain</div>
          <div className="row" style={{ marginTop: 8 }}>
            <button disabled={s.phase !== 'main'} onClick={() => { setMode(null); act({ type: 'endTurn' }); }}>End turn</button>
          </div>
        </div>
        {(s.phase === 'main' || s.phase === 'roll') && <DevPanel s={s} act={act} />}
        {s.phase === 'main' && <Trade s={s} act={act} />}
        {victimFor !== null && (
          <div className="card">Steal from:
            <div className="row">{victimsOf(victimFor).map(v => <button key={v} onClick={() => { act({ type: 'moveRobber', hex: victimFor, victim: v }); setVictimFor(null); }}>{s.players[v].name}</button>)}</div>
          </div>
        )}
        <div className="card log">{[...s.log].reverse().slice(0, 40).map((l, i) => <div key={i}>{l}</div>)}</div>
      </div>
    </div>
  );
}

function DevPanel({ s, act }: { s: GameState; act: (a: Action) => boolean }) {
  const me = s.players[s.current];
  const [yop, setYop] = useState<[Resource, Resource]>(['ore', 'grain']);
  const [mono, setMono] = useState<Resource>('ore');
  const d = me.dev;
  const ok = !s.devPlayedThisTurn;
  return (
    <div className="card">
      <b>Dev cards</b> <span style={{ fontSize: 12, color: '#99a' }}>(new: {Object.values(me.newDev).reduce((a, b) => a + b, 0)}, playable next turn)</span>
      <div className="row" style={{ marginTop: 6 }}>
        <button disabled={!ok || d.knight < 1} onClick={() => act({ type: 'playKnight' })}>Knight ×{d.knight}</button>
        <button disabled={!ok || d.roadBuilding < 1 || s.phase !== 'main'} onClick={() => act({ type: 'playRoadBuilding' })}>Road bldg ×{d.roadBuilding}</button>
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <button disabled={!ok || d.yearOfPlenty < 1 || s.phase !== 'main'} onClick={() => act({ type: 'playYearOfPlenty', a: yop[0], b: yop[1] })}>Plenty ×{d.yearOfPlenty}</button>
        {[0, 1].map(i => <select key={i} value={yop[i]} onChange={e => setYop(i ? [yop[0], e.target.value as Resource] : [e.target.value as Resource, yop[1]])}>{RESOURCES.map(r => <option key={r}>{r}</option>)}</select>)}
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <button disabled={!ok || d.monopoly < 1 || s.phase !== 'main'} onClick={() => act({ type: 'playMonopoly', resource: mono })}>Monopoly ×{d.monopoly}</button>
        <select value={mono} onChange={e => setMono(e.target.value as Resource)}>{RESOURCES.map(r => <option key={r}>{r}</option>)}</select>
      </div>
    </div>
  );
}

function Trade({ s, act }: { s: GameState; act: (a: Action) => boolean }) {
  const me = s.players[s.current];
  const [give, setGive] = useState<Resource>('brick');
  const [get, setGet] = useState<Resource>('ore');
  const [who, setWho] = useState<number>((s.current + 1) % s.players.length);
  const [pg, setPg] = useState<Partial<Hand>>({});
  const [pt, setPt] = useState<Partial<Hand>>({});
  const bump = (st: Partial<Hand>, set: (h: Partial<Hand>) => void, r: Resource, d: number) => set({ ...st, [r]: Math.max(0, (st[r] ?? 0) + d) });
  const target = who === s.current ? (s.current + 1) % s.players.length : who;
  return (
    <div className="card">
      <b>Bank / port</b>
      <div className="row" style={{ margin: '6px 0' }}>
        <select value={give} onChange={e => setGive(e.target.value as Resource)}>{RESOURCES.map(r => <option key={r}>{r}</option>)}</select>→
        <select value={get} onChange={e => setGet(e.target.value as Resource)}>{RESOURCES.map(r => <option key={r}>{r}</option>)}</select>
        <button onClick={() => act({ type: 'bankTrade', give, get })}>{tradeRatio(s, s.current, give)}:1</button>
      </div>
      <b>Trade with player</b>
      <div className="row" style={{ margin: '6px 0' }}>
        <select value={target} onChange={e => setWho(Number(e.target.value))}>{s.players.filter(p => p.id !== s.current).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </div>
      {(['Give', 'Get'] as const).map(k => {
        const st = k === 'Give' ? pg : pt, set = k === 'Give' ? setPg : setPt;
        return (
          <div key={k} className="row" style={{ fontSize: 12, marginBottom: 4 }}>{k}:
            {RESOURCES.map(r => (
              <span key={r}><button style={{ padding: '0 6px' }} onClick={() => bump(st, set, r, -1)}>−</button> {r.slice(0, 2)} {st[r] ?? 0} <button style={{ padding: '0 6px' }} onClick={() => bump(st, set, r, 1)}>+</button></span>
            ))}
          </div>
        );
      })}
      <button onClick={() => { if (confirm(`${s.players[target].name}, accept this trade?`) && act({ type: 'playerTrade', with: target, give: pg, get: pt })) { setPg({}); setPt({}); } }}>Offer trade</button>
    </div>
  );
}

function Discard({ s, act }: { s: GameState; act: (a: Action) => boolean }) {
  const pending = Object.keys(s.discards).map(Number);
  const p = pending[0]; const owe = s.discards[p];
  const [sel, setSel] = useState<Partial<Hand>>({});
  const pl = s.players[p];
  const chosen = total(sel);
  return (
    <div className="card">
      <b>{pl.name} must discard {owe}</b> ({chosen}/{owe})
      <div className="hand" style={{ marginTop: 6 }}>
        {RESOURCES.map(r => (
          <div key={r} className="res" style={{ background: TERRAIN_COLOR[r] }}>{r}<b>{pl.hand[r]} → −{sel[r] ?? 0}</b>
            <button style={{ padding: '0 6px' }} onClick={() => setSel({ ...sel, [r]: Math.max(0, (sel[r] ?? 0) - 1) })}>−</button>
            <button style={{ padding: '0 6px' }} disabled={(sel[r] ?? 0) >= pl.hand[r] || chosen >= owe} onClick={() => setSel({ ...sel, [r]: (sel[r] ?? 0) + 1 })}>+</button>
          </div>
        ))}
        <button disabled={chosen !== owe} onClick={() => { if (act({ type: 'discard', player: p, cards: sel })) setSel({}); }}>Discard</button>
      </div>
    </div>
  );
}

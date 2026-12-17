'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { COMMODITIES, COSTS, longestRoadLength, RESOURCES, SCENARIOS, ckBankRatio, goldDue, knightReach, legalPortEdges, legalRoad, legalSetupRoad, legalSetupSettlement, legalSetupShip, legalShip, legalSettlement, pirateHexes, portsPlayer, recruitSpots, robberHexes, setupPlayer, setupRound, shipMoveOptions, tradeRatio } from '@/engine';
import type { Action, Card as CardKind, Cards, ClientState, GameState, Hand, ProgressCard, Resource } from '@/engine';
import type { RoomView } from '@/lib/api';
import Board, { RES_ICON, RES_NAME, TERRAIN_COLOR, TERRAIN_DARK, TerrainArt, boardViewBox } from './Board';
import PanZoom from './PanZoom';
import { RulesSheet, SC_ICON, ScenarioHud } from './ScenarioPanels';
import { CardFlow, CkDiscardModal, CkHud, CkSheet, EventDie, RespondModal, ckPlayerBits, respondWaiting } from './CkPanels';
import { BOARD_CARDS, CARD_INFO, NO_ARG_CARDS, ckPickText, ckSpots, ckTap } from '@/lib/ckui';
import type { CkPick } from '@/lib/ckui';
import { buildBlockReason } from '@/lib/buildhint';
import { chatFromOthers, unreadChat } from '@/lib/chat';
import { handDensity } from '@/lib/handfit';
import { endTurnWarning, isWideMap, lineStatus, nextHint } from '@/lib/sfui';
import Winner from './Winner';
import Disclaimer from './Disclaimer';
import GameFx, { useDiceShuffle } from './Fx';
import Hud from './Hud';

type Mode = null | 'road' | 'ship' | 'settlement' | 'city' | 'moveShip';
type Victim = { hex: number; kind: 'robber' | 'pirate'; via?: number };
const sum = (h: Partial<Cards>) => Object.values(h).reduce((a, b) => a + (b ?? 0), 0);
const afford = (h: Hand, c: Partial<Hand>) => RESOURCES.every(r => h[r] >= (c[r] ?? 0));
/** Card kinds in play: resources, plus commodities in Cities & Knights. */
const kindsOf = (s: ClientState): CardKind[] => (s.ck ? [...RESOURCES, ...COMMODITIES] : RESOURCES);
/** The viewer's resources + commodities as one hand. */
const allCards = (p: ClientState['players'][number]): Cards => ({ brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0, paper: 0, cloth: 0, coin: 0, ...(p.hand ?? {}), ...(p.comm ?? {}) });
const DEV_LABEL: Record<string, string> = { knight: 'Knight', victoryPoint: 'Victory Point', roadBuilding: 'Road Building', yearOfPlenty: 'Year of Plenty', monopoly: 'Monopoly' };
const DEV_ICON: Record<string, string> = { knight: '⚔️', victoryPoint: '🏆', roadBuilding: '🛤️', yearOfPlenty: '🎁', monopoly: '💰' };
const DICE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

interface Props { room: RoomView; send: (m: object) => void; act: (a: Action) => void; error: string; connected: boolean }

export default function GameView({ room, send, act, error, connected }: Props) {
  const s = room.game!;
  const me = room.mySeat;
  const mine = me !== null ? s.players[me] : null;
  const [mode, setMode] = useState<Mode>(null);
  const [panel, setPanel] = useState<null | 'trade' | 'counter'>(null);
  const [tradeGive, setTradeGive] = useState<CardKind | null>(null);
  const openTrade = (r?: CardKind) => { setTradeGive(r ?? null); setPanel('trade'); };
  const closeTrade = () => { setPanel(null); setTradeGive(null); };
  const [victim, setVictim] = useState<Victim | null>(null);
  const [devPick, setDevPick] = useState<null | 'yearOfPlenty' | 'monopoly'>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [placeKind, setPlaceKind] = useState<'road' | 'ship'>('road');
  const [selShip, setSelShip] = useState<number | null>(null);
  const [choose, setChoose] = useState<{ x: number; y: number; ids: number[] } | null>(null);
  const [rotDismissed, setRotDismissed] = useState(false);
  // Cities & Knights UI state: an active board pick, the sheet tab, a card needing arguments, the knight selected on the board
  const [ckPick, setCkPick] = useState<CkPick | null>(null);
  const [ckTab, setCkTab] = useState<null | 'knights' | 'city' | 'cards'>(null);
  const [flow, setFlow] = useState<ProgressCard | null>(null);
  const [selKnight, setSelKnight] = useState<number | null>(null);
  const ck = s.ck;
  const g = s as unknown as GameState; // engine helpers only read board/buildings/roads/sf/phase/bank/robber — all present in the client view
  const sc = s.scenario !== 'base';
  const setup = s.phase === 'setup';
  const setupCity = setup && !!s.ck && setupRound(g) === 1; // C&K round 2 places a city
  const bp = s.phase === 'main' || s.phase === 'sbp'; // phases in which builds are placed (5-6 players: Special Building Phase)
  const portsPhase = s.phase === 'ports';
  const setupP = s.players.length ? setupPlayer(g) : 0;
  const portsP = portsPhase ? portsPlayer(g) : 0;
  const actor = portsPhase ? portsP : setup ? setupP : s.current;
  const myTurn = me !== null && actor === me;
  const sp = actor;

  const [sheet, setSheet] = useState<null | 'chat' | 'log'>(null);
  // unread dot = new CHAT messages from other players only (never game-log lines); clears while the chat sheet is open
  const [seen, setSeen] = useState(() => chatFromOthers(room.chat, me));
  useEffect(() => { if (sheet === 'chat') setSeen(chatFromOthers(room.chat, me)); }, [sheet, room.chat, me]);
  const unread = unreadChat(room.chat, me, seen);

  // reset local mode whenever phase/turn changes
  useEffect(() => { setMode(null); setSelShip(null); setChoose(null); setPlaceKind('road'); setCkPick(null); setFlow(null); }, [s.turn, s.phase, s.setup.index, s.setup.step, s.sf.portTurn]);
  useEffect(() => { setChoose(null); }, [mode, placeKind, selShip]);

  // roads vs ships: during setup / Road Building the player picks which piece to place (default road; ship if no road fits)
  const freePlacing = myTurn && ((setup && s.setup.step === 'road') || s.phase === 'roadBuilding');
  const roadOk = useMemo(() => !freePlacing ? false : s.board.edges.some(e => setup ? legalSetupRoad(g, e.id) : legalRoad(s, sp, e.id)), [s, freePlacing, setup, sp]);
  const shipOk = useMemo(() => !freePlacing || !sc ? false : s.board.edges.some(e => setup ? legalSetupShip(g, e.id) : legalShip(g, sp, e.id)), [s, freePlacing, setup, sp, sc]);
  const freeKind: 'road' | 'ship' = placeKind === 'ship' && shipOk ? 'ship' : !roadOk && shipOk ? 'ship' : 'road';
  const effMode: Mode = !myTurn ? null : setup ? (s.setup.step === 'settlement' ? 'settlement' : freeKind) : s.phase === 'roadBuilding' ? freeKind : bp ? mode : null;

  const moveOpts = useMemo(() => myTurn && s.phase === 'main' && sc ? shipMoveOptions(g, sp) : [], [s, myTurn, sp, sc]);
  const movableShips = useMemo(() => new Set(effMode === 'moveShip' ? moveOpts.map(o => o.from) : []), [moveOpts, effMode]);

  const vertexSpots = useMemo(() => {
    const out = new Set<number>();
    if (!myTurn) return out;
    if (effMode === 'settlement' && setup) s.board.vertices.forEach(v => legalSetupSettlement(g, sp, v.id) && out.add(v.id));
    else if (effMode === 'settlement' && bp) s.board.vertices.forEach(v => legalSettlement(s, sp, v.id, true) && out.add(v.id));
    if (effMode === 'city' && bp) s.board.vertices.forEach(v => s.buildings[v.id]?.owner === sp && s.buildings[v.id]!.kind === 'settlement' && out.add(v.id));
    return out;
  }, [s, effMode, setup, sp, myTurn]);
  const edgeSpots = useMemo(() => {
    const out = new Set<number>();
    if (!myTurn || effMode !== 'road') return out;
    if (setup) s.board.edges.forEach(e => legalSetupRoad(g, e.id) && out.add(e.id));
    else if (bp || s.phase === 'roadBuilding') s.board.edges.forEach(e => legalRoad(s, sp, e.id) && out.add(e.id));
    return out;
  }, [s, effMode, setup, sp, myTurn]);
  const shipSpots = useMemo(() => {
    const out = new Set<number>();
    if (!myTurn) return out;
    if (effMode === 'ship') s.board.edges.forEach(e => (setup ? legalSetupShip(g, e.id) : legalShip(g, sp, e.id)) && out.add(e.id));
    else if (effMode === 'moveShip' && selShip !== null) moveOpts.find(o => o.from === selShip)?.to.forEach(e => out.add(e));
    return out;
  }, [s, effMode, setup, sp, myTurn, selShip, moveOpts]);
  const portSpots = useMemo(() => {
    const out = new Set<number>();
    if (myTurn && portsPhase) for (const e of legalPortEdges(g)) out.add(e);
    return out;
  }, [s, myTurn, portsPhase]);
  // robber phase: one target set — land hexes move the robber, sea hexes move the pirate
  const robberFree = s.robber < 0; // Pirate Islands: no robber; a 7 steals from a player instead
  const hexSpots = useMemo(() => {
    const out = new Set<number>();
    if (!myTurn || s.phase !== 'robber' || robberFree) return out;
    robberHexes(g).forEach(h => out.add(h)); pirateHexes(g).forEach(h => h !== null && out.add(h));
    return out;
  }, [s, myTurn, robberFree]);

  const cardsOf = (p: number) => s.players[p].handCount;
  // ---- Cities & Knights: board picks (knights, walls, metropolis, board-target cards) and forced decisions (displaced knight, treason)
  const q0 = ck?.queue[0];
  const iDisplace = !!ck && me !== null && s.phase === 'displace' && ck.displaced?.player === me;
  const iRespondBoard = !!ck && me !== null && s.phase === 'respond' && q0?.player === me && (q0.kind === 'treason' || q0.kind === 'treasonPlace');
  const ckS = useMemo(() => (ck && myTurn && bp && ckPick ? ckSpots(g, me!, ckPick) : null), [s, ckPick, myTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  const ckForced = useMemo(() => {
    const v = new Set<number>(); let ghost = false;
    if (!ck || me === null) return { v, ghost };
    if (iDisplace) { knightReach(g, me, ck.displaced!.from).empty.forEach(x => v.add(x)); ghost = true; }
    if (iRespondBoard && q0!.kind === 'treason') ck.knights.forEach(k => { if (k.owner === me) v.add(k.vertex); });
    if (iRespondBoard && q0!.kind === 'treasonPlace') { recruitSpots(g, me).forEach(x => v.add(x)); ghost = true; }
    return { v, ghost };
  }, [s, iDisplace, iRespondBoard]); // eslint-disable-line react-hooks/exhaustive-deps
  const vertexAll = useMemo(() => (ckS || ckForced.v.size ? new Set([...vertexSpots, ...(ckS?.vertex ?? []), ...ckForced.v]) : vertexSpots), [vertexSpots, ckS, ckForced]);
  const edgeAll = useMemo(() => (ckS?.edge.size ? new Set([...edgeSpots, ...ckS.edge]) : edgeSpots), [edgeSpots, ckS]);
  const hexAll = useMemo(() => (ckS?.hex.size ? new Set([...hexSpots, ...ckS.hex]) : hexSpots), [hexSpots, ckS]);
  const ghostKnight = !!(ckS?.ghostKnight || ckForced.ghost);
  const robberVictims = (hex: number) => {
    const set = new Set<number>();
    s.board.hexes[hex].vertices.forEach(v => { const b = s.buildings[v]; if (b && b.owner !== s.current && cardsOf(b.owner) > 0) set.add(b.owner); });
    return [...set];
  };
  const pirateVictims = (hex: number) => {
    const set = new Set<number>();
    s.board.edges.forEach(e => { const o = s.sf.ships[e.id]; if (e.hexes.includes(hex) && o !== null && o !== s.current && (cardsOf(o) > 0 || (s.sf.cloth?.held[o] ?? 0) > 0)) set.add(o); });
    return [...set];
  };
  const onHex = (h: number) => {
    if (ckPick && ckS?.hex.has(h)) {
      const r = ckTap(g, me!, ckPick, { h });
      if (r.victimHex) {
        const seaHex = s.board.hexes[h].terrain === 'sea'; // combo: a sea hex chases the pirate
        const vs = seaHex ? pirateVictims(h) : robberVictims(h);
        if (vs.length > 1) setVictim({ hex: h, kind: seaHex ? 'pirate' : 'robber', via: r.victimHex.from });
        else act({ type: seaHex ? 'chasePirate' : 'chaseRobber', from: r.victimHex.from!, hex: h, victim: vs[0] });
        setCkPick(null); return;
      }
      if (r.act) act(r.act); setCkPick(r.pick ?? null); return;
    }
    const sea = s.board.hexes[h].terrain === 'sea';
    const v = sea ? pirateVictims(h) : robberVictims(h);
    const cloth = sea && s.scenario === 'cloth' && v.some(x => (s.sf.cloth?.held[x] ?? 0) > 0);
    if (v.length > 1 || cloth) setVictim({ hex: h, kind: sea ? 'pirate' : 'robber' });
    else act(sea ? { type: 'movePirate', hex: h, victim: v[0] } : { type: 'moveRobber', hex: h, victim: v[0] });
  };
  const onVertex = (v: number) => {
    if (iDisplace) { act({ type: 'moveDisplaced', to: v }); return; }
    if (iRespondBoard) { act({ type: 'ckRespond', vertex: v }); return; }
    if (ckPick && ckS?.vertex.has(v)) { const r = ckTap(g, me!, ckPick, { v }); if (r.act) act(r.act); setCkPick(r.pick ?? null); setSelKnight(null); return; }
    act(effMode === 'city' ? { type: 'buildCity', vertex: v } : { type: 'placeSettlement', vertex: v }); setMode(null);
  };
  const onEdge = (e: number) => {
    if (ckPick && ckS?.edge.has(e)) { const r = ckTap(g, me!, ckPick, { e }); if (r.act) act(r.act); setCkPick(r.pick ?? null); return; }
    act({ type: 'placeRoad', edge: e }); if (bp) setMode(null);
  };
  const onKnight = (v: number) => {
    const k = ck?.knights.find(x => x.vertex === v);
    if (!k || k.owner !== me || ckPick) return;
    setSelKnight(v); setCkTab('knights');
  };
  const playCard = (card: ProgressCard) => {
    setCkTab(null);
    if (NO_ARG_CARDS.includes(card)) act({ type: 'playProgress', card });
    else if (BOARD_CARDS.includes(card)) setCkPick({ kind: 'card', card });
    else setFlow(card);
  };
  const onShipSpot = (e: number) => {
    if (effMode === 'moveShip' && selShip !== null) { act({ type: 'moveShip', from: selShip, to: e }); setSelShip(null); setMode(null); return; }
    act({ type: 'placeShip', edge: e }); if (bp) setMode(null);
  };
  const onShipPick = (e: number) => setSelShip(selShip === e ? null : e);
  const onPortSpot = (e: number) => act({ type: 'placePort', edge: e });
  const resolveChoice = (id: number) => { setChoose(null); if (portSpots.has(id)) onPortSpot(id); else if (shipSpots.has(id)) onShipSpot(id); else if (movableShips.has(id)) onShipPick(id); else onEdge(id); };
  const vbox = useMemo(() => boardViewBox(s.board, s.scenario === 'base'), [s.board, s.scenario]);
  const aspect = vbox.w / vbox.h;
  const portraitPhone = typeof window !== 'undefined' && window.matchMedia('(max-width: 820px) and (orientation: portrait)').matches;

  const myColor = mine?.color ?? '#fff';
  const hand = mine?.hand;
  const canBuild = myTurn && bp && !!hand;
  // which build buttons have anywhere to build (disable the rest — no dead-end tap)
  const [buildNote, setBuildNote] = useState('');
  useEffect(() => { if (!buildNote) return; const t = setTimeout(() => setBuildNote(''), 2600); return () => clearTimeout(t); }, [buildNote]);
  const spotOk = useMemo(() => {
    const none = { road: false, ship: false, settlement: false, city: false };
    if (!myTurn || !bp) return none;
    return {
      road: s.board.edges.some(e => legalRoad(s, sp, e.id)),
      ship: !!sc && s.board.edges.some(e => legalShip(g, sp, e.id)),
      settlement: s.board.vertices.some(v => legalSettlement(s, sp, v.id, true)),
      city: s.buildings.some(b => b && b.owner === sp && b.kind === 'settlement'),
    };
  }, [s, myTurn, bp, sp, sc]);
  const iOweDiscard = me !== null && s.phase === 'discard' && !!s.discards[me];
  const iOweGold = me !== null && s.phase === 'gold' && (s.sf.gold[me] ?? 0) > 0 && goldDue(g, me) > 0;
  const goldWaiting = Object.keys(s.sf.gold).map(Number).filter(p => goldDue(g, p) > 0);

  const prompt = (() => {
    const nm = (i: number) => s.players[i].name;
    if (s.phase === 'over') return `🏆 ${nm(s.winner!)} wins!`;
    if (ckPick) return ckPickText(ckPick);
    if (ck && s.phase === 'displace' && ck.displaced) return ck.displaced.player === me ? 'Your knight was displaced — tap where it goes' : `${nm(ck.displaced.player)} is moving a displaced knight…`;
    if (ck && s.phase === 'respond' && q0) {
      if (q0.player !== me) return respondWaiting(s) ?? 'Waiting…';
      return ({ draw: 'Choose a deck to draw from', discardCard: `Discard down to ${4} progress cards`, harbor: 'Give a commodity', wedding: 'Give cards (wedding)', treason: 'Tap a knight to remove',
        treasonPlace: 'Place your free knight', guild: 'Take cards (Guild Dues)', spy: 'Take a progress card' } as Record<string, string>)[q0.kind];
    }
    if (portsPhase) return myTurn
      ? `Place a port — ${s.sf.portPool.length} port tile${s.sf.portPool.length === 1 ? '' : 's'} left to draw`
      : `${nm(portsP)} is placing a port…`;
    if (setup) return myTurn
      ? (s.setup.step === 'settlement' ? (setupCity ? 'Place your city' : 'Place your settlement') : sc ? 'Place a road or a ship next to it' : 'Place your road')
      : `${nm(sp)} is placing a ${s.setup.step === 'settlement' ? (setupCity ? 'city' : 'settlement') : sc ? 'road or ship' : 'road'}…`;
    if (s.pp && s.phase === 'main') return s.pp.part === 2
      ? (myTurn ? 'Player 2: build, bank-trade or end' : `${nm(s.current)} is player 2 — building…`)
      : (myTurn ? 'You are player 1 — your turn' : `${nm(s.current)}'s turn (player 1)`);
    if (s.phase === 'sbp') return myTurn ? 'Special Building Phase — build or skip' : `${nm(s.current)} may build (Special Building Phase)`;
    if (s.phase === 'roll') return myTurn ? 'Your turn — roll the dice' : `${nm(s.current)} is rolling…`;
    if (s.phase === 'discard') return iOweDiscard ? `Discard ${s.discards[me!]} cards` : `Waiting for discards (${Object.keys(s.discards).map(i => nm(Number(i))).join(', ')})`;
    if (s.phase === 'gold') return iOweGold ? `🪙 Gold! Pick ${goldDue(g, me!)} resource${goldDue(g, me!) > 1 ? 's' : ''}` : `Waiting for gold picks (${goldWaiting.map(nm).join(', ') || '…'})`;
    if (s.phase === 'robber') return robberFree
      ? (myTurn ? 'Rolled a 7 — steal a card from a player' : `${nm(s.current)} is stealing…`)
      : myTurn ? (s.sf.pirateInPlay ? 'Move the robber (land) or the pirate (sea)' : 'Move the robber — pick a hex') : `${nm(s.current)} is moving the robber…`;
    if (s.phase === 'roadBuilding') return myTurn ? `Place ${s.freeRoads} free ${sc ? 'road/ship' : 'road'}(s)` : `${nm(s.current)} is placing roads…`;
    if (effMode === 'moveShip') return selShip === null ? 'Pick one of your glowing ships to move' : 'Pick where the ship goes';
    return myTurn ? 'Your turn' : `${nm(s.current)}'s turn`;
  })();

  const mustAct = me !== null && s.phase !== 'over' && (iOweDiscard || iOweGold || (myTurn && (setup || portsPhase || s.phase === 'robber' || s.phase === 'roadBuilding')) || (!!ck && ((s.phase === 'respond' && q0?.player === me) || (s.phase === 'displace' && ck.displaced?.player === me))));
  const chipLabel = (() => {
    if (s.phase === 'over') return '';
    if (s.phase === 'discard') return iOweDiscard ? 'Discarding' : 'Waiting';
    if (setup) return `Placing ${s.setup.step === 'settlement' ? (setupCity ? 'City' : 'Settlement') : 'Road'}`;
    if (s.phase === 'roll') return myTurn ? 'Your Turn' : 'Rolling';
    if (s.phase === 'robber') return 'Moving Robber';
    if (s.phase === 'roadBuilding') return 'Placing Road';
    if (s.phase === 'gold') return 'Picking Gold';
    if (s.phase === 'sbp') return 'Special Build';
    if (s.phase === 'respond') return 'Responding';
    if (s.phase === 'displace') return 'Moving Knight';
    return myTurn ? 'Your Turn' : 'Playing';
  })();
  const hint = ckPick ? 'Tap a glowing target on the board — ✕ Cancel at the top' : nextHint(s, { me, myTurn, iOweGold, iOweDiscard, mode: effMode, selShip, sc });
  // bot pacing: server exposes the bot that is up and its due time -> show "<name> is thinking…" until it acts
  const botThink = room.botSeat !== null && room.botDue !== null && s.phase !== 'over' && s.players[room.botSeat]
    ? s.players[room.botSeat].name.replace(/ \(bot\)$/, '') : null;
  const endWarn = endTurnWarning(s, me);
  const victimList = victim ? (victim.kind === 'pirate' ? pirateVictims(victim.hex) : robberVictims(victim.hex)) : [];
  const stealable = s.players.filter(p => p.id !== s.current && p.handCount > 0);

  return (
    <div className="gv" data-testid="game-view" data-scenario={s.scenario} data-ck={ck ? '1' : undefined} data-many={s.players.length > 4 ? '1' : undefined}>
      <Disclaimer variant="game" />
      <div className="boardwrap">
        <PanZoom aspect={aspect}><Board s={s} myColor={myColor} vertexSpots={vertexAll} edgeSpots={edgeAll} hexSpots={hexAll} onVertex={onVertex} onEdge={onEdge} onHex={onHex}
          onKnight={onKnight} selKnight={selKnight} ghostKnight={ghostKnight}
          shipSpots={shipSpots} onShipSpot={onShipSpot} movableShips={movableShips} selectedShip={selShip} onShipPick={onShipPick}
          portSpots={portSpots} onPortSpot={onPortSpot}
          choose={choose?.ids} onAmbiguous={(x, y, ids) => setChoose({ x, y, ids })} /></PanZoom>
        {sc && portraitPhone && isWideMap(aspect) && !rotDismissed && (
          <div className="rothint" data-testid="rotate-hint"><span>↻ Wide map — rotate your phone for a bigger view</span><button aria-label="Dismiss" onClick={() => setRotDismissed(true)}>✕</button></div>
        )}
      </div>
      {choose && (
        <div className="chooser" data-testid="chooser" style={{ left: Math.max(8, Math.min(choose.x - 70, (typeof window !== 'undefined' ? window.innerWidth : 400) - 148)), top: Math.max(8, choose.y - 86) }}>
          <span>Which one?</span>
          {choose.ids.map((id, i) => <button key={id} data-testid={`choose-${'ABC'[i]}`} onClick={() => resolveChoice(id)}>{'ABC'[i]}</button>)}
          <button className="x" aria-label="Cancel" onClick={() => setChoose(null)}>✕</button>
        </div>
      )}

      <GameFx s={s} me={me} />
      <Hud s={s} code={room.code} mine={mine} onRules={sc ? () => setRulesOpen(true) : undefined} scenarioName={sc ? SCENARIOS[s.scenario as Exclude<typeof s.scenario, 'base'>].name : undefined} />
      <div className="promptbox">
        <div className="sr-only" data-testid="prompt" role="status">{prompt}</div>
        {s.phase !== 'over' && (botThink
          ? <div className="botthink" data-testid="bot-thinking">⏳ {botThink} is thinking…</div>
          : <div className="hintline" data-testid="next-hint">{hint}</div>)}
      <div className="topbar" data-testid="topbar">
        {s.pp && me !== null && (s.pp.p1 === me || s.pp.p2 === me) && s.phase !== 'over' && <div className="chip ppchip" data-testid="pp-chip" title={s.pp.p1 === me ? 'Player 1: you roll, trade with everyone and build; player 2 acts after you' : 'Player 2: you act after player 1 — bank trade, build, one dev card; no roll, no player trades'}>{s.pp.p1 === me ? '① You: player 1' : '② You: player 2'}</div>}
        {s.phase === 'sbp' && <div className="chip sbpchip" data-testid="sbp-chip" title="Special Building Phase: each other player may build once, no trading or card plays">🔨 Special building{s.sbp ? ` · ${s.sbp.order.length} left` : ''}</div>}
        {ckPick && <button className="chip warn" data-testid="pick-cancel" onClick={() => setCkPick(null)}>✕ Cancel</button>}
        {me === null && <div className="chip spectating" data-testid="spectating-chip">👁 Spectating</div>}
        {sc && <button className="chip scbanner" data-testid="scenario-banner" onClick={() => setRulesOpen(true)} title="Scenario rules">{SC_ICON[s.scenario]} <span className="sname">{SCENARIOS[s.scenario as Exclude<typeof s.scenario, 'base'>].name}</span><span className="mobonly2"> Rules</span> ▾</button>}
        <Timer room={room} />
        {!connected && <div className="chip warn reconn" data-testid="reconnecting">Reconnecting…</div>}
      </div>
      </div>
      {room.stall && s.phase !== 'over' && s.players[room.stall.seat] && <StallBanner room={room} send={send} />}
      {error && <div className="toast" data-testid="toast">{error}</div>}
      {!error && buildNote && <div className="toast hint" data-testid="build-note" role="status">{buildNote}</div>}

      {/* scenario state chips + contextual controls: road/ship toggle, move-ship, pirate-to-frame, wonders */}
      {sc && (
        <div className="sctop">
          {endWarn && <div className="endwarn" data-testid="end-warning">⚠️ {endWarn}</div>}
          <ScenarioHud s={s} me={me} onOpen={() => setRulesOpen(true)} />
          <div className="modebar" data-testid="modebar">
            {myTurn && freePlacing && roadOk && shipOk && <>
              <button className={'tab' + (freeKind === 'road' ? ' on' : '')} data-testid="kind-road" onClick={() => setPlaceKind('road')}>🛤️ Road</button>
              <button className={'tab' + (freeKind === 'ship' ? ' on' : '')} data-testid="kind-ship" onClick={() => setPlaceKind('ship')}>⛵ Ship</button>
            </>}
            {myTurn && s.phase === 'main' && moveOpts.length > 0 && (
              <button className={'tab' + (effMode === 'moveShip' ? ' on' : '')} data-testid="move-ship" onClick={() => { setSelShip(null); setMode(effMode === 'moveShip' ? null : 'moveShip'); }}>⛵ Move a ship</button>
            )}
            {myTurn && s.phase === 'main' && s.sf.shipMoved && <span className="chip">ship moved</span>}
            {myTurn && s.phase === 'robber' && s.sf.pirateInPlay && !robberFree && s.sf.pirate !== null && (
              <button className="tab" data-testid="pirate-frame" onClick={() => act({ type: 'movePirate', hex: null })}>🏴‍☠️ Put pirate on the frame</button>
            )}
            {s.sf.wonders && <button className="tab" data-testid="open-wonders" onClick={() => setRulesOpen(true)}>🏛️ Wonders</button>}
          </div>
        </div>
      )}

      <Players s={s} room={room} chipLabel={chipLabel} />
      {ck && <CkHud s={s} onOpen={() => me !== null && setCkTab('knights')} />}
      <Feed s={s} room={room} send={send} sheet={sheet} setSheet={setSheet} unread={unread} />
      <div className="tsheet-stack" data-testid="trade-stack">
        <TradeBanner s={s} me={me} act={act} onCounter={() => { setTradeGive(null); setPanel('counter'); }} />
        {panel && s.phase !== 'over' && mine && hand && <TradeComposer s={s} me={me!} hand={allCards(mine)} counter={panel === 'counter'} preset={tradeGive} act={act} onClose={closeTrade} />}
      </div>
      {mine && hand && <HandBar s={s} mine={mine} act={act} myTurn={myTurn} canTrade={s.phase === 'main'} onTrade={openTrade} onDevPick={setDevPick} onCards={() => setCkTab('cards')} needs={mustAct ? prompt : undefined} />}
      {mine && hand && <Actions s={s} hand={hand} me={me!} myTurn={myTurn} canBuild={canBuild} spotOk={spotOk} note={setBuildNote} mode={mode} setMode={setMode} act={act} openTrade={() => openTrade()} warnEnd={!!endWarn} onCk={() => setCkTab('knights')} />}
      {ck && mine && myTurn && s.phase === 'roll' && (ck.hands[me!] ?? []).includes('alchemy') && !flow && (
        <button className="alchbtn" data-testid="play-alchemy" onClick={() => setFlow('alchemy')}>⚗️ Play Alchemy first</button>
      )}
      {s.dice && !(mine && hand) && <Dice key={`${s.turn}-${s.dice[0]}-${s.dice[1]}`} d={s.dice} ev={ck ? ck.eventDie : undefined} />}

      {iOweDiscard && hand && (ck ? <CkDiscardModal owe={s.discards[me!]} s={s} me={me!} act={act} /> : <DiscardModal owe={s.discards[me!]} hand={hand} act={act} me={me!} />)}
      {ck && ckTab && mine && me !== null && <CkSheet s={s} me={me} myTurn={myTurn} act={act} tab={ckTab} setTab={setCkTab} onPick={p => { setCkPick(p); setCkTab(null); }} onPlay={playCard} sel={selKnight} onClose={() => { setCkTab(null); setSelKnight(null); }} />}
      {ck && flow && me !== null && <CardFlow card={flow} s={s} me={me} act={act} onClose={() => setFlow(null)} />}
      {ck && me !== null && s.phase === 'respond' && <RespondModal s={s} me={me} act={act} onSkipPlace={() => act({ type: 'ckRespond', vertex: -1 })} />}
      {iOweGold && hand && <GoldModal owe={goldDue(g, me!)} bank={s.bank} act={act} me={me!} />}
      {victim && (
        <div className="modal" data-testid="victim-modal"><div className="panel">
          <div className="mh"><h3>{victim.kind === 'pirate' ? '🏴‍☠️ Steal from…' : 'Steal from…'}</h3><button className="link" onClick={() => setVictim(null)}>✕</button></div>
          <div className="row">{victimList.flatMap(v => {
            const pl = s.players[v]; const cloth = s.sf.cloth?.held[v] ?? 0;
            const go = (c: boolean) => { act(victim.via !== undefined ? { type: victim.kind === 'pirate' ? 'chasePirate' : 'chaseRobber', from: victim.via, hex: victim.hex, victim: v } : victim.kind === 'pirate' ? { type: 'movePirate', hex: victim.hex, victim: v, cloth: c || undefined } : { type: 'moveRobber', hex: victim.hex, victim: v }); setVictim(null); };
            const out = [];
            if (victim.kind === 'robber' || pl.handCount > 0) out.push(<button key={v} className="cta" data-testid={`victim-${v}`} style={{ background: pl.color }} onClick={() => go(false)}>{pl.name} ({pl.handCount} cards)</button>);
            if (victim.kind === 'pirate' && s.scenario === 'cloth' && cloth > 0) out.push(<button key={v + 'c'} className="cta" data-testid={`victim-${v}-cloth`} style={{ background: pl.color }} onClick={() => go(true)}>{pl.name} 🧵 cloth ({cloth})</button>);
            return out;
          })}</div>
        </div></div>
      )}
      {myTurn && s.phase === 'robber' && robberFree && (
        <div className="modal" data-testid="steal-modal"><div className="panel">
          <h3>Rolled a 7 — steal a card from…</h3>
          <div className="row">{stealable.map(p => <button key={p.id} className="cta" data-testid={`steal-${p.id}`} style={{ background: p.color }} onClick={() => act({ type: 'moveRobber', hex: 0, victim: p.id })}>{p.name} ({p.handCount})</button>)}
            {stealable.length === 0 && <button className="cta" data-testid="steal-none" onClick={() => act({ type: 'moveRobber', hex: 0 })}>Nobody has cards — continue</button>}</div>
        </div></div>
      )}
      {devPick && <DevPick kind={devPick} act={act} onClose={() => setDevPick(null)} />}
      {rulesOpen && <RulesSheet s={s} me={me} act={act} onClose={() => setRulesOpen(false)} />}
      {s.phase === 'over' && <Winner s={s} room={room} send={send} />}
    </div>
  );
}

function useLeft(room: RoomView) {
  const [, tick] = useState(0);
  const skew = useRef(0);
  useEffect(() => { skew.current = Date.now() - room.now; }, [room.now]);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 500); return () => clearInterval(t); }, []);
  return room.deadline ? Math.max(0, Math.ceil((room.deadline + skew.current - Date.now()) / 1000)) : null;
}
function Clock({ room }: { room: RoomView }) {
  const left = useLeft(room);
  if (left === null) return null;
  return <span className={'pt' + (left <= 10 ? ' warn' : '')} data-testid="chip-timer">{String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</span>;
}

function Timer({ room }: { room: RoomView }) {
  const [, tick] = useState(0);
  const skew = useRef(0);
  useEffect(() => { skew.current = Date.now() - room.now; }, [room.now]);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 500); return () => clearInterval(t); }, []);
  if (!room.deadline) return null;
  const left = Math.max(0, Math.ceil((room.deadline + skew.current - Date.now()) / 1000));
  return <div className={'chip' + (left <= 10 ? ' warn' : '')} data-testid="timer">⏱ {left}s</div>;
}

function Players({ s, room, chipLabel }: { s: ClientState; room: RoomView; chipLabel: string }) {
  const cur = s.phase === 'setup' ? setupPlayer(s as unknown as GameState) : s.current;
  const wonderOf = (id: number) => s.sf.wonders?.tiles.find(t => t.owner === id);
  const playersRef = useRef<HTMLDivElement>(null);
  // C&K phones: publish the real strip height so the barbarian HUD / board sit below it (V-003)
  useEffect(() => {
    const el = playersRef.current; const gv = el?.closest('.gv') as HTMLElement | null;
    if (!el || !gv || typeof ResizeObserver === 'undefined') return;
    const set = () => gv.style.setProperty('--players-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    set(); const ro = new ResizeObserver(set); ro.observe(el);
    return () => { ro.disconnect(); gv.style.removeProperty('--players-h'); };
  }, []);
  return (
    <div className="players" ref={playersRef}>
      {s.players.map(p => {
        const bonus = s.sf.bonus[p.id] ?? 0; const cloth = s.sf.cloth?.held[p.id]; const w = wonderOf(p.id);
        const ships = s.sf.ships.filter(o => o === p.id).length;
        const fort = s.sf.pirates?.fortresses.find(f => f.player === p.id); const line = lineStatus(s, p.id);
        const active = cur === p.id && s.phase !== 'over';
        const ckb = s.ck ? ckPlayerBits(s, p.id) : null;
        const roadLen = longestRoadLength(s as unknown as GameState, p.id);
        return (
          <div key={p.id} className={'pp' + (cur === p.id ? ' cur' : '') + (s.me === p.id ? ' me' : '')} style={{ ['--pc' as string]: p.color }} data-testid={`player-${p.id}`}>
            <div className="ptag" style={{ background: p.color }}>
              <span className="vp" title="Victory points">{p.vp}</span>
              <span className="pn" title={p.name}>{p.name.replace(/ \(bot\)$/, '')}{/ \(bot\)$/.test(p.name) && <span aria-label="bot"> 🤖</span>}{s.me === p.id && <span className="you"> (you)</span>}</span>
              <span className={room.seats[p.id].online ? 'on-dot' : 'off-dot'} />
              {s.pp && (s.pp.p1 === p.id || s.pp.p2 === p.id) && <span className={'ppmark' + (s.pp.p1 === p.id ? ' p1' : ' p2')} data-testid={`marker-${s.pp.p1 === p.id ? 'p1' : 'p2'}`} title={s.pp.p1 === p.id ? 'Player 1: rolls, trades with everyone, builds' : 'Player 2: acts after player 1 — bank trade and building only'}>{s.pp.p1 === p.id ? 'P1' : 'P2'}</span>}
            </div>
            <div className="ps">
              <span title="Cards in hand">🃏 {p.handCount}</span>
              {ckb
                ? <span title="Progress cards" data-testid={`pc-${p.id}`}>🂠 {ckb.progress}</span>
                : <span title="Development cards">📜 {p.devCount}</span>}
              <span title={ckb ? 'Active knight strength / total' : 'Knights played (army)'} data-testid={ckb ? `ks-${p.id}` : undefined} className={s.largestArmy.holder === p.id ? 'hold' : ''}>{ckb ? <>🛡 {ckb.active}/{ckb.total}</> : <>⚔️ {p.knightsPlayed}</>}</span>
              <span title="Longest road length" className={s.longestRoad.holder === p.id ? 'hold' : ''}>🛣️ {roadLen}</span>
            </div>
            {((ckb && (ckb.tokens > 0 || s.ck?.merchant?.owner === p.id)) || s.scenario !== 'base' || bonus > 0 || cloth !== undefined || w || fort || line?.hasFort) && (
              <div className="px">
                {ckb && ckb.tokens > 0 && <span title="Defender of Catan tokens">⭐{ckb.tokens}</span>}
                {s.ck?.merchant?.owner === p.id && <span title="Controls the merchant (+1 VP)" data-testid={`merchant-${p.id}`}>💰</span>}
                {s.scenario !== 'base' && <span title="Ships on the board" data-testid={`ships-${p.id}`}>⛵ {ships}</span>}
                {bonus > 0 && <span title="Bonus VP (island / token)" data-testid={`bonus-${p.id}`}>🎖️ +{bonus}</span>}
                {cloth !== undefined && <span title="Cloth tokens (2 = 1 VP)" data-testid={`cloth-${p.id}`}>🧵 {cloth}</span>}
                {w && <span title={`Wonder: ${w.id}, level ${w.level}/4`} data-testid={`wonder-lvl-${p.id}`}>🏛️ {w.level}/4</span>}
                {fort && <span title={`Pirate fortress: ${fort.captured ? 'captured' : fort.lairs + ' lairs left'}`} data-testid={`fort-${p.id}`}>🏴‍☠️ {fort.captured ? '✓' : fort.lairs}</span>}
                {line?.hasFort && <span title={line.text} data-testid={`warships-${p.id}`}>⚔ {line.warships}{line.reached ? '!' : ''}</span>}
              </div>
            )}
            <div className={'pchip' + (active ? ' on' : '') + (active && s.me === p.id ? ' mine' : '')} data-testid={active ? 'turn-chip' : undefined} aria-hidden={!active}>
              {active && <><span className="pl">{chipLabel}</span><Clock room={room} /></>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function colorize(text: string, s: ClientState) {
  const names = s.players.map(p => p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${names.join('|')})`, 'g');
  return text.split(re).map((part, i) => {
    const p = s.players.find(p => p.name === part);
    return p ? <b key={i} style={{ color: p.color }}>{part}</b> : <span key={i}>{part}</span>;
  });
}
const logIcon = (l: string) => /^Production:/.test(l) ? '📦'
  : /rolls/.test(l) ? '🎲'
  : /barbarian|Barbarians|pillage|loses a city/i.test(l) ? '🏴‍☠️' : /recruits a knight|promotes a knight|activates a knight|moves a knight|displaces|chases away|knight has nowhere|loses a knight|moves the displaced|deserter|Defender of Catan|share the defence/.test(l) ? '🛡️' : /improves|metropolis|Aqueduct|Trading House|Fortress/.test(l) ? '🏙️'
  : /progress card|face up|(Constitution|Printing)/.test(l) ? '🃏' : /takes the merchant|merchant/.test(l) ? '💰' : /city wall/.test(l) ? '🧱'
  : /pirate fleet|raid|captur|fortress/i.test(l) ? '🏴‍☠️' : /pirate/i.test(l) ? '🏴‍☠️'
  : /gold/i.test(l) ? '🪙' : /discovers|fog/i.test(l) ? '🌫️' : /moves a ship|ship|warship/i.test(l) ? '⛵'
  : /token|port/i.test(l) ? '🎖️' : /cloth|village/i.test(l) ? '🧵' : /wonder/i.test(l) ? '🏛️' : /new island/i.test(l) ? '🏝️'
  : /steals/.test(l) ? '🥷' : /trade|offer|counter|accepts|declines/.test(l) ? '🤝' : /builds|settlement|city/.test(l) ? '🏠' : /discard/.test(l) ? '🗑️' : /wins/.test(l) ? '🏆' : /Longest|Largest/.test(l) ? '🎖️' : /plays|buys/.test(l) ? '📜' : '•';

/** F-006: the game is waiting on a human who has not polled for a while; seated players may let the server auto-play for them once offline long enough. */
function StallBanner({ room, send }: { room: RoomView; send: (m: object) => void }) {
  const st = room.stall!; const name = room.seats[st.seat]?.name ?? 'player';
  return (
    <div className="stallban" data-testid="stall-banner">
      <span>⏸ Waiting for {name} — offline</span>
      {room.mySeat !== null && room.mySeat !== st.seat && (st.skippable
        ? <button className="stallskip" data-testid="stall-skip" onClick={() => send({ t: 'skip' })}>Skip {name}&apos;s turn</button>
        : <span className="stallsoon">Skip available shortly</span>)}
    </div>
  );
}

function Feed({ s, room, send, sheet, setSheet, unread }: { s: ClientState; room: RoomView; send: (m: object) => void; sheet: null | 'chat' | 'log'; setSheet: (o: null | 'chat' | 'log') => void; unread: number }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const chatNode = (c: RoomView['chat'][number], k: string) => ({ k, node: <div className="msg chat"><b style={{ color: room.seats[c.seat]?.color }}>{c.name}:</b> {c.text}</div> });
  const items = useMemo(() => sheet === 'chat' ? room.chat.map((c, i) => chatNode(c, `c${i}`)) : s.log.map((l, i) => ({ k: `l${i}`, node: <div className="msg"><span className="ic">{logIcon(l)}</span> {colorize(l, s)}</div> })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s, room.chat, room.seats, sheet]);
  useEffect(() => { ref.current?.scrollTo(0, ref.current.scrollHeight); }, [items.length, sheet]);
  const toggle = (k: 'chat' | 'log') => setSheet(sheet === k ? null : k);
  return (
    <>
      <div className="floatbtns" data-testid="float-btns">
        <button className={'fbtn' + (sheet === 'log' ? ' on' : '')} data-testid="open-log" aria-label="Game log" title="Game log" aria-pressed={sheet === 'log'} onClick={() => toggle('log')}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M8 3h10a2 2 0 0 1 2 2v12" /><rect x="4" y="7" width="13" height="14" rx="2" /><path d="M7.5 12h6M7.5 16h6" strokeLinecap="round" /></svg>
        </button>
        <button className={'fbtn' + (sheet === 'chat' ? ' on' : '')} data-testid="open-chat" aria-label={unread > 0 ? 'Chat (unread messages)' : 'Chat'} title="Chat" aria-pressed={sheet === 'chat'} onClick={() => toggle('chat')}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" /></svg>
          {unread > 0 && sheet !== 'chat' && <i className="udot" data-testid="unread" aria-hidden="true" />}
        </button>
      </div>
      {sheet && (
        <div className="feed fsheet" data-testid={sheet === 'chat' ? 'chat-sheet' : 'log-sheet'} role="dialog" aria-label={sheet === 'chat' ? 'Chat' : 'Game log'}>
          <div className="feedhead" onClick={() => setSheet(null)}>{sheet === 'chat' ? 'Chat' : 'Game log'} <span aria-hidden="true">✕</span></div>
          <div className="feedbody" ref={ref} data-testid="feed">{items.length === 0 ? <div className="msg">{sheet === 'chat' ? 'No messages yet.' : 'Nothing has happened yet.'}</div> : items.map(i => <div key={i.k}>{i.node}</div>)}</div>
          {sheet === 'chat' && room.mySeat !== null && <input className="chatin" data-testid="chat-input" placeholder="Say something…" value={text} maxLength={300} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && text.trim()) { send({ t: 'chat', text }); setText(''); } }} />}
        </div>
      )}
    </>
  );
}

function Card({ r, n, dim, onClick, small }: { r: CardKind; n?: number; dim?: boolean; onClick?: () => void; small?: boolean }) {
  return (
    <div className={'card' + (small ? ' small' : '') + (dim ? ' dim' : '') + (onClick ? ' click' : '')} onClick={onClick} data-testid={`card-${r}`}
      style={{ background: `linear-gradient(165deg, ${TERRAIN_COLOR[r]}, ${TERRAIN_DARK[r]})` }} title={RES_NAME[r]}>
      <div className="card-art"><svg viewBox="-30 -28 60 52" aria-hidden="true"><TerrainArt terrain={r} x={0} y={0} /></svg></div>
      <div className="card-label" style={{ background: TERRAIN_DARK[r] }}>{RES_NAME[r]}</div>
      {n !== undefined && <div className="cn">{n}</div>}
    </div>
  );
}
const CardRow = ({ h, small }: { h: Partial<Cards>; small?: boolean }) => <span className="cardrow">{[...RESOURCES, ...COMMODITIES].filter(r => (h[r] ?? 0) > 0).map(r => <span key={r} className="cardx"><Card r={r} small={small} />{(h[r] ?? 0) > 1 && <i>×{h[r]}</i>}</span>)}</span>;

function HandBar({ s, mine, act, myTurn, canTrade, onTrade, onDevPick, onCards, needs }: { needs?: string; s: ClientState; mine: ClientState['players'][number]; act: (a: Action) => void; myTurn: boolean; canTrade?: boolean; onTrade?: (r: CardKind) => void; onDevPick: (k: 'yearOfPlenty' | 'monopoly') => void; onCards?: () => void }) {
  const hand = allCards(mine); const dev = mine.dev!; const nd = mine.newDev!;
  const ck = s.ck; const nProg = ck ? (ck.hands[mine.id]?.length ?? 0) : 0; const nVp = ck ? (ck.vpCards[mine.id]?.length ?? 0) : 0;
  const gained = useHandDiff(hand);
  const canPlay = myTurn && !s.devPlayedThisTurn;
  const play = (k: string) => {
    if ((k === 'knight' || k === 'roadBuilding') && typeof window !== 'undefined' && !window.confirm(`Play ${DEV_LABEL[k]}? It can't be undone.`)) return;
    if (k === 'knight') act({ type: 'playKnight' });
    else if (k === 'roadBuilding') act({ type: 'playRoadBuilding' });
    else if (k === 'yearOfPlenty' || k === 'monopoly') onDevPick(k);
  };
  const devKinds = ck ? [] : Object.keys(dev).filter(k => dev[k as keyof typeof dev] + nd[k as keyof typeof nd] > 0);
  const kindList = kindsOf(s);
  const kinds = kindList.filter(r => hand[r] > 0).length + devKinds.length + (ck ? 1 : 0);
  return (
    <>
    {needs && <div className="handhint" data-testid="hand-hint" role="status">{needs}</div>}
    <div className="hand" data-testid="hand" data-kinds={kinds}>
      <div className="gains">{gained.map(g => <span key={g.id} className={'gain ' + (g.n > 0 ? 'plus' : 'minus')}>{g.n > 0 ? '+' : ''}{g.n} {RES_ICON[g.r]}</span>)}</div>
      <div className="handscroll" data-testid="hand-scroll">
        <div className="cards">
          {kindList.map(r => hand[r] > 0 ? (
            <div key={r}
              className={'stack' + (canTrade && onTrade ? ' click' : '')}
              data-testid={`hand-${r}`} data-n={hand[r]} data-tradeable={canTrade && onTrade ? '1' : '0'}
              role={canTrade && onTrade ? 'button' : undefined} tabIndex={canTrade && onTrade ? 0 : undefined}
              title={canTrade && onTrade ? `Trade ${RES_NAME[r]}` : RES_NAME[r]}
              aria-label={canTrade && onTrade ? `Trade ${RES_NAME[r]} — you have ${hand[r]}` : undefined}
              onClick={canTrade && onTrade ? () => onTrade(r) : undefined}
              onKeyDown={canTrade && onTrade ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTrade(r); } } : undefined}>
              {Array.from({ length: Math.min(hand[r], 6) }).map((_, i) => <div key={i} className="stk" style={{ ['--i' as string]: i } as React.CSSProperties}><Card r={r} /></div>)}
              <div className="badge-n">{hand[r]}</div>
              {canTrade && onTrade && <span className="trade-hint" aria-hidden="true">⇄</span>}
            </div>
          ) : null)}
        </div>
      </div>
      <div className="devs" data-testid="hand-devs">
          {ck && (
            <div className={'dev pcbtn' + (nProg > 0 ? ' click' : '')} data-testid="open-cards" role="button" tabIndex={0} onClick={() => onCards?.()} title={`Progress cards (${nProg}/4)${nVp ? ` · ${nVp} VP card${nVp > 1 ? 's' : ''} played` : ''}`}>
              <div className="ci">🃏</div><div className="dl">Progress</div>
              <div className="badge-n" data-testid="progress-count">{nProg}</div>
              {nVp > 0 && <div className="vpb" title="Victory point cards played">🏆{nVp}</div>}
            </div>
          )}
          {devKinds.map(k => {
            const playable = dev[k as keyof typeof dev]; const fresh = nd[k as keyof typeof nd];
            const can = canPlay && playable > 0 && k !== 'victoryPoint' && (s.phase === 'roll' || s.phase === 'main');
            return (
              <div key={k} className={'dev' + (can ? ' click' : '') + (playable === 0 ? ' dim' : '')} data-testid={`dev-${k}`} onClick={() => can && play(k)} title={`${DEV_LABEL[k]}${fresh ? ` (${fresh} new — playable next turn)` : ''}`}>
                <div className="ci">{DEV_ICON[k]}</div><div className="dl">{DEV_LABEL[k]}</div>
                <div className="badge-n">{playable + fresh}</div>
              </div>
            );
          })}
      </div>
    </div>
    </>
  );
}

function useHandDiff(hand: Cards) {
  const prev = useRef<Cards | null>(null);
  const [items, setItems] = useState<{ id: number; r: CardKind; n: number }[]>([]);
  const id = useRef(0);
  useEffect(() => {
    if (prev.current) {
      const add = ([...RESOURCES, ...COMMODITIES] as CardKind[]).map(r => ({ r, n: hand[r] - prev.current![r] })).filter(d => d.n !== 0).map(d => ({ ...d, id: ++id.current }));
      if (add.length) {
        setItems(x => [...x, ...add]);
        setTimeout(() => setItems(x => x.filter(i => !add.some(a => a.id === i.id))), 2600);
      }
    }
    prev.current = { ...hand };
  }, [hand]);
  return items;
}

function Actions({ s, hand, me, myTurn, canBuild, spotOk, note, mode, setMode, act, openTrade, warnEnd, onCk }: {
  s: ClientState; hand: Hand; me: number; myTurn: boolean; canBuild: boolean; spotOk: Record<'road' | 'ship' | 'settlement' | 'city', boolean>; note: (m: string) => void; mode: Mode; setMode: (m: Mode) => void; act: (a: Action) => void; openTrade: () => void; warnEnd?: boolean; onCk?: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const h = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('pointerdown', h);
    return () => document.removeEventListener('pointerdown', h);
  }, [menu]);
  useEffect(() => { setMenu(false); }, [s.turn, s.phase]);
  const cost = (c: Partial<Hand>) => RESOURCES.filter(r => c[r]).map(r => `${c[r]} ${RES_NAME[r]}`).join(', ');
  const Cost = ({ c }: { c: Partial<Hand> }) => (
    <span className="cost">{RESOURCES.filter(r => c[r]).map(r => <span key={r}>{RES_ICON[r]}{c[r]! > 1 ? c[r] : ''}</span>)}</span>
  );
  const blocked = (k: 'road' | 'ship' | 'settlement' | 'city', label: string, c: Partial<Hand>) => buildBlockReason({ label, cost: c, hand, myTurn, canBuild, spotOk: spotOk[k] });
  const devWhy = buildBlockReason({ label: 'Dev card', cost: COSTS.dev, hand, myTurn, canBuild, spotOk: true, noStock: s.devDeckCount < 1 ? 'No development cards left' : undefined });
  const kinds = [['road', 'Road', '🛤️'], ...(s.scenario !== 'base' ? [['ship', 'Ship', '⛵']] : []), ['settlement', 'Settlement', '🏠'], ['city', 'City', '🏙️']] as ['road' | 'ship' | 'settlement' | 'city', string, string][];
  const anyBuild = kinds.some(([k, l]) => !blocked(k, l, COSTS[k])) || (!s.ck && !devWhy);
  const B = ({ k, label, icon }: { k: 'road' | 'ship' | 'settlement' | 'city'; label: string; icon: string }) => {
    const c = COSTS[k];
    return (
      <button className={'bi' + (mode === k ? ' on' : '') + (blocked(k, label, c) ? ' blocked' : '')} role="menuitem" data-testid={`build-${k}`} aria-disabled={!!blocked(k, label, c)} aria-label={`${label} — costs ${cost(c)}`} aria-pressed={mode === k} onClick={() => { const why = blocked(k, label, c); if (why) { setMode(null); note(why); } else { setMode(mode === k ? null : k); setMenu(false); } }}>
        <span className="ai">{icon}</span><span className="al">{label}</span><Cost c={c} /></button>
    );
  };
  const rolling = s.phase === 'roll' || s.phase === 'setup';
  const canRoll = myTurn && s.phase === 'roll';
  const sbp = s.phase === 'sbp';
  const canEnd = sbp ? myTurn : myTurn && s.phase === 'main';
  const pulse = canEnd && !sbp && !anyBuild;
  const endLabel = sbp ? (myTurn ? 'Skip building' : 'Special building…') : warnEnd ? 'End turn (you have unused options)' : 'End turn';
  return (
    <div className="actions" ref={ref}>
      {rolling || !s.dice
        ? <button className={'dicebtn' + (canRoll ? ' go' : '')} data-testid="roll" disabled={!canRoll} aria-label="Roll the dice" title="Roll the dice" onClick={() => act({ type: 'roll' })}><span className="die">{DICE[0]}</span><span className="die">{DICE[1]}</span></button>
        : <Dice key={`${s.turn}-${s.dice[0]}-${s.dice[1]}`} d={s.dice} ev={s.ck ? s.ck.eventDie : undefined} />}
      <div className="cbtns">
        <button className={'sq' + (menu || (mode && mode !== 'moveShip') ? ' on' : '')} data-testid="open-build" aria-label="Build" aria-haspopup="menu" aria-expanded={menu} title="Build" disabled={!myTurn || rolling} onClick={() => setMenu(m => !m)}>🔨</button>
        <button className="sq" data-testid="open-trade" aria-label="Trade" title="Trade" disabled={s.phase !== 'main'} onClick={openTrade}>🤝</button>
        <button className={'sq end' + (canEnd ? ' go' : '') + (pulse ? ' pulse' : '') + (warnEnd ? ' warn' : '')} data-testid={sbp ? 'sbp-skip' : 'end-turn'} aria-label={endLabel} title={endLabel} disabled={!canEnd} onClick={() => act({ type: 'endTurn' })}>»</button>
      </div>
      {menu && (
        <div className="buildmenu" role="menu" data-testid="build-menu">
          {kinds.map(([k, l, i]) => <B key={k} k={k} label={l} icon={i} />)}
          {s.ck
            ? <button className="bi" role="menuitem" data-testid="open-ck" disabled={!onCk} onClick={() => { setMenu(false); onCk?.(); }}><span className="ai">⚔️</span><span className="al">Knights</span></button>
            : <button className={'bi' + (devWhy ? ' blocked' : '')} role="menuitem" data-testid="buy-dev" aria-disabled={!!devWhy} aria-label={`Development card — costs ${cost(COSTS.dev)}`} onClick={() => { if (devWhy) note(devWhy); else { act({ type: 'buyDev' }); setMenu(false); } }}><span className="ai">📜</span><span className="al">Dev card <small>({s.devDeckCount} left)</small></span><Cost c={COSTS.dev} /></button>}
        </div>
      )}
    </div>
  );
}

function Dice({ d, ev }: { d: [number, number]; ev?: string | null }) {
  const f = useDiceShuffle(d); // rattles through random faces for ~0.5 s, then shows the real roll (the total below is always the real one)
  return <div className="dice" data-testid="dice" title={`${d[0] + d[1]}`}><span className={'die roll' + (ev !== undefined ? ' redd' : '')}>{DICE[f[0]]}</span><span className="die roll">{DICE[f[1]]}</span><b>{d[0] + d[1]}</b>{ev ? <EventDie face={ev} red={d[0]} /> : null}</div>;
}

function TradeBanner({ s, me, act, onCounter }: { s: ClientState; me: number | null; act: (a: Action) => void; onCounter: () => void }) {
  const [col, setCol] = useState(false);
  const t = s.trade; if (!t || me === null) return null;
  const from = s.players[t.from];
  const chev = <button className="tb-chev" data-testid="trade-collapse" aria-label={col ? 'Expand offer' : 'Collapse offer'} aria-expanded={!col} onClick={() => setCol(!col)}>{col ? '▾' : '▴'}</button>;
  if (me === t.from) {
    return (
      <div className="tradeban mine" data-testid="trade-mine">
        <div className="tb-head"><div className="tb-title">Your offer</div>{chev}</div>
        {!col && <>
          <div className="tb-row"><span className="tb-who">You give</span><span className="tb-arrow red">➜</span><CardRow h={t.give} small /></div>
          <div className="tb-row"><span className="tb-who">You get</span><span className="tb-arrow green">➜</span><CardRow h={t.get} small /></div>
          <div className="tb-resps">
            {t.to.map(p => {
              const r = t.responses[p];
              return (
                <div key={p} className="resp" style={{ borderLeftColor: s.players[p].color }}><b><span className="dot" style={{ background: s.players[p].color }} />{s.players[p].name}</b>
                  {!r && <span className="hint">thinking…</span>}
                  {r?.kind === 'reject' && <span className="no">{r.auto ? "declined — can't afford" : 'declined'}</span>}
                  {r?.kind === 'accept' && <><span className="yes">accepted</span><button className="cta sm tb-yes" data-testid={`confirm-${p}`} onClick={() => act({ type: 'confirmTrade', with: p })}>Trade</button></>}
                  {r?.kind === 'counter' && <><span className="yes">counters — you give <CardRow h={r.give!} small /> get <CardRow h={r.get!} small /></span><button className="cta sm tb-yes" data-testid={`confirm-${p}`} onClick={() => act({ type: 'confirmTrade', with: p })}>Accept counter</button></>}
                </div>
              );
            })}
          </div>
          <button className="link tb-cancel" data-testid="cancel-trade" onClick={() => act({ type: 'cancelTrade' })}>Cancel offer</button>
        </>}
      </div>
    );
  }
  if (!t.to.includes(me)) return <div className="tradeban"><b>{from.name}</b> is trading with others.</div>;
  const r = t.responses[me]; const hand = allCards(s.players[me]);
  const need = kindsOf(s).filter(k => hand[k] < (t.get[k] ?? 0));
  const can = need.length === 0;
  const hasCards = Object.values(hand).some(n => n > 0); // nothing to counter with → no Counter button
  return (
    <div className="tradeban incoming" data-testid="trade-incoming">
      <div className="tb-head"><div className="tb-title"><span className="dot" style={{ background: from.color }} />{from.name} offers a trade</div>{chev}</div>
      {!col && <>
      <div className="tb-row" data-testid="trade-row-get"><span className="tb-who">{from.name} gives you</span><span className="tb-arrow green">➜</span><CardRow h={t.give} small /></div>
      <div className="tb-row" data-testid="trade-row-give"><span className="tb-who">You give</span><span className="tb-arrow red">➜</span><CardRow h={t.get} small /></div>
      {r ? (r.kind === 'reject' && r.auto ? (<>
        <div className="tb-wait" data-testid="trade-incoming-auto">You don't have the cards {from.name} asked for — auto-declined.</div>
        {hasCards && <div className="tb-actions"><button className="sm tb-counter" data-testid="trade-counter" onClick={onCounter}>Counter</button></div>}
      </>) : (
        <div className="tb-wait">You {r.kind === 'accept' ? 'accepted' : r.kind === 'reject' ? 'declined' : 'countered'} — waiting for {from.name}.</div>
      )) : (<>
        {!can && <div className="tb-need" data-testid="trade-incoming-reason">You need {need.map(k => `${(t.get[k] ?? 0) - hand[k]} more ${RES_NAME[k]}`).join(', ')} to accept.</div>}
        <div className="tb-actions">
          <button className="sm tb-yes" data-testid="trade-accept" disabled={!can} onClick={() => act({ type: 'respondTrade', player: me, response: 'accept' })}>✓ Accept</button>
          <button className="sm tb-no" data-testid="trade-decline" onClick={() => act({ type: 'respondTrade', player: me, response: 'reject' })}>✕ Decline</button>
          {hasCards && <button className="sm tb-counter" data-testid="trade-counter" onClick={onCounter}>Counter</button>}
        </div>
      </>)}
      </>}
    </div>
  );
}

/** One side of a player offer: every resource as a row with your hand count and 44px −/+ buttons. */
function TradeStepper({ label, slug, h, set, max, kinds }: { label: string; slug: string; h: Partial<Cards>; set: (h: Partial<Cards>) => void; max?: Cards; kinds: CardKind[] }) {
  return (
    <div className="tr-step" data-testid={`step-${slug}`}>
      <div className="tr-step-h"><span className="lbl">{label}</span>{max && <span className="sub">Your hand</span>}</div>
      {kinds.map(r => {
        const n = h[r] ?? 0; const have = max ? max[r] : undefined;
        return (
          <div key={r} className={'tr-row' + (n > 0 ? ' on' : '')} data-testid={`step-${slug}-${r}`} data-count={n}>
            <span className="tr-ic"><Card r={r} small /></span>
            <span className="nm"><b>{RES_NAME[r]}</b>{have !== undefined && <span data-testid={`${slug}-have-${r}`}>You have {have}</span>}</span>
            <span className="pm">
              <button type="button" aria-label={`One less ${RES_NAME[r]}`} data-testid={`${label}-${r}-minus`} disabled={n < 1} onClick={() => set({ ...h, [r]: Math.max(0, n - 1) })}>−</button>
              <b data-testid={`${label}-${r}-count`}>{n}</b>
              <button type="button" aria-label={`One more ${RES_NAME[r]}`} data-testid={`${label}-${r}-plus`} disabled={!!max && n >= max[r]} onClick={() => set({ ...h, [r]: n + 1 })}>+</button>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function TradeComposer({ s, me, hand, counter, preset, act, onClose }: { s: ClientState; me: number; hand: Cards; counter: boolean; preset?: CardKind | null; act: (a: Action) => void; onClose: () => void }) {
  const t = s.trade;
  const myTurn = s.current === me;
  const kinds = kindsOf(s);
  const bankOnly = !counter && myTurn && s.pp?.part === 2; // Paired Players: player 2 trades with the bank only
  const [tab, setTab] = useState<'players' | 'bank'>(bankOnly ? 'bank' : 'players');
  // counter mode: I give what the proposer asked for (t.get) and get what they offered (t.give) by default.
  // opened from a hand card: that resource is preselected as the give side (players: 1 card; bank: give resource; get starts on a different resource).
  const [give, setGive] = useState<Partial<Cards>>(counter && t ? t.get : preset ? { [preset]: 1 } : {});
  const [get, setGet] = useState<Partial<Cards>>(counter && t ? t.give : {});
  const [to, setTo] = useState<number[]>([]);
  const [bg, setBg] = useState<CardKind>(preset ?? 'brick');
  const [bt, setBt] = useState<CardKind>(preset === 'ore' ? 'brick' : 'ore');
  const others = s.players.filter(p => p.id !== me);
  const rates = {} as Record<CardKind, number>;
  for (const r of kinds) rates[r] = s.ck ? ckBankRatio(s as unknown as GameState, me, r) : tradeRatio(s, me, r as Resource);
  const bankLeft = (r: CardKind) => ((COMMODITIES as string[]).includes(r) ? s.ck?.supply[r as 'paper'] ?? 0 : s.bank[r as Resource]);
  const ratio = rates[bg];
  const pending = !counter && t && t.from === me ? t : null;

  // --- players tab ---
  const giveTotal = sum(give), getTotal = sum(get);
  const short = kinds.filter(r => (give[r] ?? 0) > hand[r]);
  const overlap = kinds.find(r => (give[r] ?? 0) > 0 && (get[r] ?? 0) > 0);
  let reason = '';
  if (counter && !t) reason = 'That offer is no longer open';
  else if (!counter && !myTurn) reason = 'You can only trade on your turn';
  else if (giveTotal < 1) reason = 'Choose at least 1 resource to give';
  else if (getTotal < 1) reason = 'Choose at least 1 resource to get';
  else if (short.length) reason = `You only have ${short.map(r => `${hand[r]} ${RES_NAME[r]}`).join(', ')}`;
  else if (overlap) reason = `Can't give and get the same resource (${RES_NAME[overlap]})`;
  const submit = () => {
    if (counter) act({ type: 'respondTrade', player: me, response: 'counter', give: get, get: give }); // convert to proposer's perspective
    else act({ type: 'proposeTrade', give, get, to });
    onClose();
  };

  // --- bank tab ---
  let bankReason = '';
  if (!myTurn) bankReason = 'You can only trade on your turn';
  else if (s.phase !== 'main') bankReason = 'Trade after rolling (Action phase)';
  else if (bg === bt) bankReason = 'Pick two different resources';
  else if (hand[bg] < ratio) bankReason = `You need ${ratio} ${RES_NAME[bg]} to trade at ${ratio}:1 (you have ${hand[bg]})`;
  else if (bankLeft(bt) < 1) bankReason = `The bank is out of ${RES_NAME[bt]}`;
  // pick a resource: if it was the other side, swap the two sides instead of leaving give === get
  const pickGive = (r: CardKind) => { if (r === bt) setBt(bg); setBg(r); };
  const pickGet = (r: CardKind) => { if (r === bg) setBg(bt); setBt(r); };

  return (
    <div className="tsheet" data-testid="trade-modal"><div className="trade-panel" data-tab={counter ? 'counter' : tab}>
      <div className="tr-head">
        <div>
          <h3>{counter ? 'Counter offer' : 'Trade'}</h3>
          <div className="tr-sub">{counter && t ? `Back to ${s.players[t.from].name}` : !myTurn ? 'You can only trade on your turn' : bankOnly ? 'Player 2 may only trade with the bank (4:1, or your port rate)' : 'Trade with players or the bank — you can always trade 4:1'}</div>
        </div>
        <button className="tr-close" data-testid="trade-close" aria-label="Close trade" onClick={onClose}>✕</button>
      </div>

      {!counter && myTurn && !bankOnly && (
        <div className="tr-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'players'} className={'tr-tab' + (tab === 'players' ? ' on' : '')} data-testid="tab-players" onClick={() => setTab('players')}>Trade players</button>
          <button type="button" role="tab" aria-selected={tab === 'bank'} className={'tr-tab' + (tab === 'bank' ? ' on' : '')} data-testid="tab-bank" onClick={() => setTab('bank')}>Bank &amp; ports</button>
        </div>
      )}

      {(counter || !myTurn || (tab === 'players' && !bankOnly)) && (<>
        {pending && (
          <div className="tr-pending" data-testid="trade-pending">
            <div className="tr-pending-h"><b>Pending offer</b><span>You give <CardRow h={pending.give} small /> get <CardRow h={pending.get} small /></span></div>
            {pending.to.map(p => {
              const r = pending.responses[p];
              return (
                <div key={p} className="tr-pending-row" data-testid={`pending-${p}`}><b>{s.players[p].name}</b>
                  {!r && <span className="tr-wait">thinking…</span>}
                  {r?.kind === 'reject' && <span className="tr-no">declined</span>}
                  {r?.kind === 'accept' && <><span className="tr-yes">accepted</span><button className="cta sm" data-testid={`trade-confirm-${p}`} onClick={() => act({ type: 'confirmTrade', with: p })}>Trade</button></>}
                  {r?.kind === 'counter' && <><span className="tr-yes">counter — you give <CardRow h={r.give!} small /> get <CardRow h={r.get!} small /></span><button className="cta sm" data-testid={`trade-confirm-${p}`} onClick={() => act({ type: 'confirmTrade', with: p })}>Accept counter</button></>}
                </div>
              );
            })}
            <button className="tr-cancel" data-testid="trade-cancel" onClick={() => act({ type: 'cancelTrade' })}>Cancel offer</button>
          </div>
        )}
        {counter && t && <div className="tr-info" data-testid="counter-info">{s.players[t.from].name} offers <CardRow h={t.give} small /> for your <CardRow h={t.get} small /></div>}
        <div className="tr-cols">
          <TradeStepper label="You give" slug="give" h={give} set={setGive} max={hand} kinds={kinds} />
          <TradeStepper label="You get" slug="get" h={get} set={setGet} kinds={kinds} />
        </div>
        {!counter && (
          <div className="tr-target" data-testid="trade-targets">
            <div className="tr-sec"><span className="lbl">Send offer to</span><span className="sub">{to.length === 0 ? 'Everyone' : `${to.length} player${to.length > 1 ? 's' : ''}`}</span></div>
            <div className="tr-target-row">
              <button type="button" className={'tr-chip' + (to.length === 0 ? ' on' : '')} data-testid="to-everyone" onClick={() => setTo([])}>Everyone</button>
              {others.map(p => (
                <button type="button" key={p.id} className={'tr-chip' + (to.includes(p.id) ? ' on' : '')} data-testid={`to-${p.id}`} onClick={() => setTo(to.includes(p.id) ? to.filter(x => x !== p.id) : [...to, p.id])}>
                  <span className="dot" style={{ background: p.color }} />{p.name}<span className="tr-cnt">🃏 {p.handCount}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="tr-submit">
          <button className="tr-cta" data-testid="trade-send" disabled={!!reason} onClick={submit}>{counter ? 'Send counter offer' : 'Propose trade'}</button>
          {reason && <div className="tr-reason" data-testid="trade-reason">{reason}</div>}
        </div>
      </>)}

      {!counter && myTurn && tab === 'bank' && (<>
        <div className="tr-sec"><span className="lbl">1 · You give</span><span className="sub">your rate at your ports</span></div>
        <div className="tr-grid" role="radiogroup" aria-label="Give resource">
          {kinds.map(r => (
            <button type="button" key={r} role="radio" aria-checked={bg === r} className={'tr-res' + (bg === r ? ' on' : '') + (hand[r] < rates[r] ? ' short' : '')} data-testid={`bank-give-${r}`} data-rate={rates[r]} data-on={bg === r ? '1' : '0'} onClick={() => pickGive(r)}>
              <Card r={r} small />
              <span className="tr-name">{RES_NAME[r]}</span>
              <span className={'tr-rate r' + rates[r]} data-testid={`bank-rate-${r}`}>{rates[r] < 4 ? '⚓ ' : ''}{rates[r]}:1</span>
              <span className="tr-have" data-testid={`bank-have-${r}`}>You have {hand[r]}</span>
            </button>
          ))}
        </div>
        <div className="tr-sec"><span className="lbl">2 · You get</span><span className="sub">1 resource from the bank</span></div>
        <div className="tr-grid" role="radiogroup" aria-label="Get resource">
          {kinds.map(r => (
            <button type="button" key={r} role="radio" aria-checked={bt === r} className={'tr-res' + (bt === r ? ' on' : '') + (bankLeft(r) === 0 ? ' short' : '')} data-testid={`bank-get-${r}`} data-on={bt === r ? '1' : '0'} onClick={() => pickGet(r)}>
              <Card r={r} small />
              <span className="tr-name">{RES_NAME[r]}</span>
              <span className="tr-have" data-testid={`bank-left-${r}`}>{bankLeft(r) === 0 ? 'Bank empty' : `Bank ${bankLeft(r)}`}</span>
            </button>
          ))}
        </div>
        <div className="tr-submit">
          <button className="tr-cta" data-testid="bank-send" disabled={!!bankReason} onClick={() => act({ type: 'bankTrade', give: bg, get: bt })}>
            {`Trade ${ratio}:1`}{!bankReason ? ` — ${ratio} ${RES_NAME[bg]} for 1 ${RES_NAME[bt]}` : ''}
          </button>
          {bankReason ? <div className="tr-reason" data-testid="bank-reason">{bankReason}</div> : <div className="tr-ok" data-testid="bank-ready">Ready: give {ratio} {RES_NAME[bg]}, get 1 {RES_NAME[bt]}.</div>}
        </div>
        <div className="tr-foot" data-testid="bank-your-rates">
          Your rates: {kinds.map(r => <span key={r} className={'tr-pill r' + rates[r]}>{RES_ICON[r]} {rates[r]}:1</span>)}
          <span className="tr-foot-note">No port? Always 4:1 with the bank.</span>
        </div>
      </>)}
    </div></div>
  );
}

function DiscardModal({ owe, hand, act, me }: { owe: number; hand: Hand; act: (a: Action) => void; me: number }) {
  const [sel, setSel] = useState<Partial<Hand>>({});
  const n = sum(sel);
  return (
    <div className="modal" data-testid="discard-modal"><div className="panel wide">
      <h3>Rolled a 7 — discard {owe} cards <span className="hint">({n}/{owe})</span></h3>
      <div className="srow">{RESOURCES.map(r => (
        <div key={r} className="sc"><Card r={r} n={hand[r] - (sel[r] ?? 0)} dim={hand[r] === 0} />
          <div className="pm"><button onClick={() => setSel({ ...sel, [r]: Math.max(0, (sel[r] ?? 0) - 1) })}>−</button>
            <b>{sel[r] ?? 0}</b>
            <button data-testid={`discard-${r}-plus`} disabled={(sel[r] ?? 0) >= hand[r] || n >= owe} onClick={() => setSel({ ...sel, [r]: (sel[r] ?? 0) + 1 })}>+</button></div></div>))}</div>
      <button className="cta" data-testid="discard-go" disabled={n !== owe} onClick={() => act({ type: 'discard', player: me, cards: sel })}>Discard</button>
    </div></div>
  );
}

/** Seafarers gold field: pick `owe` resources from the bank (limited to what the bank still holds). */
function GoldModal({ owe, bank, act, me }: { owe: number; bank: Hand; act: (a: Action) => void; me: number }) {
  const [sel, setSel] = useState<Partial<Hand>>({});
  const n = sum(sel);
  return (
    <div className="modal" data-testid="gold-modal"><div className="panel wide">
      <h3>🪙 Gold! Pick {owe} resource{owe > 1 ? 's' : ''} <span className="hint">({n}/{owe})</span></h3>
      <div className="srow">{RESOURCES.map(r => (
        <div key={r} className="sc"><Card r={r} n={sel[r] ?? 0} dim={bank[r] === 0} />
          <div className="hint">bank {bank[r]}</div>
          <div className="pm"><button data-testid={`gold-${r}-minus`} onClick={() => setSel({ ...sel, [r]: Math.max(0, (sel[r] ?? 0) - 1) })}>−</button>
            <button data-testid={`gold-${r}-plus`} disabled={(sel[r] ?? 0) >= bank[r] || n >= owe} onClick={() => setSel({ ...sel, [r]: (sel[r] ?? 0) + 1 })}>+</button></div></div>))}</div>
      <button className="cta" data-testid="gold-go" disabled={n !== owe} onClick={() => act({ type: 'chooseGold', player: me, cards: sel })}>Take {owe}</button>
    </div></div>
  );
}

function DevPick({ kind, act, onClose }: { kind: 'yearOfPlenty' | 'monopoly'; act: (a: Action) => void; onClose: () => void }) {
  const [picks, setPicks] = useState<Resource[]>([]);
  const need = kind === 'yearOfPlenty' ? 2 : 1;
  const choose = (r: Resource) => {
    const next = [...picks, r];
    if (next.length < need) return setPicks(next);
    act(kind === 'monopoly' ? { type: 'playMonopoly', resource: r } : { type: 'playYearOfPlenty', a: next[0], b: next[1] });
    onClose();
  };
  return (
    <div className="modal"><div className="panel">
      <div className="mh"><h3>{kind === 'monopoly' ? 'Monopoly: pick a resource' : `Year of Plenty: pick ${need - picks.length} more`}</h3><button className="link" onClick={onClose}>✕</button></div>
      <div className="row">{RESOURCES.map(r => <Card key={r} r={r} onClick={() => choose(r)} />)}</div>
    </div></div>
  );
}

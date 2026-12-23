'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CK_KNIGHT_LIMITS, COMMODITIES, COSTS, LIMITS, SBP_ACTIONS, ckPillageCandidates, discardLimit, longestRoadLength, RESOURCES, SCENARIOS, ckBankRatio, goldDue, knightReach, legalPortEdges, legalRoad, legalSetupRoad, legalSetupSettlement, legalSetupShip, legalShip, legalSettlement, pirateHexes, portsPlayer, recruitSpots, robberHexes, setupPlayer, setupRound, shipMoveOptions, tradeRatio } from '@/engine';
import type { Action, Card as CardKind, Cards, ClientState, GameState, Hand, Improvement, ProgressCard, Resource } from '@/engine';
import { ckMainActions } from '@/bots/legal';
import type { RoomView } from '@/lib/api';
import Board, { RES_ICON, RES_NAME, TERRAIN_COLOR, TERRAIN_DARK, TRACK_COLOR, TerrainArt, boardViewBox } from './Board';
import PanZoom from './PanZoom';
import { RulesSheet, SC_ICON, ScenarioHud } from './ScenarioPanels';
import { CardFlow, CkDiscardModal, CkHud, CkSheet, ImproveDot, ImproveMenuRow, ckImproveInfo, type ImproveInfo, EventDie, RespondModal, ckPlayerBits, respondWaiting } from './CkPanels';
import { BOARD_CARDS, CARD_INFO, NO_ARG_CARDS, TRACK_ABILITY, ckPickText, ckSpots, ckTap } from '@/lib/ckui';
import type { CkPick } from '@/lib/ckui';
import { buildBlockReason, moveShipBlockReason } from '@/lib/buildhint';
import { chatFromOthers, unreadChat } from '@/lib/chat';
import { useIsDesktop } from '@/lib/useDesktop';
import { handDensity } from '@/lib/handfit';
import { FREE_KIND_HINT, endTurnWarning, freeKindOf, isWideMap, lineStatus, needsKindChooser, nextHint, splitFreeSpots } from '@/lib/sfui';
import Winner from './Winner';
import GameFx, { useDiceShuffle } from './Fx';
import { CardsIcon, DevIcon, ArmyIcon, ShieldIcon, RoadIcon, ProgressIcon, ShipIcon, Stat } from './Icons';
import Hud from './Hud';
import PlayerSheet from './PlayerSheet';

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
  const [ckTab, setCkTabRaw] = useState<null | 'knights' | 'city' | 'cards'>(null);
  // remember the last Knights/City tab so the HUD button reopens it directly
  const setCkTab = (t: null | 'knights' | 'city' | 'cards') => { if (t === 'knights' || t === 'city') { try { localStorage.setItem('ck-last-tab', t); } catch { /* ignore */ } } setCkTabRaw(t); };
  const openCk = (t?: 'knights' | 'city') => { let last: string | null = null; try { last = localStorage.getItem('ck-last-tab'); } catch { /* ignore */ } setCkTab(t ?? (last === 'city' ? 'city' : 'knights')); };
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
  const ckDot = ckImproveInfo(s, me, myTurn).any;
  // one tap = one improvement; only a metropolis with several eligible cities asks where to put it
  const doImprove = (r: ImproveInfo) => { if (r.pick) { setCkPick({ kind: 'metropolis', track: r.t }); setCkTab(null); } else act({ type: 'improveCity', track: r.t }); };
  const sp = actor;
  // X-031 B: BUY ROAD / settlement / city — a small piece card flies from the hand strip to the placed piece (<=500ms, skipped for reduced motion)
  const flyCard = useCallback((kind: 'road' | 'settlement' | 'city', sel: string) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const hand = document.querySelector('.hand'); if (!hand) return;
    const tgt = Array.from(document.querySelectorAll(sel) as NodeListOf<HTMLElement>).find(el => { const r = el.getBoundingClientRect(); return r.width > 0 || r.height > 0; });
    if (!tgt) return;
    const a = hand.getBoundingClientRect(); const b = tgt.getBoundingClientRect();
    const from = { x: Math.max(a.left + 22, a.right - 40), y: a.top + 22 };
    const to = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    const el = document.createElement('div');
    el.className = 'flycard ' + kind; el.setAttribute('aria-hidden', 'true');
    el.textContent = kind === 'road' ? '🛤️' : kind === 'settlement' ? '🏠' : '🏙️';
    document.body.appendChild(el);
    const anim = el.animate([
      { transform: `translate(${from.x - 19}px, ${from.y - 26}px) scale(1) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${from.x + (to.x - from.x) * 0.55 - 19}px, ${from.y + (to.y - from.y) * 0.55 - 40}px) scale(.82) rotate(-10deg)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${to.x - 19}px, ${to.y - 26}px) scale(.42) rotate(0deg)`, opacity: 0.15 },
    ], { duration: 420, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
    const rm = () => el.remove();
    anim.onfinish = rm; anim.oncancel = rm; setTimeout(rm, 700);
  }, []);
  // X-031 B: Esc cancels a pending build placement (BUY ROAD flow); right-click on the board does the same
  useEffect(() => {
    if (!mode) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMode(null); setSelShip(null); } };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [mode]);

  const [sheet, setSheet] = useState<null | 'chat' | 'log'>(null);
  const desktop = useIsDesktop();
  // unread dot = new CHAT messages from other players only (never game-log lines); clears while the chat sheet is open
  const [seen, setSeen] = useState(() => chatFromOthers(room.chat, me));
  useEffect(() => { if (sheet === 'chat') setSeen(chatFromOthers(room.chat, me)); }, [sheet, room.chat, me]);
  const unread = unreadChat(room.chat, me, seen);

  // reset local mode whenever phase/turn changes
  useEffect(() => { setMode(null); setSelShip(null); setChoose(null); setCkPick(null); setFlow(null); }, [s.turn, s.phase, s.setup.index, s.setup.step, s.sf.portTurn]);
  useEffect(() => { setChoose(null); }, [mode, placeKind, selShip]);

  // roads vs ships: during setup / Road Building the player picks which piece to place (default road; ship if no road fits)
  const freePlacing = myTurn && ((setup && s.setup.step === 'road') || s.phase === 'roadBuilding');
  const freeRoad = useMemo(() => {
    const out = new Set<number>();
    if (!freePlacing) return out;
    for (const e of s.board.edges) if (setup ? legalSetupRoad(g, e.id) : legalRoad(s, sp, e.id)) out.add(e.id);
    return out;
  }, [s, freePlacing, setup, sp]);
  const freeShip = useMemo(() => {
    const out = new Set<number>();
    if (!freePlacing || !sc) return out;
    for (const e of s.board.edges) if (setup ? legalSetupShip(g, e.id) : legalShip(g, sp, e.id)) out.add(e.id);
    return out;
  }, [s, freePlacing, setup, sp, sc]);
  const roadOk = freeRoad.size > 0;
  const shipOk = freeShip.size > 0;
  const freeKind: 'road' | 'ship' = freeKindOf(placeKind, roadOk, shipOk);
  // X-035: both a road edge and a ship edge are legal -> prominent Road | Ship chooser + both edge sets shown at once
  const kindChooser = freePlacing && needsKindChooser(roadOk, shipOk);
  // The Road/Ship choice belongs to the current placing step. Only a new step (settlement -> road, a new Road Building
  // window, another player's turn, a new setup round) resets it to Road; polls/re-renders must not flip it back.
  const freeStepKey = `${s.turn}:${s.phase}:${setup ? `${s.setup.index}/${s.setup.step}` : ''}:${sp}`;
  useEffect(() => { setPlaceKind('road'); }, [freeStepKey]);
  const split = useMemo(() => splitFreeSpots(freeRoad, freeShip, freeKind), [freeRoad, freeShip, freeKind]);
  const effMode: Mode = !myTurn ? null : setup ? (s.setup.step === 'settlement' ? 'settlement' : freeKind) : s.phase === 'roadBuilding' ? freeKind : bp ? mode : null;

  const moveOpts = useMemo(() => myTurn && s.phase === 'main' && sc ? shipMoveOptions(g, sp) : [], [s, myTurn, sp, sc]);
  const moveShipWhy = moveShipBlockReason({ myTurn, main: s.phase === 'main', ships: s.sf.ships.filter(o => o === me).length, moved: s.sf.shipMoved, movable: moveOpts.length });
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
    if (!myTurn) return out;
    if (freePlacing) { split.roads.forEach(e => out.add(e)); return out; } // both kinds at once: road edges (amber)
    if (effMode === 'road' && bp) s.board.edges.forEach(e => legalRoad(s, sp, e.id) && out.add(e.id));
    return out;
  }, [s, effMode, setup, sp, myTurn, freePlacing, split, bp]);
  const shipSpots = useMemo(() => {
    const out = new Set<number>();
    if (!myTurn) return out;
    if (freePlacing) { split.ships.forEach(e => out.add(e)); return out; } // both kinds at once: ship edges (cyan)
    if (effMode === 'ship' && bp) s.board.edges.forEach(e => legalShip(g, sp, e.id) && out.add(e.id));
    else if (effMode === 'moveShip' && selShip !== null) moveOpts.find(o => o.from === selShip)?.to.forEach(e => out.add(e));
    return out;
  }, [s, effMode, setup, sp, myTurn, selShip, moveOpts, freePlacing, split, bp]);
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
  const iRespondBoard = !!ck && me !== null && s.phase === 'respond' && q0?.player === me && (q0.kind === 'treason' || q0.kind === 'treasonPlace' || q0.kind === 'pillage');
  const ckS = useMemo(() => (ck && myTurn && bp && ckPick ? ckSpots(g, me!, ckPick) : null), [s, ckPick, myTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  const ckForced = useMemo(() => {
    const v = new Set<number>(); let ghost = false;
    if (!ck || me === null) return { v, ghost };
    if (iDisplace) { knightReach(g, me, ck.displaced!.from).empty.forEach(x => v.add(x)); ghost = true; }
    if (iRespondBoard && q0!.kind === 'treason') ck.knights.forEach(k => { if (k.owner === me) v.add(k.vertex); });
    if (iRespondBoard && q0!.kind === 'pillage') ckPillageCandidates(g, me).forEach(x => v.add(x));
    if (iRespondBoard && q0!.kind === 'treasonPlace') { recruitSpots(g, me).forEach(x => v.add(x)); ghost = true; }
    return { v, ghost };
  }, [s, iDisplace, iRespondBoard]); // eslint-disable-line react-hooks/exhaustive-deps
  const vertexAll = useMemo(() => (ckS || ckForced.v.size ? new Set([...vertexSpots, ...(ckS?.vertex ?? []), ...ckForced.v]) : vertexSpots), [vertexSpots, ckS, ckForced]);
  const edgeAll = useMemo(() => (ckS?.edge.size ? new Set([...edgeSpots, ...ckS.edge]) : edgeSpots), [edgeSpots, ckS]);
  const hexAll = useMemo(() => (ckS?.hex.size ? new Set([...hexSpots, ...ckS.hex]) : hexSpots), [hexSpots, ckS]);
  const pillage = useMemo(() => {
    if (!iRespondBoard || q0?.kind !== 'pillage' || me === null) return undefined;
    return { pick: new Set(ckPillageCandidates(g, me)), safe: new Set(s.buildings.flatMap((b, i) => (b && b.owner === me && b.kind === 'city' && b.metropolis ? [i] : []))) };
  }, [s, iRespondBoard]); // eslint-disable-line react-hooks/exhaustive-deps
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
    if (bp && effMode !== 'moveShip') flyCard(effMode === 'city' ? 'city' : 'settlement', `[data-testid="vertex-${v}"]`);
    act(effMode === 'city' ? { type: 'buildCity', vertex: v } : { type: 'placeSettlement', vertex: v }); setMode(null);
  };
  const onEdge = (e: number) => {
    if (ckPick && ckS?.edge.has(e)) { const r = ckTap(g, me!, ckPick, { e }); if (r.act) act(r.act); setCkPick(r.pick ?? null); return; }
    if (bp) flyCard('road', `[data-testid="edge-${e}"]`);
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
  // X-031 A: publish the action cluster width so the bottom status pill/timer sit just left of it and never collide
  useEffect(() => {
    const gv = document.querySelector('.gv') as HTMLElement | null; const el = gv?.querySelector('.actions') as HTMLElement | null;
    if (!gv || !el || typeof ResizeObserver === 'undefined') return;
    const set = () => gv.style.setProperty('--act-w', `${Math.ceil(el.getBoundingClientRect().width)}px`);
    set(); const ro = new ResizeObserver(set); ro.observe(el);
    return () => { ro.disconnect(); gv.style.removeProperty('--act-w'); };
  }, [desktop, mine !== null && !!hand, s.phase === 'over']);
  const canBuild = myTurn && bp && !!hand;
  // which build buttons have anywhere to build (disable the rest — no dead-end tap)
  const [buildNote, setBuildNote] = useState('');
  useEffect(() => { if (!buildNote) return; const t = setTimeout(() => setBuildNote(''), 2600); return () => clearTimeout(t); }, [buildNote]);
  // a trade between two OTHER players (or watched as a spectator) just completed: brief non-blocking confirmation, since the log is behind a sheet on phones
  const [tradeNote, setTradeNote] = useState('');
  const lastTrade = useRef<{ t: NonNullable<typeof s.trade>; log: number } | null>(null);
  useEffect(() => {
    const prev = lastTrade.current;
    if (prev && !s.trade) {
      const line = s.log[s.log.length - 1] ?? '';
      const m = s.log.length > prev.log ? /^(.+) trades with (.+)\.$/.exec(line) : null;
      const nm = (n: string) => n.replace(/ \(bot\)$/, '');
      const pa = m && s.players.findIndex(x => x.name === m[2]);
      if (m && pa !== null && pa >= 0 && me !== prev.t.from && me !== pa) {
        const c = (h: Partial<Record<string, number>>) => Object.entries(h).filter(([, n]) => n).map(([k, n]) => `${n} ${(RES_NAME[k] ?? k).toLowerCase()}`).join(' + ');
        const r = prev.t.responses[pa];
        setTradeNote(`${nm(m[1])} traded ${r?.kind === 'counter' ? '' : `${c(prev.t.give)} for ${c(prev.t.get)} `}with ${nm(m[2])}`);
      }
    }
    lastTrade.current = s.trade ? { t: s.trade, log: s.log.length } : null;
  }, [s.trade, s.log, s.players, me]);
  useEffect(() => { if (!tradeNote) return; const t = setTimeout(() => setTradeNote(''), 3200); return () => clearTimeout(t); }, [tradeNote]);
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
  const aqOnly = (p: number | null) => p !== null && !!s.ck && (s.sf.aq?.[p] ?? 0) >= (s.sf.gold[p] ?? 0);
  const iOweGold = me !== null && s.phase === 'gold' && (s.sf.gold[me] ?? 0) > 0 && goldDue(g, me) > 0;
  const goldWaiting = Object.keys(s.sf.gold).map(Number).filter(p => goldDue(g, p) > 0);

  const prompt = (() => {
    const nm = (i: number) => s.players[i].name;
    if (s.phase === 'over') return `🏆 ${nm(s.winner!)} wins!`;
    if (ckPick) return ckPickText(ckPick);
    if (ck && s.phase === 'displace' && ck.displaced) return ck.displaced.player === me ? 'Your knight was displaced — tap where it goes' : `${nm(ck.displaced.player)} is moving a displaced knight…`;
    if (ck && s.phase === 'respond' && q0) {
      if (q0.player !== me) return respondWaiting(s) ?? 'Waiting…';
      return ({ draw: 'Choose a deck to draw from', discardCard: `Discard down to ${4} progress cards`, harbor: 'Give a commodity', wedding: 'Give cards (wedding)', treason: 'Tap a knight to remove', pillage: 'Barbarians! Choose a city to lose',
        treasonPlace: 'Place your free knight', guild: 'Take cards (Guild Dues)', spy: 'Take a progress card' } as Record<string, string>)[q0.kind];
    }
    if (portsPhase) return myTurn
      ? `Place a port — ${s.sf.portPool.length} port tile${s.sf.portPool.length === 1 ? '' : 's'} left to draw`
      : `${nm(portsP)} is placing a port…`;
    if (setup) return myTurn
      ? (s.setup.step === 'settlement' ? (setupCity ? 'Place your city' : 'Place your settlement')
        : sc ? (roadOk && shipOk ? 'Place a road or a ship next to it' : shipOk ? 'Place your ship next to it' : 'Place your road next to it') : 'Place your road')
      : `${nm(sp)} is placing a ${s.setup.step === 'settlement' ? (setupCity ? 'city' : 'settlement') : sc ? 'road or ship' : 'road'}…`;
    if (s.pp && s.phase === 'main') return s.pp.part === 2
      ? (myTurn ? 'Player 2: build, bank-trade or end' : `${nm(s.current)} is player 2 — building…`)
      : (myTurn ? 'You are player 1 — your turn' : `${nm(s.current)}'s turn (player 1)`);
    if (s.phase === 'sbp') return myTurn ? 'Special Building Phase — build or skip' : `${nm(s.current)} may build (Special Building Phase)`;
    if (s.phase === 'roll') return myTurn ? 'Your turn — roll the dice' : `${nm(s.current)} is rolling…`;
    if (s.phase === 'discard') return iOweDiscard ? `Discard ${s.discards[me!]} cards` : `Waiting for discards (${Object.keys(s.discards).map(i => nm(Number(i))).join(', ')})`;
    if (s.phase === 'gold') return iOweGold ? `${aqOnly(me) ? '🏛️ Aqueduct! Pick' : '🪙 Gold! Pick'} ${goldDue(g, me!)} resource${goldDue(g, me!) > 1 ? 's' : ''}` : `Waiting for ${s.ck ? 'picks' : 'gold picks'} (${goldWaiting.map(nm).join(', ') || '…'})`;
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
    if (setup) return `Placing ${s.setup.step === 'settlement' ? (setupCity ? 'City' : 'Settlement') : shipOk && !roadOk ? 'Ship' : 'Road'}`;
    if (s.phase === 'roll') return myTurn ? 'Your Turn' : 'Rolling';
    if (s.phase === 'robber') return 'Moving Robber';
    if (s.phase === 'roadBuilding') return 'Placing Road';
    if (s.phase === 'gold') return 'Picking Gold';
    if (s.phase === 'sbp') return 'Special Build';
    if (s.phase === 'respond') return 'Responding';
    if (s.phase === 'displace') return 'Moving Knight';
    return myTurn ? 'Your Turn' : 'Playing';
  })();
  const hint = ckPick ? 'Tap a glowing target on the board — ✕ Cancel at the top' : nextHint(s, { me, myTurn, iOweGold, iOweDiscard, mode: effMode, selShip, sc,
    canKnight: !s.ck && !s.devPlayedThisTurn && ((mine?.dev?.knight ?? 0) > 0), canAlchemy: !!s.ck && me !== null && (s.ck.hands[me] ?? []).includes('alchemy') });
  // X-031 A: short bottom status pill label (setup/roll/action wording like colonist; longer prompts fall back to the prompt text)
  const statusText = (() => {
    if (ckPick) return ckPickText(ckPick);
    if (setup) return myTurn ? `Place ${s.setup.step === 'settlement' ? (setupCity ? 'City' : 'Settlement') : sc ? (roadOk && shipOk ? 'Road or Ship' : shipOk ? 'Ship' : 'Road') : 'Road'}` : `${s.players[setupPlayer(s as unknown as GameState)]?.name ?? 'Opponent'} is ${s.setup.step === 'settlement' ? 'placing Settlement' : 'placing Road'}`;
    if (portsPhase) return myTurn ? 'Place Port' : `${s.players[portsP].name} is placing Port`;
    if (myTurn && s.phase === 'roll') return 'Roll Dice';
    if (myTurn && s.phase === 'main' && !effMode) return s.pp && s.pp.part === 2 ? 'Build or End Turn' : 'Your Turn';
    return prompt.length > 52 ? prompt.slice(0, 51) + '…' : prompt;
  })();
  // bot pacing: server exposes the bot that is up and its due time -> show "<name> is thinking…" until it acts
  const botThink = room.botSeat !== null && room.botDue !== null && s.phase !== 'over' && s.players[room.botSeat]
    ? s.players[room.botSeat].name.replace(/ \(bot\)$/, '') : null;
  const endWarn = endTurnWarning(s, me);
  const victimList = victim ? (victim.kind === 'pirate' ? pirateVictims(victim.hex) : robberVictims(victim.hex)) : [];
  const stealable = s.players.filter(p => p.id !== s.current && p.handCount > 0);

  return (
    <div className="gv" data-testid="game-view" data-scenario={s.scenario} data-ck={ck ? '1' : undefined} data-many={s.players.length > 4 ? '1' : undefined} data-spec={me === null ? '1' : undefined}>
      <div className="boardwrap" onContextMenu={e => { if (mode || selShip !== null) { e.preventDefault(); setMode(null); setSelShip(null); } }}>
        <PanZoom aspect={aspect}><Board s={s} myColor={myColor} vertexSpots={vertexAll} edgeSpots={edgeAll} hexSpots={hexAll} onVertex={onVertex} onEdge={onEdge} onHex={onHex}
          onKnight={onKnight} selKnight={selKnight} ghostKnight={ghostKnight} pillage={pillage}
          shipSpots={shipSpots} onShipSpot={onShipSpot} movableShips={movableShips} selectedShip={selShip} onShipPick={onShipPick}
          portSpots={portSpots} onPortSpot={onPortSpot}
          choose={choose?.ids} onAmbiguous={(x, y, ids) => setChoose({ x, y, ids })} /></PanZoom>
        {sc && portraitPhone && isWideMap(aspect) && !rotDismissed && (
          <div className="rothint" data-testid="rotate-hint"><span>↻ Wide map — rotate your phone for a bigger view</span><button aria-label="Dismiss" onClick={() => setRotDismissed(true)}>✕</button></div>
        )}
      </div>
      {choose && (
        <div className="chooser" data-testid="chooser" style={(() => { const vw = typeof window !== 'undefined' ? window.innerWidth : 400; const cw = 160 + choose.ids.length * 60; return { left: Math.max(8, Math.min(choose.x - cw / 2, vw - cw - 8)), top: Math.max(8, choose.y - 86) }; })()}>
          <span>Which one?</span>
          {choose.ids.map((id, i) => <button key={id} data-testid={`choose-${'ABC'[i]}`} onClick={() => resolveChoice(id)}>{'ABC'[i]}</button>)}
          <button className="x" aria-label="Cancel" onClick={() => setChoose(null)}>✕</button>
        </div>
      )}

      <GameFx s={s} me={me} />
      <Hud dismissKey={[panel, sheet, rulesOpen, ckTab, flow, victim, devPick, !!s.trade, s.phase].join('|')} s={s} code={room.code} mine={mine} onRules={sc ? () => setRulesOpen(true) : undefined} scenarioName={sc ? SCENARIOS[s.scenario as Exclude<typeof s.scenario, 'base'>].name : undefined} desktop={desktop} >
        <div className="hs-row"><span>Lobby</span><a className="chip" data-testid="home-link" href="/" title="Leave this screen — you keep your seat and can rejoin from the lobby">🏠 Back to lobby</a></div>
        {me !== null && s.phase !== 'over' && <div className="hs-row"><span>Give up seat</span><button className="chip warn" data-testid="leave-game" title="A bot takes your seat" onClick={() => { if (confirm('Leave this game? A bot will take your seat and you can\'t come back.')) { send({ t: 'leave' }); location.href = '/'; } }}>🚪 Leave game</button></div>}
      </Hud>
      <div className="promptbox">
        <div className="sr-only" data-testid="prompt" role="status">{prompt}</div>
        {desktop
          ? (s.phase !== 'over' && <div className="statusrow"><div className={'statuspill' + (myTurn ? ' mine' : '')} data-testid="status-pill" role="status"><span className="sp-tx">{statusText}</span>{mode && <button className="hintx" data-testid="cancel-build" aria-label="Cancel placing" title="Cancel" onClick={() => { setMode(null); setSelShip(null); }}>✕</button>}</div><TimerPill room={room} /></div>)
          : s.phase !== 'over' && !(mustAct && mine && hand) && (botThink
            ? <div className="botthink" data-testid="bot-thinking">⏳ {botThink} is thinking…</div>
            : <div className="hintline" data-testid="next-hint"><span className="hinttx">{hint}</span>{mode && <button className="hintx" data-testid="cancel-build" aria-label="Cancel placing" title="Cancel" onClick={() => { setMode(null); setSelShip(null); }}>✕</button>}</div>)}
      <div className="topbar" data-testid="topbar">
        {s.pp && me !== null && (s.pp.p1 === me || s.pp.p2 === me) && s.phase !== 'over' && <div className="chip ppchip" data-testid="pp-chip" title={s.pp.p1 === me ? 'Player 1: you roll, trade with everyone and build; player 2 acts after you' : 'Player 2: you act after player 1 — bank trade, build, one dev card; no roll, no player trades'}>{s.pp.p1 === me ? '① You: player 1' : '② You: player 2'}</div>}
        {s.phase === 'sbp' && <div className="chip sbpchip" data-testid="sbp-chip" title="Special Building Phase: each other player may build once, no trading or card plays">🔨 Special building{s.sbp ? ` · ${s.sbp.order.length} left` : ''}</div>}
        {ckPick && <button className="chip warn" data-testid="pick-cancel" onClick={() => setCkPick(null)}>✕ Cancel</button>}
        {room.daily && s.phase !== 'over' && <div className="chip" data-testid="daily-chip" title={room.daily.label}>📅 Daily · turn {room.daily.turns + (s.phase === 'roll' && s.current === me ? 1 : 0)}</div>}
        {me === null && <div className="chip spectating" data-testid="spectating-chip">👁 Spectating</div>}
        {sc && <button className="chip scbanner" data-testid="scenario-banner" onClick={() => setRulesOpen(true)} title="Scenario rules">{SC_ICON[s.scenario]} <span className="sname">{SCENARIOS[s.scenario as Exclude<typeof s.scenario, 'base'>].name}</span><span className="mobonly2"> Rules</span> ▾</button>}
        {me !== null && room.reshuffle && (() => { const v = room.reshuffle!, voted = v.votes.includes(me); return <button className={'chip' + (voted ? ' warn' : '')} data-testid="reshuffle" title="Vote to reshuffle the map and numbers (needs every player)" onClick={() => send({ t: 'reshuffle' })}>🔀 Reshuffle {v.votes.length}/{v.needed}{voted ? ' ✓' : ''}</button>; })()}
        <Timer room={room} />
        {!connected && <div className="chip warn reconn" data-testid="reconnecting">Reconnecting…</div>}
      </div>
      </div>
      {room.stall && s.phase !== 'over' && s.players[room.stall.seat] && <StallBanner room={room} send={send} />}
      {error && <div className="toast" data-testid="toast">{error}</div>}
      {!error && buildNote && <div className="toast hint" data-testid="build-note" role="status">{buildNote}</div>}
      {!error && !buildNote && tradeNote && <div className="toast hint" data-testid="trade-note" role="status">{tradeNote}</div>}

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
            {myTurn && s.phase === 'main' && s.sf.shipMoved && <span className="chip">ship moved</span>}
            {myTurn && s.phase === 'robber' && s.sf.pirateInPlay && !robberFree && s.sf.pirate !== null && (
              <button className="tab" data-testid="pirate-frame" onClick={() => act({ type: 'movePirate', hex: null })}>🏴‍☠️ Put pirate on the frame</button>
            )}
            {s.sf.wonders && <button className="tab" data-testid="open-wonders" onClick={() => setRulesOpen(true)}>🏛️ Wonders</button>}
          </div>
        </div>
      )}

      {/* X-035: both Road and Ship can be placed right now -> obvious two-button chooser just above the hand strip.
          Amber ghosts = road edges, cyan ghosts = ship edges; tapping either places that piece directly. */}
      {kindChooser && (
        <div className="kindpick" data-testid="kind-pick" role="group" aria-label="Choose a road or a ship">
          <button type="button" className={'kp-btn' + (freeKind === 'road' ? ' on' : '')} data-testid="kindpick-road" aria-pressed={freeKind === 'road'} title="Place a road" onClick={() => setPlaceKind('road')}>
            <span aria-hidden="true">🛤️</span> Road
          </button>
          <button type="button" className={'kp-btn' + (freeKind === 'ship' ? ' on' : '')} data-testid="kindpick-ship" aria-pressed={freeKind === 'ship'} title="Place a ship" onClick={() => setPlaceKind('ship')}>
            <span aria-hidden="true">⛵</span> Ship
          </button>
        </div>
      )}
      <Players s={s} room={room} chipLabel={chipLabel} />
      {ck && <CkHud s={s} onOpen={() => me !== null && openCk()} onImprove={me !== null ? () => openCk('city') : undefined} dot={ckDot} />}
      <Feed s={s} room={room} send={send} sheet={sheet} setSheet={setSheet} unread={unread} desktop={desktop} />
      <div className="tsheet-stack" data-testid="trade-stack">
        <TradeBanner s={s} me={me} act={act} onCounter={() => { setTradeGive(null); setPanel('counter'); }} />
      </div>
      {panel && s.phase !== 'over' && mine && hand && <div className="tdock" data-testid="trade-dock"><TradeComposer s={s} me={me!} hand={allCards(mine)} counter={panel === 'counter'} preset={tradeGive} act={act} onClose={closeTrade} /></div>}
      {mine && hand && <HandBar s={s} mine={mine} act={act} myTurn={myTurn} canTrade={s.phase === 'main'} onTrade={openTrade} onDevPick={setDevPick} onCards={() => setCkTab('cards')} needs={kindChooser ? FREE_KIND_HINT : mustAct ? prompt : undefined} />}
      {mine && hand && <Actions s={s} hand={hand} me={me!} myTurn={myTurn} canBuild={canBuild} spotOk={spotOk} note={setBuildNote} mode={mode} setMode={setMode} act={act} openTrade={() => openTrade()} warnEnd={!!endWarn} onCk={() => openCk('knights')} onImprove={doImprove} desktop={desktop} onPick={setCkPick} moveShip={sc ? { why: moveShipWhy, on: () => { setSelShip(null); setMode(effMode === 'moveShip' ? null : 'moveShip'); } } : undefined} />}
      {ck && mine && myTurn && s.phase === 'roll' && (ck.hands[me!] ?? []).includes('alchemy') && !flow && (
        <button className="alchbtn" data-testid="play-alchemy" onClick={() => setFlow('alchemy')}>⚗️ Play Alchemy first</button>
      )}
      {s.dice && !(mine && hand) && <div className="actions specdice"><Dice key={`${s.turn}-${s.dice[0]}-${s.dice[1]}`} d={s.dice} ev={ck ? ck.eventDie : undefined} /></div>}

      {iOweDiscard && hand && (ck ? <CkDiscardModal owe={s.discards[me!]} s={s} me={me!} act={act} /> : <DiscardModal owe={s.discards[me!]} hand={hand} act={act} me={me!} />)}
      {ck && ckTab && mine && me !== null && <CkSheet s={s} me={me} myTurn={myTurn} act={act} tab={ckTab} setTab={setCkTab} onPick={p => { setCkPick(p); setCkTab(null); }} onPlay={playCard} sel={selKnight} onClose={() => { setCkTab(null); setSelKnight(null); }} />}
      {ck && flow && me !== null && <CardFlow card={flow} s={s} me={me} act={act} onClose={() => setFlow(null)} />}
      {ck && me !== null && s.phase === 'respond' && <RespondModal s={s} me={me} act={act} onSkipPlace={() => act({ type: 'ckRespond', vertex: -1 })} />}
      {iOweGold && hand && <GoldModal aqueduct={aqOnly(me)} owe={goldDue(g, me!)} bank={s.bank} act={act} me={me!} />}
      {victim && (
        <div className="victimbar" data-testid="victim-modal" role="group" aria-label="Steal from">
          <span className="vb-t">{victim.kind === 'pirate' ? '🏴‍☠️ Steal from' : 'Steal from'}</span>
          {victimList.flatMap(v => {
            const pl = s.players[v]; const cloth = s.sf.cloth?.held[v] ?? 0;
            const go = (c: boolean) => { act(victim.via !== undefined ? { type: victim.kind === 'pirate' ? 'chasePirate' : 'chaseRobber', from: victim.via, hex: victim.hex, victim: v } : victim.kind === 'pirate' ? { type: 'movePirate', hex: victim.hex, victim: v, cloth: c || undefined } : { type: 'moveRobber', hex: victim.hex, victim: v }); setVictim(null); };
            const out = [];
            if (victim.kind === 'robber' || pl.handCount > 0) out.push(<button key={v} className="vchip" data-testid={`victim-${v}`} onClick={() => go(false)}><i style={{ background: pl.color }} /><span className="vn">{pl.name}</span><small>{pl.handCount}</small></button>);
            if (victim.kind === 'pirate' && s.scenario === 'cloth' && cloth > 0) out.push(<button key={v + 'c'} className="vchip" data-testid={`victim-${v}-cloth`} onClick={() => go(true)}><i style={{ background: pl.color }} /><span className="vn">{pl.name} 🧵</span><small>{cloth}</small></button>);
            return out;
          })}
          <button className="vchip vx" aria-label="Cancel" onClick={() => setVictim(null)}>✕</button>
        </div>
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

function TimerPill({ room }: { room: RoomView }) {
  const left = useLeft(room);
  if (left === null) return null;
  return <div className={'statuspill timerpill' + (left <= 10 ? ' warn' : '')} data-testid="timer" title="Time left this turn">⏱ {String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</div>;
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
  const [sheetId, setSheetId] = useState<number | null>(null); // X-026: tapped tile -> public stats sheet
  const closeSheet = useCallback(() => setSheetId(null), []);
  // C&K phones: publish the real strip height so the barbarian HUD / board sit below it (V-003)
  useEffect(() => {
    const el = playersRef.current; const gv = el?.closest('.gv') as HTMLElement | null;
    if (!el || !gv || typeof ResizeObserver === 'undefined') return;
    const set = () => gv.style.setProperty('--players-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    // --tiles-bottom: tile strip bottom edge inside .gv, so the trade banner can sit directly under the tiles
    const setB = () => gv.style.setProperty('--tiles-bottom', `${Math.ceil(el.getBoundingClientRect().bottom - gv.getBoundingClientRect().top)}px`);
    const setH = () => gv.style.setProperty('--pl-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    const all = () => { set(); setB(); setH(); };
    all(); const ro = new ResizeObserver(all); ro.observe(el); ro.observe(gv);
    return () => { ro.disconnect(); gv.style.removeProperty('--players-h'); gv.style.removeProperty('--tiles-bottom'); gv.style.removeProperty('--pl-h'); };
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
          <div key={p.id} className={'pp' + (cur === p.id ? ' cur' : '') + (s.me === p.id ? ' me' : '')} style={{ ['--pc' as string]: p.color }} data-testid={`player-${p.id}`} role="button" tabIndex={0} aria-label={`${p.name}: show stats`} onClick={() => setSheetId(p.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSheetId(p.id); } }}>
            <div className="ptag" style={{ background: p.color }}>
              <span className="vp" title="Victory points">{p.vp}</span>
              <span className="pn" title={p.name}>{p.name.replace(/ \(bot\)$/, '')}{/ \(bot\)$/.test(p.name) && <span aria-label="bot"> 🤖</span>}{s.me === p.id && <span className="you"> (you)</span>}</span>
              <span className={room.seats[p.id].online ? 'on-dot' : 'off-dot'} />
              {s.pp && (s.pp.p1 === p.id || s.pp.p2 === p.id) && <span className={'ppmark' + (s.pp.p1 === p.id ? ' p1' : ' p2')} data-testid={`marker-${s.pp.p1 === p.id ? 'p1' : 'p2'}`} title={s.pp.p1 === p.id ? 'Player 1: rolls, trades with everyone, builds' : 'Player 2: acts after player 1 — bank trade and building only'}>{s.pp.p1 === p.id ? 'P1' : 'P2'}</span>}
            </div>
            <div className="ps">
              <Stat icon={<CardsIcon flat />} n={p.handCount} label="Cards in hand" testid={`cards-${p.id}`} />
              {ckb
                ? <Stat icon={<ProgressIcon flat />} n={ckb.progress} label="Progress cards" testid={`pc-${p.id}`} />
                : <Stat icon={<DevIcon flat />} n={p.devCount} label="Development cards" testid={`devs-${p.id}`} />}
              {ckb
                ? <Stat icon={<ShieldIcon flat />} n={`${ckb.active}/${ckb.total}`} label="Active knight strength / total" hold={s.largestArmy.holder === p.id} testid={`ks-${p.id}`} />
                : <Stat icon={<ArmyIcon flat />} n={p.knightsPlayed} label="Knights played (army)" hold={s.largestArmy.holder === p.id} testid={`army-${p.id}`} />}
              <Stat icon={<RoadIcon flat />} n={roadLen} label="Longest road length" hold={s.longestRoad.holder === p.id} testid={`road-${p.id}`} />
            </div>
            {((ckb && (ckb.tokens > 0 || s.ck?.merchant?.owner === p.id)) || s.scenario !== 'base' || bonus > 0 || cloth !== undefined || w || fort || line?.hasFort) && (
              <div className="px">
                {ckb && ckb.tokens > 0 && <span title="Defender of Pioneers tokens">⭐{ckb.tokens}</span>}
                {s.ck?.merchant?.owner === p.id && <span title="Controls the merchant (+1 VP)" data-testid={`merchant-${p.id}`}>💰</span>}
                {s.scenario !== 'base' && <span title="Ships on the board" data-testid={`ships-${p.id}`} aria-label={`Ships on the board: ${ships}`}><ShipIcon size={12} /> {ships}</span>}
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
      {sheetId !== null && s.players[sheetId] && <PlayerSheet s={s} id={sheetId} online={room.seats[sheetId].online} isCurrent={cur === sheetId && s.phase !== 'over'} onClose={closeSheet} />}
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
// X-031 A: desktop log line — roll lines read as turn headers; production lines show inline resource chips, e.g. "Ada got [wood][ore]".
const PROD_RES: Record<string, string> = { lumber: 'lumber', wood: 'lumber', wool: 'wool', sheep: 'wool', grain: 'grain', wheat: 'grain', brick: 'brick', ore: 'ore', gold: 'gold', paper: 'paper', cloth: 'cloth', coin: 'coin' };
function logLine(l: string, s: ClientState) {
  const m = /^Production: (.*)\.$/.exec(l);
  if (!m) return <><span className="ic">{logIcon(l)}</span> {colorize(l, s)}</>;
  const parts = m[1].split('; ').map(seg => {
    const g = /^(.+?) (?:got|gets|takes|take|receives|received) (.+)$/.exec(seg.trim());
    if (!g) return <span key={seg}>{colorize(seg, s)}</span>;
    return <span key={seg} className="lg-who">{colorize(g[1], s)} <span className="lg-got">got</span> {g[2].split(/,\s*/).map((tok, i) => {
      const r = /^(\d*)\s*([a-z]+)$/.exec(tok.trim());
      const key = r ? PROD_RES[r[2]] : undefined;
      if (!r || !key) return <span key={i}>{tok} </span>;
      return <span key={i} className={'rchip lg-rc ' + key} title={RES_NAME[key as CardKind] ?? r[2]}><span className="bki">{RES_ICON[key] ?? RES_ICON[r[2]] ?? '•'}</span>{r[1] && <b>{r[1]}</b>}</span>;
    })}</span>;
  });
  return <>{parts}</>;
}

const logIcon = (l: string) => /^Production:/.test(l) ? '📦'
  : /rolls/.test(l) ? '🎲'
  : /barbarian|Barbarians|pillage|loses a city/i.test(l) ? '🏴‍☠️' : /recruits a knight|promotes a knight|activates a knight|moves a knight|displaces|chases away|knight has nowhere|loses a knight|moves the displaced|deserter|Defender of (Pioneers|Catan)|share the defence/.test(l) ? '🛡️' : /improves|metropolis|Aqueduct|Trading House|Fortress/.test(l) ? '🏙️'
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

function Feed({ s, room, send, sheet, setSheet, unread, desktop }: { s: ClientState; room: RoomView; send: (m: object) => void; sheet: null | 'chat' | 'log'; setSheet: (o: null | 'chat' | 'log') => void; unread: number; desktop?: boolean }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const chatNode = (c: RoomView['chat'][number], k: string) => ({ k, node: <div className="msg chat"><b style={{ color: room.seats[c.seat]?.color }}>{c.name}:</b> {c.text}</div> });
  const items = useMemo(() => sheet === 'chat' ? room.chat.map((c, i) => chatNode(c, `c${i}`)) : s.log.map((l, i) => ({ k: `l${i}`, node: <div className="msg"><span className="ic">{logIcon(l)}</span> {colorize(l, s)}</div> })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s, room.chat, room.seats, sheet]);
  useEffect(() => { ref.current?.scrollTo(0, ref.current.scrollHeight); }, [items.length, sheet]);
  const toggle = (k: 'chat' | 'log') => setSheet(sheet === k ? null : k);
  // X-031 A: desktop right column — an always-open log (grouped per turn, inline resource icons) above a one-line chat bar.
  const logRef = useRef<HTMLDivElement>(null);
  const chatOpen = sheet === 'chat';
  useEffect(() => { if (desktop) logRef.current?.scrollTo(0, logRef.current.scrollHeight); }, [s.log.length, desktop]);
  const chatItems = useMemo(() => room.chat.map((c, i) => chatNode(c, `c${i}`)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room.chat, room.seats]);
  if (desktop) {
    const sendChat = () => { if (text.trim()) { send({ t: 'chat', text }); setText(''); } };
    let groups = 0;
    return (
      <>
        <div className="feed flog" data-testid="log-panel" role="log" aria-label="Game log">
          <div className="flog-h"><span>Game log</span><span className="flog-t">turn {s.turn + 1}</span></div>
          <div className="feedbody flog-b" ref={logRef} data-testid="feed">
            {s.log.length === 0 ? <div className="msg">Nothing has happened yet.</div> : s.log.map((l, i) => {
              const roll = / rolls /.test(l);
              if (roll) groups++;
              return <div key={i} className={'lrow' + (roll ? ' lg-head' : '')}>{roll && <span className="lg-n">{groups}</span>}{logLine(l, s)}</div>;
            })}
          </div>
        </div>
        <div className={'chatbar' + (chatOpen ? ' open' : '')} data-testid="chat-bar">
          {chatOpen && (
            <div className="chatpop" data-testid="chat-sheet" role="dialog" aria-label="Chat">
              <div className="feedbody chatlog" data-testid="chat-feed">{chatItems.length === 0 ? <div className="msg">No messages yet.</div> : chatItems.map(i => <div key={i.k}>{i.node}</div>)}</div>
            </div>
          )}
          <div className="chatrow">
            <button className={'fbtn cbt' + (chatOpen ? ' on' : '')} data-testid="open-chat" aria-label={unread > 0 ? 'Chat (unread messages)' : 'Chat'} title="Chat" aria-expanded={chatOpen} onClick={() => toggle('chat')}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" /></svg>
              {unread > 0 && !chatOpen && <i className="udot" data-testid="unread" aria-hidden="true" />}
            </button>
            {room.mySeat !== null
              ? <input className="chatin" data-testid="chat-input" placeholder="Say something…" value={text} maxLength={300} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') sendChat(); }} onFocus={() => { if (!chatOpen) setSheet('chat'); }} />
              : <span className="chatwatcher">Spectating — chat is read-only</span>}
            <button className="chattog" data-testid="chat-toggle" aria-label={chatOpen ? 'Collapse chat' : 'Expand chat'} title={chatOpen ? 'Collapse chat' : 'Expand chat'} aria-expanded={chatOpen} onClick={() => toggle('chat')}><span aria-hidden="true">{chatOpen ? '▾' : '▴'}</span></button>
          </div>
        </div>
      </>
    );
  }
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
    <div className={'card' + (small ? ' small' : '') + (dim ? ' dim' : '') + (onClick ? ' click' : '')} onClick={onClick} data-testid={`card-${r}`} aria-label={RES_NAME[r]}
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
  const [confirmK, setConfirmK] = useState<string | null>(null);
  const play = (k: string, sure = false) => {
    if ((k === 'knight' || k === 'roadBuilding') && !sure) { setConfirmK(k); return; }
    setConfirmK(null);
    if (k === 'knight') act({ type: 'playKnight' });
    else if (k === 'roadBuilding') act({ type: 'playRoadBuilding' });
    else if (k === 'yearOfPlenty' || k === 'monopoly') onDevPick(k);
  };
  const devKinds = ck ? [] : Object.keys(dev).filter(k => dev[k as keyof typeof dev] + nd[k as keyof typeof nd] > 0);
  const kindList = kindsOf(s);
  const kinds = kindList.filter(r => hand[r] > 0).length + devKinds.length + (ck ? 1 : 0);
  // X-031 A: red-tinted hand strip while over the discard limit (base: 7 / 2p: 9; C&K: 7 + 2 per city wall)
  const overLimit = mine.handCount > (ck ? 7 + 2 * (ck.walls[mine.id] ?? 0) : discardLimit(s as unknown as GameState));
  return (
    <>
    {needs && <div className="handhint" data-testid="hand-hint" role="status">{needs}</div>}
    <div className={'hand' + (overLimit ? ' overlimit' : '')} data-testid="hand" data-kinds={kinds} title={overLimit ? 'Over the discard limit — a 7 makes you discard half' : undefined}>
      {confirmK && typeof document !== 'undefined' && createPortal(
        <div className="topsheet" data-testid="dev-backdrop" onClick={() => setConfirmK(null)}>
          <div className="devconfirm" data-testid="dev-confirm" role="alertdialog" aria-label={`Play ${DEV_LABEL[confirmK]}?`} onClick={e => e.stopPropagation()}>
            <div className="dc-ico" aria-hidden="true">{DEV_ICON[confirmK]}</div>
            <div className="dc-txt">Play <b>{DEV_LABEL[confirmK]}</b>? Can't be undone.</div>
            <div className="dc-btns">
              <button className="sm tb-no" data-testid="dev-confirm-no" onClick={() => setConfirmK(null)}>Cancel</button>
              <button className="sm tb-yes" data-testid="dev-confirm-yes" onClick={() => play(confirmK, true)}>Play</button>
            </div>
          </div>
        </div>, document.body)}
      <div className="gains">{gained.map(g => <span key={g.id} className={'gain ' + (g.n > 0 ? 'plus' : 'minus')}>{g.n > 0 ? '+' : ''}{g.n} {RES_ICON[g.r]}</span>)}</div>
      <div className="handscroll" data-testid="hand-scroll">
        <div className="cards">
          {kindList.map(r => hand[r] > 0 ? (
            <div key={r}
              className={'stack' + (canTrade && onTrade ? ' click' : '')}
              style={{ ['--k' as string]: Math.min(hand[r], 6) - 1 } as React.CSSProperties}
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
      <div className="devs" data-testid="hand-devs" data-n={devKinds.length + (ck ? 1 : 0)}>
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

type MoveShipCtl = { why: string; on: () => void };
function Actions({ s, hand, me, myTurn, canBuild, spotOk, note, mode, setMode, act, openTrade, warnEnd, onCk, onImprove, desktop, onPick, moveShip }: {
  s: ClientState; hand: Hand; me: number; myTurn: boolean; canBuild: boolean; spotOk: Record<'road' | 'ship' | 'settlement' | 'city', boolean>; note: (m: string) => void; mode: Mode; setMode: (m: Mode) => void; act: (a: Action) => void; openTrade: () => void; warnEnd?: boolean; onCk?: () => void; onImprove?: (r: ImproveInfo) => void; desktop?: boolean; onPick?: (p: CkPick | null) => void; moveShip?: MoveShipCtl;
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
    <span className="cost">{RESOURCES.filter(r => c[r]).map(r => {
      const short = (hand[r] ?? 0) < c[r]!;
      return <span key={r} className={'rchip' + (short ? ' short' : '')} title={`${c[r]} ${RES_NAME[r]}${short ? ' (you are short)' : ''}`} style={{ background: `linear-gradient(165deg, ${TERRAIN_COLOR[r]}, ${TERRAIN_DARK[r]})` }}><svg viewBox="-30 -28 60 52" aria-hidden="true"><TerrainArt terrain={r} x={0} y={0} /></svg>{c[r]! > 1 && <b>×{c[r]}</b>}</span>;
    })}</span>
  );
  const blocked = (k: 'road' | 'ship' | 'settlement' | 'city', label: string, c: Partial<Hand>) => buildBlockReason({ label, cost: c, hand, myTurn, canBuild, spotOk: spotOk[k] });
  const devWhy = buildBlockReason({ label: 'Dev card', cost: COSTS.dev, hand, myTurn, canBuild, spotOk: true, noStock: s.devDeckCount < 1 ? 'No development cards left' : undefined });
  if (desktop) return <DeskActions s={s} hand={hand} me={me} myTurn={myTurn} canBuild={canBuild} spotOk={spotOk} note={note} mode={mode} setMode={setMode} act={act} openTrade={openTrade} warnEnd={warnEnd} onCk={onCk} onImprove={onImprove} onPick={onPick} moveShip={moveShip} cost={cost} Cost={Cost} blocked={blocked} devWhy={devWhy} />;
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
        ? <button className={'dicebtn' + (canRoll ? ' go' : '')} data-testid="roll" disabled={!canRoll} aria-label="Roll the dice" title="Roll the dice" onClick={() => act({ type: 'roll' })}><Die v={5} t={-7} /><Die v={2} t={6} /><span className="rolltxt">{canRoll ? 'Roll' : '…'}</span></button>
        : <Dice key={`${s.turn}-${s.dice[0]}-${s.dice[1]}`} d={s.dice} ev={s.ck ? s.ck.eventDie : undefined} />}
      <div className="cbtns">
        <button className={'sq' + (menu || (mode && mode !== 'moveShip') ? ' on' : '')} data-testid="open-build" aria-label="Build" aria-haspopup="menu" aria-expanded={menu} title="Build" disabled={!myTurn || rolling} onClick={() => setMenu(m => !m)}>🔨{s.ck && <ImproveDot on={ckImproveInfo(s, me, myTurn).any} />}</button>
        <button className="sq" data-testid="open-trade" aria-label="Trade" title="Trade" disabled={s.phase !== 'main'} onClick={openTrade}>🤝</button>
        <button className={'sq end' + (canEnd ? ' go' : '') + (pulse ? ' pulse' : '') + (warnEnd ? ' warn' : '')} data-testid={sbp ? 'sbp-skip' : 'end-turn'} aria-label={endLabel} title={endLabel} disabled={!canEnd} onClick={() => act({ type: 'endTurn' })}>»</button>
      </div>
      {menu && (
        <div className="buildmenu" role="menu" data-testid="build-menu">
          {s.ck && onImprove && <ImproveMenuRow s={s} me={me} myTurn={myTurn} onImprove={r => { setMenu(false); onImprove(r); }} />}
          {kinds.map(([k, l, i]) => <B key={k} k={k} label={l} icon={i} />)}
          {moveShip && <button className={'bi' + (mode === 'moveShip' ? ' on' : '') + (moveShip.why ? ' blocked' : '')} role="menuitem" data-testid="move-ship" aria-disabled={!!moveShip.why} onClick={() => { if (moveShip.why) note(moveShip.why); else { moveShip.on(); setMenu(false); } }}><span className="ai">⛵</span><span className="al">Move ship <small>(free)</small></span></button>}
          {s.ck
            ? <button className="bi" role="menuitem" data-testid="open-ck" disabled={!onCk} onClick={() => { setMenu(false); onCk?.(); }}><span className="ai">⚔️</span><span className="al">Knights</span></button>
            : <button className={'bi' + (devWhy ? ' blocked' : '')} role="menuitem" data-testid="buy-dev" aria-disabled={!!devWhy} aria-label={`Development card — costs ${cost(COSTS.dev)}`} onClick={() => { if (devWhy) note(devWhy); else { act({ type: 'buyDev' }); setMenu(false); } }}><span className="ai">📜</span><span className="al">Dev card <small>({s.devDeckCount} left)</small></span><Cost c={COSTS.dev} /></button>}
        </div>
      )}
    </div>
  );
}

/** X-031 B: desktop action bar. Big square tiles with remaining-piece badges + hover cost tooltips; C&K row
 *  (knight / move / activate / city improvements) above the buy row (trade, road, settlement, city, end turn);
 *  KNIGHT and CITY IMPROVEMENTS open a fly-out row directly above the button (no sheet). */
const TRACK_LABEL: Record<Improvement, string> = { trade: 'Trade', politics: 'Politics', science: 'Science' };
const TRACK_EMOJI: Record<Improvement, string> = { trade: '🪙', politics: '🏛️', science: '📖' };
function BarIcon({ k }: { k: string }) {
  const P = (d: string) => <path d={d} />;
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {k === 'road' && <><path d="M7 21 10 3h4l3 18" /><path d="M12 6v2.5M12 11v2.5M12 16v2.5" /></>}
      {k === 'settlement' && <><path d="M3 11 12 4l9 7" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5h4v5" /></>}
      {k === 'city' && <><path d="M3 20h18" /><path d="M5 20V9l5-3v14" /><path d="M10 20V5l6 3v12" /><path d="M16 20v-9h3v9" /><path d="M7 12h1M7 15h1M12.5 10h1M12.5 13h1" /></>}
      {k === 'ship' && <><path d="M3 15h18l-3 5H6z" /><path d="M12 15V4" /><path d="M12 5c4 1 6 3 6 6h-6" /></>}
      {k === 'moveship' && <><path d="M2 16h12l-2 4H4z" /><path d="M8 16V5" /><path d="M8 6c3 1 4 3 4 5H8" /><path d="M16 9h6" /><path d="M19.5 6.5 22 9l-2.5 2.5" /></>}
      {k === 'end' && <><path d="M7 3h10" /><path d="M7 21h10" /><path d="M7 3c0 5 5 6 5 9s-5 4-5 9" /><path d="M17 3c0 5-5 6-5 9s5 4 5 9" /></>}
      {k === 'go' && <><path d="M5 5l7 7-7 7" /><path d="M13 5l7 7-7 7" /></>}
      {k === 'trade' && <><path d="M4 8h14l-3-3" /><path d="M20 16H6l3 3" /></>}
      {k === 'dev' && <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h3" /></>}
      {k === 'knight' && <><path d="M7 20h10" /><path d="M8 20c0-5 1-8 4-12l2-4 2 3c3 1 4 3 4 6l-4 1v2c0 2-1 3-2 4" /><path d="M14 8l2 .5" /></>}
      {k === 'move' && <><path d="M4 12h14" /><path d="M13 7l5 5-5 5" /><path d="M4 7v10" /></>}
      {k === 'activate' && <><path d="M13 3 5 14h6l-1 7 9-12h-6z" /></>}
      {k === 'grid' && <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>}
      {k === 'info' && <><circle cx="12" cy="12" r="9" /><path d="M12 11v6" /><path d="M12 7.5v.5" /></>}
      {k === 'upgrade' && <><path d="M12 20V6" /><path d="M6 12l6-6 6 6" /><path d="M5 20h14" /></>}
      {k === 'knights' && P('M12 3 4 6v6c0 5 4 8 8 9 4-1 8-4 8-9V6z')}
    </svg>
  );
}

function DeskActions({ s, hand, me, myTurn, canBuild, spotOk, note, mode, setMode, act, openTrade, warnEnd, onCk, onImprove, onPick, moveShip, cost, Cost, blocked, devWhy }: {
  s: ClientState; hand: Hand; me: number; myTurn: boolean; canBuild: boolean; spotOk: Record<'road' | 'ship' | 'settlement' | 'city', boolean>; note: (m: string) => void; mode: Mode; setMode: (m: Mode) => void; act: (a: Action) => void; openTrade: () => void; warnEnd?: boolean; onCk?: () => void; onImprove?: (r: ImproveInfo) => void; onPick?: (p: CkPick | null) => void;
  moveShip?: MoveShipCtl; cost: (c: Partial<Hand>) => string; Cost: (p: { c: Partial<Hand> }) => React.ReactElement; blocked: (k: 'road' | 'ship' | 'settlement' | 'city', label: string, c: Partial<Hand>) => string; devWhy: string;
}) {
  const [fly, setFly] = useState<null | 'knight' | 'imp'>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fly) return;
    const h = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setFly(null); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setFly(null); };
    document.addEventListener('pointerdown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('pointerdown', h); document.removeEventListener('keydown', k); };
  }, [fly]);
  useEffect(() => { setFly(null); }, [s.turn, s.phase, mode]);
  const ck = s.ck; const g = s as unknown as GameState;
  const rolling = s.phase === 'roll' || s.phase === 'setup';
  const canRoll = myTurn && s.phase === 'roll';
  const sbp = s.phase === 'sbp';
  const canEnd = sbp ? myTurn : myTurn && s.phase === 'main';
  // C&K knight actions that are legal right now (same generator the engine/bots use)
  const legal = useMemo(() => (ck && myTurn && (s.phase === 'main' || s.phase === 'sbp') ? ckMainActions(g, me).filter(a => s.phase !== 'sbp' || SBP_ACTIONS.has(a.type)) : []), [s, ck, myTurn, me]); // eslint-disable-line react-hooks/exhaustive-deps
  const myKnights = ck ? ck.knights.filter(k => k.owner === me) : [];
  const knightLeft = Math.max(0, CK_KNIGHT_LIMITS[1] + CK_KNIGHT_LIMITS[2] + CK_KNIGHT_LIMITS[3] - myKnights.length);
  const actL = legal.filter(a => a.type === 'activateKnight') as Extract<Action, { type: 'activateKnight' }>[];
  const proL = legal.filter(a => a.type === 'promoteKnight') as Extract<Action, { type: 'promoteKnight' }>[];
  const movL = legal.filter(a => a.type === 'moveKnight') as Extract<Action, { type: 'moveKnight' }>[];
  const imp = ck ? ckImproveInfo(s, me, myTurn) : null;
  const runAct = (list: Extract<Action, { type: 'activateKnight' }>[]) => { if (list.length === 1) act(list[0]); else onCk?.(); setFly(null); };
  const runPro = (list: Extract<Action, { type: 'promoteKnight' }>[]) => { if (list.length === 1) act(list[0]); else onCk?.(); setFly(null); };
  const runMove = () => { if (movL.length === 1) onPick?.({ kind: 'move', from: movL[0].from }); else onCk?.(); setFly(null); };
  // remaining pieces in the supply
  const usedRoad = s.roads.filter(o => o === me).length;
  const usedShip = s.sf.ships.filter(o => o === me).length;
  const usedSet = s.buildings.filter(b => b && b.owner === me && b.kind === 'settlement').length;
  const usedCity = s.buildings.filter(b => b && b.owner === me && b.kind === 'city').length;
  const leftOf = (k: 'road' | 'ship' | 'settlement' | 'city') => Math.max(0, LIMITS[k] - (k === 'road' ? usedRoad : k === 'ship' ? usedShip : k === 'settlement' ? usedSet : usedCity));
  const kinds = [['road', 'Road', 'road'], ...(s.scenario !== 'base' ? [['ship', 'Ship', 'ship']] : []), ['settlement', 'Settlement', 'settlement'], ['city', 'City', 'city']] as ['road' | 'ship' | 'settlement' | 'city', string, string][];
  const anyBuild = kinds.some(([k, l]) => !blocked(k, l, COSTS[k]) && leftOf(k) > 0) || (!s.ck && !devWhy);
  const pulse = canEnd && !sbp && !anyBuild;
  const endLabel = sbp ? (myTurn ? 'Skip building' : 'Special building…') : warnEnd ? 'End turn (you have unused options)' : 'End turn';
  const buildBtn = (k: 'road' | 'ship' | 'settlement' | 'city', label: string, icon: string) => {
    const c = COSTS[k]; const rem = leftOf(k);
    const why = rem === 0 ? `No ${label.toLowerCase()}${k === 'ship' ? 's' : 's'} left in your supply` : blocked(k, label, c);
    const tip = `${label} — costs ${cost(c)} · ${rem} left`;
    return (
      <button key={k} type="button" className={'btile' + (mode === k ? ' on' : '') + (why ? ' blocked' : '')} data-testid={`build-${k}`} data-badge={rem} aria-disabled={!!why} aria-pressed={mode === k} aria-label={tip} title={tip}
        onClick={() => { if (why) { setMode(null); note(why); } else { setMode(mode === k ? null : k); setFly(null); } }}>
        <BarIcon k={icon} />
        <span className="bbadge" aria-hidden="true">{rem}</span>
        <span className="btip" role="tooltip"><b>{label}</b><Cost c={c} /></span>
      </button>
    );
  };
  return (
    <div className="actions abar-d" ref={ref} data-testid="action-bar">
      {rolling || !s.dice
        ? <button className={'dicebtn' + (canRoll ? ' go' : '')} data-testid="roll" disabled={!canRoll} aria-label="Roll the dice" title="Roll the dice" onClick={() => act({ type: 'roll' })}><Die v={5} t={-7} /><Die v={2} t={6} /><span className="rolltxt">{canRoll ? 'Roll' : '…'}</span></button>
        : <Dice key={`${s.turn}-${s.dice[0]}-${s.dice[1]}`} d={s.dice} ev={s.ck ? s.ck.eventDie : undefined} />}
      <div className="abar">
        {ck && (
          <div className="arow ckrow">
            <button type="button" className={'btile ck' + (fly === 'knight' ? ' on' : '')} data-testid="ck-knight-btn" data-badge={knightLeft} aria-haspopup="menu" aria-expanded={fly === 'knight'} aria-label={`Knights — ${knightLeft} knight pieces left`} title={`Knights — ${knightLeft} pieces left`} onClick={() => setFly(f => f === 'knight' ? null : 'knight')}>
              <BarIcon k="knight" /><span className="bbadge" aria-hidden="true">{knightLeft}</span>
              <span className="btip" role="tooltip"><b>Knights</b><small>{myKnights.length} on the board · {actL.length} can activate · {proL.length} can upgrade</small></span>
            </button>
            <button type="button" className={'btile ck' + (movL.length === 0 ? ' blocked' : '')} data-testid="ck-move-btn" data-badge={movL.length} aria-disabled={movL.length === 0} aria-label={`Move knight — ${movL.length} can move`} title={`Move knight — ${movL.length} can move`} onClick={runMove}>
              <BarIcon k="move" /><span className="bbadge" aria-hidden="true">{movL.length}</span>
              <span className="btip" role="tooltip"><b>Move knight</b><small>Wakes an active knight (no road needed)</small></span>
            </button>
            <button type="button" className={'btile ck' + (actL.length === 0 ? ' blocked' : '')} data-testid="ck-activate-btn" data-badge={actL.length} aria-disabled={actL.length === 0} aria-label={`Activate knight — ${actL.length} can activate`} title={`Activate knight — ${actL.length} can activate`} onClick={() => runAct(actL)}>
              <BarIcon k="activate" /><span className="bbadge" aria-hidden="true">{actL.length}</span>
              <span className="btip" role="tooltip"><b>Activate knight</b><Cost c={{ grain: 1 }} /></span>
            </button>
            <button type="button" className={'btile ck' + (fly === 'imp' ? ' on' : '')} data-testid="ck-improve-btn-d" aria-haspopup="menu" aria-expanded={fly === 'imp'} aria-label="City improvements" title="City improvements" onClick={() => setFly(f => f === 'imp' ? null : 'imp')}>
              <BarIcon k="grid" /><ImproveDot on={!!imp?.any} />
              <span className="btip" role="tooltip"><b>City improvements</b><small>Trade · Politics · Science</small></span>
            </button>
            {fly === 'knight' && (
              <div className="flyout kfly" role="menu" aria-label="Knights" data-testid="knight-flyout">
                <button type="button" role="menuitem" className="ftile" data-testid="knight-fly-info" data-badge={myKnights.length} title="Knight — open the knights sheet" onClick={() => { setFly(null); onCk?.(); }}>
                  <BarIcon k="info" /><span className="bbadge">{myKnights.length}</span><span className="fl">Knight</span>
                </button>
                <button type="button" role="menuitem" className={'ftile' + (actL.length ? ' go' : '')} data-testid="knight-fly-activate" data-badge={actL.length} disabled={actL.length === 0} title="Activate Knight — 1 grain" onClick={() => runAct(actL)}>
                  <BarIcon k="activate" /><span className="bbadge">{actL.length}</span><span className="fl">Activate</span>
                </button>
                <button type="button" role="menuitem" className={'ftile' + (proL.length ? ' go' : '')} data-testid="knight-fly-upgrade" data-badge={proL.length} disabled={proL.length === 0} title="Upgrade Knight — 1 wool + 1 ore" onClick={() => runPro(proL)}>
                  <BarIcon k="upgrade" /><span className="bbadge">{proL.length}</span><span className="fl">Upgrade</span>
                </button>
                <button type="button" role="menuitem" className={'ftile' + (movL.length ? ' go' : '')} data-testid="knight-fly-move" data-badge={movL.length} disabled={movL.length === 0} title="Move Knight" onClick={runMove}>
                  <BarIcon k="move" /><span className="bbadge">{movL.length}</span><span className="fl">Move</span>
                </button>
              </div>
            )}
            {fly === 'imp' && imp && onImprove && (
              <div className="flyout ifly" role="menu" aria-label="City improvements" data-testid="improve-flyout">
                {imp.rows.map(r => {
                  const why = !imp.live ? (myTurn ? 'Roll first' : 'Wait for your turn') : !imp.hasCity ? 'Needs a city' : r.have < r.cost ? `Need ${r.cost} ${TRACK_LABEL[r.t].toLowerCase()}, have ${r.have}` : 'Needs a free city';
                  const label = `Improve ${TRACK_LABEL[r.t]} to level ${r.lvl + 1} — costs ${r.cost} ${RES_NAME[r.c]} (you have ${r.have})${r.takes ? ' — takes the metropolis' : ''}`;
                  return (
                    <button key={r.t} type="button" role="menuitem" className={'ftile imp' + (r.can ? ' go' : '')} data-testid={`improve-fly-${r.t}`} data-level={r.lvl} disabled={!r.can} title={r.can ? label : why} aria-label={label}
                      style={{ ['--tc' as string]: TRACK_COLOR[r.t] }} onClick={() => { onImprove(r); setFly(null); }}>
                      <span className="fi" aria-hidden="true">{TRACK_EMOJI[r.t]}</span>
                      <span className="imp-pips" aria-label={`${TRACK_LABEL[r.t]} level ${r.lvl} of 5`}>{[1, 2, 3, 4, 5].map(n => <i key={n} className={n <= r.lvl ? 'on' : ''} />)}</span>
                      <span className="fnext">{r.lvl >= 5 ? 'Max' : <>{RES_ICON[r.c]}<b className={r.have < r.cost ? 'short' : ''}>{r.have}/{r.cost}</b></>}</span>
                      <span className="fl">{TRACK_LABEL[r.t]}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <div className="arow mainrow">
          <button type="button" className="btile" data-testid="open-trade" aria-label="Trade" title="Trade" disabled={s.phase !== 'main'} onClick={openTrade}>
            <BarIcon k="trade" /><span className="btip" role="tooltip"><b>Trade</b><small>Bank, ports or another player</small></span>
          </button>
          {!ck && (
            <button type="button" className={'btile' + (devWhy ? ' blocked' : '')} data-testid="buy-dev" aria-disabled={!!devWhy} aria-label={`Development card — costs ${cost(COSTS.dev)}`} title={`Development card — costs ${cost(COSTS.dev)} · ${s.devDeckCount} left`}
              onClick={() => { if (devWhy) note(devWhy); else { act({ type: 'buyDev' }); setFly(null); } }}>
              <BarIcon k="dev" /><span className="bbadge" aria-hidden="true">{s.devDeckCount}</span>
              <span className="btip" role="tooltip"><b>Development card</b><Cost c={COSTS.dev} /></span>
            </button>
          )}
          {kinds.map(([k, l, icon]) => buildBtn(k, l, icon))}
          {moveShip && (
            <button type="button" className={'btile' + (mode === 'moveShip' ? ' on' : '') + (moveShip.why ? ' blocked' : '')} data-testid="move-ship" aria-disabled={!!moveShip.why} aria-pressed={mode === 'moveShip'} aria-label="Move ship" title={moveShip.why || 'Move ship (free, once per turn)'} onClick={() => { if (moveShip.why) note(moveShip.why); else { moveShip.on(); setFly(null); } }}>
              <BarIcon k="moveship" />
              <span className="btip" role="tooltip"><b>Move ship</b><small>Free, one per turn</small></span>
            </button>
          )}
          <button type="button" className={'btile end' + (canEnd ? ' go' : '') + (pulse ? ' pulse' : '') + (warnEnd ? ' warn' : '')} data-testid={sbp ? 'sbp-skip' : 'end-turn'} aria-label={endLabel} title={endLabel} disabled={!canEnd} onClick={() => act({ type: 'endTurn' })}>
            <BarIcon k={canEnd && !sbp ? 'go' : 'end'} />
            <span className="btip" role="tooltip"><b>{endLabel}</b></span>
          </button>
        </div>
      </div>
    </div>
  );
}

const PIPS: Record<number, number[][]> = { 1: [[50, 50]], 2: [[27, 27], [73, 73]], 3: [[27, 27], [50, 50], [73, 73]], 4: [[27, 27], [73, 27], [27, 73], [73, 73]], 5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]], 6: [[27, 24], [73, 24], [27, 50], [73, 50], [27, 76], [73, 76]] };
function Die({ v, t = 0, red, roll }: { v: number; t?: number; red?: boolean; roll?: boolean }) {
  return (
    <span className={'die' + (roll ? ' roll' : '')} data-v={v} style={{ ['--t' as string]: `${t}deg` } as React.CSSProperties}>
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        {(PIPS[v] ?? []).map(([x, y], i) => <g key={i}><circle cx={x} cy={y + 2} r="10.500" fill="#fff" opacity=".7" /><circle cx={x} cy={y} r="10" fill={red ? '#c62828' : '#2a2216'} /><circle cx={x - 3} cy={y - 3} r="3" fill="#fff" opacity=".28" /></g>)}
      </svg>
    </span>
  );
}
function Dice({ d, ev }: { d: [number, number]; ev?: string | null }) {
  const f = useDiceShuffle(d); // rattles through random faces for ~0.5 s, then shows the real roll (the total is always the real one)
  return <div className="dice" data-testid="dice" title={`${d[0] + d[1]}`} aria-label={`Rolled ${d[0]} and ${d[1]}, total ${d[0] + d[1]}`}><Die v={f[0]} t={-6} red={ev !== undefined} roll /><Die v={f[1]} t={5} roll /><b>{d[0] + d[1]}</b>{ev ? <EventDie face={ev} red={d[0]} /> : null}</div>;
}

function TradeBanner({ s, me, act, onCounter }: { s: ClientState; me: number | null; act: (a: Action) => void; onCounter: () => void }) {
  const [col, setCol] = useState(false);
  const t = s.trade; if (!t) return null;
  const from = s.players[t.from];
  const chev = <button className="tb-chev" data-testid="trade-collapse" aria-label={col ? 'Expand offer' : 'Collapse offer'} aria-expanded={!col} onClick={() => setCol(!col)}>{col ? '▾' : '▴'}</button>;
  if (me === t.from) {
    return (
      <div className="tradeban mine" data-testid="trade-mine">
        <div className="tb-head tb-one"><div className="tb-line"><b>Offer</b><span className="tb-arrow red" aria-label="you give">⬆</span><CardRow h={t.give} small /><span className="tb-arrow green" aria-label="you get">⬇</span><CardRow h={t.get} small /></div>{chev}</div>
        {!col && <>
          <div className="tb-resps tb-inline">
            {t.to.map(p => {
              const r = t.responses[p];
              return (
                <div key={p} className="resp" style={{ borderLeftColor: s.players[p].color }}><b><span className="dot" style={{ background: s.players[p].color }} />{s.players[p].name.replace(/ \(bot\)$/, '')}</b>
                  {!r && <span className="hint">…</span>}
                  {r?.kind === 'reject' && <span className="no">declined</span>}
                  {r?.kind === 'accept' && <><span className="yes">accepted</span><button className="cta sm tb-yes" data-testid={`confirm-${p}`} onClick={() => act({ type: 'confirmTrade', with: p })}>Trade</button></>}
                  {r?.kind === 'counter' && <><span className="yes">counter: <CardRow h={r.give!} small /> ⇄ <CardRow h={r.get!} small /></span><button className="cta sm tb-yes" data-testid={`confirm-${p}`} onClick={() => act({ type: 'confirmTrade', with: p })}>Accept</button></>}
                </div>
              );
            })}
            <button className="link tb-cancel" data-testid="cancel-trade" onClick={() => act({ type: 'cancelTrade' })}>Cancel offer</button>
          </div>
        </>}
      </div>
    );
  }
  if (me === null || !t.to.includes(me)) { // spectators and players not asked: watch the offer read-only
    const nm = (p: number) => s.players[p].name.replace(/ \(bot\)$/, '');
    return (
      <div className="tradeban watching" data-testid="trade-watch">
        <div className="tb-head tb-one"><div className="tb-line"><span className="dot" style={{ background: from.color }} aria-label={from.name} /><b className="tb-from">{nm(t.from)}</b><span className="tb-arrow red" aria-label="gives">⬆</span><CardRow h={t.give} small /><span className="tb-arrow green" aria-label="wants">⬇</span><CardRow h={t.get} small /></div>{chev}</div>
        {!col && <div className="tb-resps tb-inline">
          {t.to.map(p => { const r = t.responses[p]; return (
            <div key={p} className="resp" style={{ borderLeftColor: s.players[p].color }}><b><span className="dot" style={{ background: s.players[p].color }} />{nm(p)}</b>
              {!r && <span className="hint">…</span>}
              {r?.kind === 'reject' && <span className="no">declined</span>}
              {r?.kind === 'accept' && <span className="yes">accepted</span>}
              {r?.kind === 'counter' && <span className="yes">counter: <CardRow h={r.give!} small /> ⇄ <CardRow h={r.get!} small /></span>}
            </div>); })}
        </div>}
      </div>
    );
  }
  const r = t.responses[me]; const hand = allCards(s.players[me]);
  const need = kindsOf(s).filter(k => hand[k] < (t.get[k] ?? 0));
  const can = need.length === 0;
  const hasCards = Object.values(hand).some(n => n > 0); // nothing to counter with → no Counter button
  const pending = !r; // still my decision
  const line = <div className="tb-line"><span className="dot" style={{ background: from.color }} aria-label={from.name} /><b className="tb-from">{from.name.replace(/ \(bot\)$/, '')}</b><span className="tb-arrow green" aria-label="you get" data-testid="trade-row-get">⬇</span><CardRow h={t.give} small /><span className="tb-arrow red" aria-label="you give" data-testid="trade-row-give">⬆</span><CardRow h={t.get} small /></div>;
  const counterBtn = hasCards && <button className="tb-ic tb-counter" data-testid="trade-counter" aria-label="Counter offer" title="Counter" onClick={onCounter}>⇄</button>;
  return (
    <div className="tradeban incoming" data-testid="trade-incoming">
      <div className="tb-head tb-one">{line}
        {!r && <div className="tb-actions">
          <button className="tb-ic tb-yes" data-testid="trade-accept" aria-label="Accept offer" title="Accept" disabled={!can} onClick={() => act({ type: 'respondTrade', player: me, response: 'accept' })}>✓</button>
          <button className="tb-ic tb-no" data-testid="trade-decline" aria-label="Decline offer" title="Decline" onClick={() => act({ type: 'respondTrade', player: me, response: 'reject' })}>✕</button>
          {counterBtn}
        </div>}
        {r && r.kind === 'reject' && r.auto && counterBtn && <div className="tb-actions">{counterBtn}</div>}
        {chev}</div>
      {!col && <>
        {!r && !can && <div className="tb-need" data-testid="trade-incoming-reason">You need {need.map(k => `${(t.get[k] ?? 0) - hand[k]} more ${RES_NAME[k]}`).join(', ')} to accept.</div>}
        {r && (r.kind === 'reject' && r.auto
          ? <div className="tb-wait" data-testid="trade-incoming-auto">You don't have the cards {from.name} asked for — auto-declined.</div>
          : <div className="tb-wait">You {r.kind === 'accept' ? 'accepted' : r.kind === 'reject' ? 'declined' : 'countered'} — waiting for {from.name}.</div>)}
      </>}
    </div>
  );
}

/** One tappable card face for the trade composer: tap = +1, long-press / right-click / the − dot = −1. Shows the chosen count and (give side) what you hold. */
function TCard({ r, slug, n, have, badge, sub, disabled, onAdd, onSub }: { r: CardKind; slug: string; n: number; have?: number; badge?: string; sub?: string; disabled?: boolean; onAdd: () => void; onSub: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null); const longed = useRef(false);
  const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  return (
    <div className={'tc' + (n > 0 ? ' on' : '') + (disabled ? ' off' : '')} data-testid={`tc-${slug}-${r}`} data-count={n}>
      <button type="button" className="tc-face" disabled={disabled} aria-label={`${slug === 'give' ? 'Give' : 'Get'} ${RES_NAME[r]}${have !== undefined ? ` — you have ${have}` : ''}${n ? `, ${n} chosen` : ''}`}
        onPointerDown={() => { longed.current = false; clear(); if (n > 0) timer.current = setTimeout(() => { longed.current = true; onSub(); }, 480); }}
        onPointerUp={clear} onPointerLeave={clear} onPointerCancel={clear}
        onContextMenu={e => { e.preventDefault(); if (n > 0) onSub(); }}
        onClick={() => { if (longed.current) { longed.current = false; return; } onAdd(); }}>
        <Card r={r} small />
        {n > 0 && <span className="tc-n" data-testid={`${slug}-${r}-count`}>{n}</span>}
        {badge && <span className={'tc-rate r' + badge[0]}>{badge}</span>}
        {have !== undefined && <span className="tc-have" data-testid={`${slug}-have-${r}`}>{have}</span>}
        {sub && <span className="tc-have">{sub}</span>}
      </button>
      {n > 0 && <button type="button" className="tc-minus" data-testid={`${slug}-${r}-minus`} aria-label={`One less ${RES_NAME[r]}`} onClick={onSub}>−</button>}
    </div>
  );
}

function TradeComposer({ s, me, hand, counter, preset, act, onClose }: { s: ClientState; me: number; hand: Cards; counter: boolean; preset?: CardKind | null; act: (a: Action) => void; onClose: () => void }) {
  const t = s.trade;
  const myTurn = s.current === me;
  const kinds = kindsOf(s);
  const bankOnly = !counter && myTurn && s.pp?.part === 2; // Paired Players: player 2 trades with the bank only
  // counter mode: I give what the proposer asked for (t.get) and get what they offered (t.give) by default.
  // opened from a hand card: that resource is preselected as the give side (1 card, or the bank ratio).
  const [give, setGive] = useState<Partial<Cards>>(counter && t ? t.get : preset ? { [preset]: 1 } : {});
  const [get, setGet] = useState<Partial<Cards>>(counter && t ? t.give : {});
  const [to, setTo] = useState<number[]>([]);
  const others = s.players.filter(p => p.id !== me);
  const rates = {} as Record<CardKind, number>;
  for (const r of kinds) rates[r] = s.ck ? ckBankRatio(s as unknown as GameState, me, r) : tradeRatio(s, me, r as Resource);
  const bankLeft = (r: CardKind) => ((COMMODITIES as string[]).includes(r) ? s.ck?.supply[r as 'paper'] ?? 0 : s.bank[r as Resource]);
  const pending = !counter && t && t.from === me ? t : null;

  // --- validation ---
  const giveTotal = sum(give), getTotal = sum(get);
  const short = kinds.filter(r => (give[r] ?? 0) > hand[r]);
  const overlap = kinds.find(r => (give[r] ?? 0) > 0 && (get[r] ?? 0) > 0);
  let reason = '';
  if (counter && !t) reason = 'That offer is no longer open';
  else if (!counter && !myTurn) reason = 'You can only trade on your turn';
  else if (giveTotal < 1) reason = 'Tap cards to give';
  else if (getTotal < 1) reason = 'Tap cards to get';
  else if (short.length) reason = `You only have ${short.map(r => `${hand[r]} ${RES_NAME[r]}`).join(', ')}`;
  else if (overlap) reason = `Can't give and get ${RES_NAME[overlap]}`;
  const submit = () => {
    if (counter) act({ type: 'respondTrade', player: me, response: 'counter', give: get, get: give }); // convert to proposer's perspective
    else act({ type: 'proposeTrade', give, get, to });
    onClose();
  };
  // Unified composer: if give/get exactly forms a valid bank/port trade for me, offer a one-tap bank button.
  // Valid = one give type, qty = my rate x k, get = k cards of other types, bank stocked, I hold the cards.
  const giveKind = kinds.filter(r => (give[r] ?? 0) > 0);
  let bankN = 0, bankRate = 0;
  if (!counter && myTurn && s.phase === 'main' && giveKind.length === 1 && getTotal > 0 && !reason) {
    const g = giveKind[0], rate = rates[g], n = give[g] ?? 0;
    if (n % rate === 0 && n / rate === getTotal && kinds.every(r => (get[r] ?? 0) === 0 || (r !== g && bankLeft(r) >= (get[r] ?? 0)))) { bankN = n / rate; bankRate = rate; }
  }
  const bankOk = bankN > 0;
  const bankSubmit = () => {
    const g = giveKind[0], gets = Object.fromEntries(kinds.filter(r => (get[r] ?? 0) > 0).map(r => [r, get[r]!])) as Partial<Record<CardKind, number>>;
    act({ type: 'bankTrade', give: g, get: Object.keys(gets)[0] as CardKind, gets });
    setGive({}); setGet({});
  };
  const bump = (h: Partial<Cards>, set: (h: Partial<Cards>) => void, r: CardKind, d: number, cap?: number) => set({ ...h, [r]: Math.max(0, Math.min(cap ?? 99, (h[r] ?? 0) + d)) });
  const toggleTo = (id: number) => {
    const cur = to.length === 0 ? others.map(p => p.id) : to;
    const nx = cur.includes(id) ? (to.length === 0 ? [id] : cur.filter(x => x !== id)) : [...cur, id];
    setTo(nx.length === 0 || nx.length === others.length ? [] : nx);
  };
  const chips = (h: Partial<Cards>, set: (h: Partial<Cards>) => void, slug: string) => kinds.filter(r => (h[r] ?? 0) > 0).map(r => (
    <button type="button" key={r} className="tr-sumchip" data-testid={`sum-${slug}-${r}`} aria-label={`Remove one ${RES_NAME[r]}`} onClick={() => set({ ...h, [r]: (h[r] ?? 0) - 1 })}><Card r={r} small /><b>×{h[r]}</b></button>
  ));

  if (pending) {
    return (
      <div className="tsheet" data-testid="trade-modal"><div className="trade-panel compact" data-tab="pending">
        <div className="tr-head"><b className="tr-title">Your offer</b><span className="tr-sumline" data-testid="trade-pending">give <CardRow h={pending.give} small /> get <CardRow h={pending.get} small /></span>
          <button className="tr-close" data-testid="trade-close" aria-label="Close trade" onClick={onClose}>✕</button></div>
        {pending.to.map(p => {
          const r = pending.responses[p];
          return (
            <div key={p} className="tr-pending-row" data-testid={`pending-${p}`}><span className="dot" style={{ background: s.players[p].color }} /><b>{s.players[p].name}</b>
              {!r && <span className="tr-wait">thinking…</span>}
              {r?.kind === 'reject' && <span className="tr-no">declined</span>}
              {r?.kind === 'accept' && <><span className="tr-yes">accepted</span><button className="cta sm" data-testid={`trade-confirm-${p}`} onClick={() => act({ type: 'confirmTrade', with: p })}>Trade</button></>}
              {r?.kind === 'counter' && <><span className="tr-yes">counter: give <CardRow h={r.give!} small /> get <CardRow h={r.get!} small /></span><button className="cta sm" data-testid={`trade-confirm-${p}`} onClick={() => act({ type: 'confirmTrade', with: p })}>Accept</button></>}
            </div>
          );
        })}
        <div className="tr-btns"><button className="tr-cancel2" data-testid="trade-cancel" onClick={() => act({ type: 'cancelTrade' })}>Cancel offer</button></div>
      </div></div>
    );
  }

  const giveKinds = kinds, getKinds = kinds;
  const rowCls = 'tr-cards n' + kinds.length;
  return (
    <div className="tsheet" data-testid="trade-modal"><div className="trade-panel compact" data-tab={counter ? 'counter' : bankOnly ? 'bankonly' : 'trade'}>
      <div className="tr-head">
        <b className="tr-title">{counter && t ? `Counter to ${s.players[t.from].name}` : bankOnly ? 'Trade with the bank' : 'Trade'}</b>
        <button className="tr-close" data-testid="trade-close" aria-label="Close trade" onClick={onClose}>✕</button>
      </div>

      <div className="tr-line" data-testid="step-give"><span className="tr-lbl">Give</span>
        <div className={rowCls}>
          {giveKinds.map(r => (
            <TCard key={r} r={r} slug="give" n={give[r] ?? 0} have={hand[r]} badge={counter ? undefined : `${rates[r]}:1`} disabled={hand[r] < 1 || (get[r] ?? 0) > 0 || ((give[r] ?? 0) >= hand[r])}
              onAdd={() => bump(give, setGive, r, 1, hand[r])} onSub={() => bump(give, setGive, r, -1)} />
          ))}
        </div>
      </div>
      <div className="tr-line" data-testid="step-get"><span className="tr-lbl">Get</span>
        <div className={rowCls}>
          {getKinds.map(r => (
            <TCard key={r} r={r} slug="get" n={get[r] ?? 0} disabled={(give[r] ?? 0) > 0}
              onAdd={() => bump(get, setGet, r, 1)} onSub={() => bump(get, setGet, r, -1)} />
          ))}
        </div>
      </div>

      <div className="tr-sum" data-testid="trade-summary">
        {giveTotal + getTotal > 0 ? (<>
          <span className="tr-side">{chips(give, setGive, 'give')}</span>
          <span className="tr-swap" aria-hidden="true">⇄</span>
          <span className="tr-side">{chips(get, setGet, 'get')}</span>
        </>) : <span className="tr-hint2">{bankOnly ? 'Tap cards to give, then cards to get' : 'Tap a card to give, then one to get'}</span>}
        {reason && giveTotal + getTotal > 0 && <span className="tr-reason2" data-testid="trade-reason">{reason}</span>}
        {bankOnly && !reason && !bankOk && <span className="tr-reason2" data-testid="bank-reason">{giveKind.length !== 1 ? 'Give one kind of card' : `Give ${rates[giveKind[0]]} per card you get`}</span>}
      </div>

      <div className="tr-btns">
        {!counter && !bankOnly && others.length > 0 && (
          <div className="tr-to" data-testid="trade-targets" aria-label="Send offer to">
            {others.map(p => {
              const on = to.length === 0 || to.includes(p.id);
              return <button type="button" key={p.id} className={'tr-dot' + (on ? ' on' : '')} style={{ ['--pc' as string]: p.color } as React.CSSProperties} data-testid={`to-${p.id}`} aria-pressed={on} aria-label={`Offer to ${p.name}`} title={p.name} onClick={() => toggleTo(p.id)}>{p.name.slice(0, 1).toUpperCase()}</button>;
            })}
          </div>
        )}
        <span className="tr-spacer" />
        {!bankOk && <button className="tr-cancel2" data-testid="trade-dismiss" onClick={onClose}>Cancel</button>}
        {!bankOnly && <button className={bankOk ? 'tr-cancel2 tr-alt' : 'tr-cta'} data-testid="trade-send" disabled={!!reason} onClick={submit}>{counter ? 'Counter' : bankOk ? 'Propose to players' : 'Propose'}</button>}
        {(bankOk || bankOnly) && <button className="tr-cta tr-bank" data-testid="bank-send" disabled={!bankOk} onClick={bankSubmit}>{bankOk ? `Trade with bank (${bankRate}:1)${bankN > 1 ? ` ×${bankN}` : ''}` : 'Trade with bank'}</button>}
      </div>
    </div></div>
  );
}

function DiscardModal({ owe, hand, act, me }: { owe: number; hand: Hand; act: (a: Action) => void; me: number }) {
  const [sel, setSel] = useState<Partial<Hand>>({});
  const n = sum(sel);
  return (
    <div className="modal" data-testid="discard-modal"><div className="panel wide dsc-panel">
      <h3>Rolled a 7 — discard {owe} cards <span className="hint">({n}/{owe})</span></h3>
      <div className="dsc-row">{RESOURCES.map(r => {
        const s = sel[r] ?? 0;
        return (
          <div key={r} className={'dsc-t' + (s ? ' picked' : '')}>
            <button type="button" className="dsc-card" data-testid={`discard-${r}-plus`} disabled={hand[r] === 0 || s >= hand[r] || n >= owe} aria-label={`Discard one ${RES_NAME[r]}`} onClick={() => setSel({ ...sel, [r]: s + 1 })}>
              <Card r={r} n={hand[r] - s} dim={hand[r] === 0} />
            </button>
            {s > 0 && <button type="button" className="dsc-badge" data-testid={`discard-${r}-minus`} aria-label={`Keep one ${RES_NAME[r]}`} onClick={() => setSel({ ...sel, [r]: s - 1 })}>−{s}</button>}
          </div>);
      })}</div>
      <button className="cta dsc-go" data-testid="discard-go" disabled={n !== owe} onClick={() => act({ type: 'discard', player: me, cards: sel })}>{n === owe ? 'Discard' : `Pick ${owe - n} more`}</button>
    </div></div>
  );
}

/** Seafarers gold field: pick `owe` resources from the bank (limited to what the bank still holds). */
function GoldModal({ aqueduct, owe, bank, act, me }: { aqueduct?: boolean; owe: number; bank: Hand; act: (a: Action) => void; me: number }) {
  const [sel, setSel] = useState<Partial<Hand>>({});
  const n = sum(sel);
  return (
    <div className="modal" data-testid="gold-modal"><div className="panel wide">
      <h3>{aqueduct ? '🏛️ Aqueduct! Pick' : '🪙 Gold! Pick'} {owe} resource{owe > 1 ? 's' : ''} <span className="hint">({n}/{owe})</span></h3>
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
  const el = (
    <div className="modal topsheet" data-testid="dev-pick" onClick={onClose}><div className="panel" onClick={e => e.stopPropagation()}>
      <div className="mh"><h3>{kind === 'monopoly' ? 'Monopoly: pick a resource' : `Year of Plenty: pick ${need - picks.length} more`}</h3><button className="link" onClick={onClose}>✕</button></div>
      <div className="row">{RESOURCES.map(r => <Card key={r} r={r} onClick={() => choose(r)} />)}</div>
    </div></div>
  );
  return typeof document === 'undefined' ? el : createPortal(el, document.body);
}

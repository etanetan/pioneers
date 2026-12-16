// Headless websocket client for QA: joins a room with a session token and plays simply (build when possible, else end turn).
// usage: tsx scripts/wsbot.ts <ROOM> <sessionToken> [wsUrl]
import WebSocket from 'ws';
import { COSTS, RESOURCES, goldDue, legalRoad, legalSetupRoad, legalSetupSettlement, legalSettlement, robberHexes, setupPlayer, tradeRatio } from '../src/engine';

import type { Action, ClientState } from '../src/engine';
const [code, token, url = 'ws://127.0.0.1:4000'] = process.argv.slice(2);
const ws = new WebSocket(url, { headers: { cookie: `pid=${token}` } });

const afford = (h: Record<string, number>, c: Record<string, number | undefined>) => RESOURCES.every(r => h[r] >= (c[r] ?? 0));

let failed = new Set<string>(); let failTurn = -1; let lastType = '';
function decide(s: ClientState, me: number): Action | null {
  if (s.turn !== failTurn) { failed = new Set(); failTurn = s.turn; }
  const hand = s.players[me].hand!;
  const setupP = setupPlayer(s as any);
  const actor = (s.phase === 'discard' || s.phase === 'gold') ? me : s.phase === 'setup' ? setupP : s.current;
  if (s.phase === 'discard' && !s.discards[me]) return null;
  if (s.phase === 'gold' && !(s.sf.gold[me] > 0 && goldDue(s as any, me) > 0)) return null;
  if (actor !== me) { return s.trade && s.trade.to.includes(me) && !s.trade.responses[me] ? { type: 'respondTrade', player: me, response: 'reject' } : null; }
  if (s.phase === 'main') {
    const v = s.board.vertices.find(v => s.buildings[v.id]?.owner === me && s.buildings[v.id]!.kind === 'settlement');
    if (v && afford(hand, COSTS.city) && !failed.has('buildCity')) return { type: 'buildCity', vertex: v.id };
    const sv = s.board.vertices.find(v => legalSettlement(s, me, v.id, true));
    if (sv && afford(hand, COSTS.settlement) && !failed.has('placeSettlement')) return { type: 'placeSettlement', vertex: sv.id };
    const re = s.board.edges.find(e => legalRoad(s, me, e.id));
    if (re && afford(hand, COSTS.road) && hand.brick + hand.lumber >= 4 && s.roads.filter(r => r === me).length < 9 && !failed.has('placeRoad')) return { type: 'placeRoad', edge: re.id };
    if (afford(hand, COSTS.dev) && s.devDeckCount > 0 && !failed.has('buyDev')) return { type: 'buyDev' };
    if (!failed.has('bankTrade')) {
      const want = hand.grain < 2 ? 'grain' : 'ore';
      const give = RESOURCES.find(r => r !== want && r !== 'grain' && r !== 'ore' && hand[r] >= tradeRatio(s, me, r)) ?? RESOURCES.find(r => r !== want && hand[r] >= tradeRatio(s, me, r) + (r === 'grain' || r === 'ore' ? 3 : 0));
      if (give && s.bank[want] > 0) return { type: 'bankTrade', give, get: want };
    }
  }
  const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
  switch (s.phase) {
    case 'setup': {
      if (s.setup.step === 'settlement') return { type: 'placeSettlement', vertex: pick(s.board.vertices.filter(v => legalSetupSettlement(s as any, me, v.id))).id };
      const lv = s.setup.lastVertex!;
      const roads = s.board.vertices[lv].edges.filter(e => legalSetupRoad(s as any, e));
      return roads.length ? { type: 'placeRoad', edge: pick(roads) } : { type: 'placeShip', edge: pick(s.board.vertices[lv].edges.filter(e => s.sf.ships[e] === null && s.roads[e] === null)) };
    }
    case 'gold': {
      const n = goldDue(s as any, me); const cards: Record<string, number> = {}; const left = { ...s.bank } as Record<string, number>;
      for (let i = 0; i < n; i++) { const r = pick(RESOURCES.filter(r => left[r] > 0)); left[r]--; cards[r] = (cards[r] ?? 0) + 1; }
      return { type: 'chooseGold', player: me, cards };
    }
    case 'roll': return { type: 'roll' };
    case 'discard': {
      let owe = s.discards[me]; const h = { ...hand }; const cards: Record<string, number> = {};
      while (owe-- > 0) { const r = pick(RESOURCES.filter(r => h[r] > 0)); h[r]--; cards[r] = (cards[r] ?? 0) + 1; }
      return { type: 'discard', player: me, cards };
    }
    case 'robber': {
      if (s.robber < 0) return { type: 'moveRobber', hex: 0 };
      const hex = s.board.hexes[pick(robberHexes(s as any))];
      const vic = [...new Set(hex.vertices.map(v => s.buildings[v]).filter(b => b && b.owner !== me && s.players[b.owner].handCount > 0).map(b => b!.owner))];
      return { type: 'moveRobber', hex: hex.id, victim: vic.length ? pick(vic) : undefined };
    }
    case 'roadBuilding': { const e = s.board.edges.filter(e => legalRoad(s, me, e.id)); return e.length ? { type: 'placeRoad', edge: pick(e).id } : { type: 'endTurn' }; }
    case 'main': return { type: 'endTurn' };
  }
  return null;
}

ws.on('open', () => ws.send(JSON.stringify({ t: 'sub', code })));
let lastRoom: any = null;
function act(room: any) {
  const s: ClientState | null = room.game; const me: number | null = room.mySeat;
  if (!s || me === null || s.phase === 'over') return;
  const a = decide(s, me);
  if (!a) return;
  lastType = a.type;
  setTimeout(() => ws.send(JSON.stringify({ t: 'action', action: a })), 30);
}
ws.on('message', raw => {
  const m = JSON.parse(String(raw));
  if (m.t === 'error') { console.log('err', m.error); failed.add(lastType); if (lastRoom) act(lastRoom); return; }
  if (m.t !== 'room') return;
  const room = m.room; const s: ClientState | null = room.game; const me: number | null = room.mySeat;
  if (!s || me === null || s.phase === 'over') { if (s?.phase === 'over') { console.log('game over, winner', s.players[s.winner!].name); process.exit(0); } return; }
  const a = decide(s, me);
  lastRoom = room; act(room);
});
ws.on('close', () => process.exit(1));

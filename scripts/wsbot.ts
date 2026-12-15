// Headless websocket client for QA: joins a room with a session token and plays simply (build when possible, else end turn).
// usage: tsx scripts/wsbot.ts <ROOM> <sessionToken> [wsUrl]
import WebSocket from 'ws';
import { COSTS, RESOURCES, legalRoad, legalSettlement } from '../src/engine';

import type { Action, ClientState } from '../src/engine';
const [code, token, url = 'ws://127.0.0.1:4000'] = process.argv.slice(2);
const ws = new WebSocket(url, { headers: { cookie: `pid=${token}` } });

const afford = (h: Record<string, number>, c: Record<string, number | undefined>) => RESOURCES.every(r => h[r] >= (c[r] ?? 0));

function decide(s: ClientState, me: number): Action | null {
  const hand = s.players[me].hand!;
  const setupP = s.setup.index < s.players.length ? s.setup.index : 2 * s.players.length - 1 - s.setup.index;
  const actor = (s.phase === 'discard') ? me : s.phase === 'setup' ? setupP : s.current;
  if (s.phase === 'discard' && !s.discards[me]) return null;
  if (actor !== me) { return s.trade && s.trade.to.includes(me) && !s.trade.responses[me] ? { type: 'respondTrade', player: me, response: 'reject' } : null; }
  if (s.phase === 'main') {
    const v = s.board.vertices.find(v => s.buildings[v.id]?.owner === me && s.buildings[v.id]!.kind === 'settlement');
    if (v && afford(hand, COSTS.city)) return { type: 'buildCity', vertex: v.id };
    const sv = s.board.vertices.find(v => legalSettlement(s, me, v.id, true));
    if (sv && afford(hand, COSTS.settlement)) return { type: 'placeSettlement', vertex: sv.id };
    const re = s.board.edges.find(e => legalRoad(s, me, e.id));
    if (re && afford(hand, COSTS.road) && hand.brick + hand.lumber >= 4) return { type: 'placeRoad', edge: re.id };
    if (afford(hand, COSTS.dev) && s.devDeckCount > 0) return { type: 'buyDev' };
  }
  const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
  switch (s.phase) {
    case 'setup': {
      if (s.setup.step === 'settlement') return { type: 'placeSettlement', vertex: pick(s.board.vertices.filter(v => legalSettlement(s, me, v.id, false))).id };
      return { type: 'placeRoad', edge: pick(s.board.vertices[s.setup.lastVertex!].edges.filter(e => s.roads[e] === null)) };
    }
    case 'roll': return { type: 'roll' };
    case 'discard': {
      let owe = s.discards[me]; const h = { ...hand }; const cards: Record<string, number> = {};
      while (owe-- > 0) { const r = pick(RESOURCES.filter(r => h[r] > 0)); h[r]--; cards[r] = (cards[r] ?? 0) + 1; }
      return { type: 'discard', player: me, cards };
    }
    case 'robber': {
      const hex = pick(s.board.hexes.filter(h => h.id !== s.robber));
      const vic = [...new Set(hex.vertices.map(v => s.buildings[v]).filter(b => b && b.owner !== me && s.players[b.owner].handCount > 0).map(b => b!.owner))];
      return { type: 'moveRobber', hex: hex.id, victim: vic.length ? pick(vic) : undefined };
    }
    case 'roadBuilding': { const e = s.board.edges.filter(e => legalRoad(s, me, e.id)); return e.length ? { type: 'placeRoad', edge: pick(e).id } : { type: 'endTurn' }; }
    case 'main': return { type: 'endTurn' };
  }
  return null;
}

ws.on('open', () => ws.send(JSON.stringify({ t: 'sub', code })));
ws.on('message', raw => {
  const m = JSON.parse(String(raw));
  if (m.t === 'error') { console.log('err', m.error); return; }
  if (m.t !== 'room') return;
  const room = m.room; const s: ClientState | null = room.game; const me: number | null = room.mySeat;
  if (!s || me === null || s.phase === 'over') { if (s?.phase === 'over') { console.log('game over, winner', s.players[s.winner!].name); process.exit(0); } return; }
  const a = decide(s, me);
  if (a) setTimeout(() => ws.send(JSON.stringify({ t: 'action', action: a })), 30);
});
ws.on('close', () => process.exit(1));

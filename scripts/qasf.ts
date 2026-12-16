// QA harness for the Seafarers UI (needs the servers running, ideally with PIONEERS_DEBUG=1 and a scratch DB_PATH).
// Creates guests + a room for <scenario>, starts it, and keeps the OTHER seats playing passively (roll, resolve gold/discard/steal, end turn)
// so a browser can play seat A. Setup of seat A is auto-played unless --human-setup is given.
// usage: tsx scripts/qasf.ts <scenario> [--human-setup] [--players 3] [--api http://127.0.0.1:4000] [--passive-a]
//   prints {"code","token","seat","name"} for the browser seat (set cookie pid=<token> on the web origin, open /room/<code>).
//   --passive-a: seat A is also driven by the harness once setup is over (use with the debug backdoor when only the log/UI matters)
import WebSocket from 'ws';
import { writeFileSync } from 'node:fs';
import { RESOURCES, goldDue, legalSetupRoad, legalSetupSettlement, legalSetupShip, robberHexes, setupPlayer } from '../src/engine';
import type { Action, ClientState } from '../src/engine';

const argv = process.argv.slice(2);
const scenario = argv[0] ?? 'pirates';
const flag = (n: string) => argv.includes(n);
const opt = (n: string, d: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const API = opt('--api', 'http://127.0.0.1:4000'); const WS = API.replace('http', 'ws');
const players = Number(opt('--players', '3'));

async function guest(name: string): Promise<{ token: string }> {
  const r = await fetch(`${API}/api/guest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
  const token = /pid=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')?.[1]; if (!token) throw new Error('no session');
  return { token };
}
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

function decide(s: ClientState, me: number, auto: boolean): Action | null {
  const setupP = setupPlayer(s as any);
  const actor = (s.phase === 'discard' || s.phase === 'gold') ? me : s.phase === 'setup' ? setupP : s.current;
  if (s.phase === 'discard' && !s.discards[me]) return null;
  if (s.phase === 'gold' && !(s.sf.gold[me] > 0 && goldDue(s as any, me) > 0)) return null;
  if (actor !== me) return s.trade && s.trade.to.includes(me) && !s.trade.responses[me] ? { type: 'respondTrade', player: me, response: 'reject' } : null;
  if (!auto) return null;
  switch (s.phase) {
    case 'setup': {
      if (s.setup.step === 'settlement') return { type: 'placeSettlement', vertex: pick(s.board.vertices.filter(v => legalSetupSettlement(s as any, me, v.id))).id };
      const lv = s.setup.lastVertex!;
      const roads = s.board.vertices[lv].edges.filter(e => legalSetupRoad(s as any, e));
      if (roads.length) return { type: 'placeRoad', edge: pick(roads) };
      const ships = s.board.vertices[lv].edges.filter(e => legalSetupShip(s as any, e));
      return { type: 'placeShip', edge: pick(ships) };
    }
    case 'gold': {
      const n = goldDue(s as any, me); const cards: Record<string, number> = {}; const left = { ...s.bank } as Record<string, number>;
      for (let i = 0; i < n; i++) { const r = pick(RESOURCES.filter(r => left[r] > 0)); left[r]--; cards[r] = (cards[r] ?? 0) + 1; }
      return { type: 'chooseGold', player: me, cards };
    }
    case 'roll': return { type: 'roll' };
    case 'discard': {
      let owe = s.discards[me]; const h = { ...s.players[me].hand! }; const cards: Record<string, number> = {};
      while (owe-- > 0) { const r = pick(RESOURCES.filter(r => h[r] > 0)); h[r]--; cards[r] = (cards[r] ?? 0) + 1; }
      return { type: 'discard', player: me, cards };
    }
    case 'robber': {
      if (s.robber < 0) { const v = s.players.filter(p => p.id !== me && p.handCount > 0); return { type: 'moveRobber', hex: 0, victim: v.length ? pick(v).id : undefined }; }
      const hex = s.board.hexes[pick(robberHexes(s as any))];
      const vic = [...new Set(hex.vertices.map(v => s.buildings[v]).filter(b => b && b.owner !== me && s.players[b.owner].handCount > 0).map(b => b!.owner))];
      return { type: 'moveRobber', hex: hex.id, victim: vic.length ? pick(vic) : undefined };
    }
    case 'roadBuilding': case 'main': return { type: 'endTurn' };
  }
  return null;
}

function connect(code: string, token: string, auto: () => boolean, onRoom?: (r: any) => void) {
  const ws = new WebSocket(WS, { headers: { cookie: `pid=${token}` } });
  let me = -1;
  ws.on('open', () => ws.send(JSON.stringify({ t: 'sub', code })));
  ws.on('message', raw => {
    const m = JSON.parse(String(raw)); if (m.t !== 'room') return;
    const room = m.room; me = room.mySeat; onRoom?.(room);
    const s: ClientState | null = room.game; if (!s || me === null || s.phase === 'over') return;
    const isSetup = s.phase === 'setup';
    const a = decide(s, me, auto() || (isSetup && !flag('--human-setup')));
    if (a) setTimeout(() => ws.send(JSON.stringify({ t: 'action', action: a })), 60);
  });
  return ws;
}

(async () => {
  const A = await guest('QA-' + scenario.slice(0, 6));
  const names = ['Bea', 'Cy', 'Dee', 'Eli'];
  const others = await Promise.all(names.slice(0, players - 1).map(n => guest(n)));
  const r = await fetch(`${API}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: `pid=${A.token}` }, body: JSON.stringify({ scenario, maxPlayers: Math.max(3, players), bots: 0, isPublic: false }) });
  const { code } = await r.json() as { code: string };
  for (const o of others) await fetch(`${API}/api/rooms/${code}/join`, { method: 'POST', headers: { cookie: `pid=${o.token}` } });
  const conns = [connect(code, A.token, () => flag('--passive-a'), room => { if (room.mySeat !== null && !info.seat) { info.seat = room.mySeat; info.name = room.seats[room.mySeat].name; writeFile(); } })];
  for (const o of others) connect(code, o.token, () => true);
  const info: any = { code, token: A.token, scenario };
  const writeFile = () => writeFileSync(process.env.QASF_OUT ?? `${process.env.TMPDIR ?? '/tmp'}/qasf-${scenario}.json`, JSON.stringify(info));
  setTimeout(() => { conns[0].send(JSON.stringify({ t: 'start' })); }, 800);
  setTimeout(() => { writeFile(); console.log(JSON.stringify(info)); }, 1500);
})();

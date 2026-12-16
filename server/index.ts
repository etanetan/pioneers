import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { mkdirSync } from 'node:fs';
import { Store, User } from './db';
import { Hub, Room } from './hub';

const PORT = Number(process.env.PORT_SERVER ?? 4000);
mkdirSync('data', { recursive: true });
const store = new Store(process.env.DB_PATH ?? 'data/pioneers.db');
const hub = new Hub(store);

const cookieOf = (req: http.IncomingMessage, name: string) =>
  (req.headers.cookie ?? '').split(/;\s*/).map(c => c.split('=')).find(([k]) => k === name)?.[1];
const userOf = (req: http.IncomingMessage): User | null => store.sessionUser(cookieOf(req, 'pid'));

function send(res: http.ServerResponse, code: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(code, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}
async function readJson(req: http.IncomingMessage): Promise<any> {
  let b = ''; for await (const c of req) { b += c; if (b.length > 20000) throw new Error('too big'); }
  return b ? JSON.parse(b) : {};
}
const setCookie = (token: string) => ({ 'set-cookie': `pid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 90}` });
const publicUser = (u: User) => ({ id: u.id, name: u.name, isGuest: u.isGuest, games: u.games, wins: u.wins });

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://x'); const path = url.pathname; const m = req.method;
    const me = userOf(req);
    if (path === '/api/me') return send(res, 200, { user: me && publicUser(me) });
    if (path === '/api/guest' && m === 'POST') {
      const name = String((await readJson(req)).name ?? '').trim().slice(0, 20);
      if (!name) return send(res, 400, { error: 'Enter a name' });
      const u = store.createGuest(name);
      return send(res, 200, { user: publicUser(u) }, setCookie(store.newSession(u.id)));
    }
    if (path === '/api/register' && m === 'POST') {
      const b = await readJson(req); const r = store.register(String(b.username ?? ''), String(b.password ?? ''));
      if (typeof r === 'string') return send(res, 400, { error: r });
      return send(res, 200, { user: publicUser(r) }, setCookie(store.newSession(r.id)));
    }
    if (path === '/api/login' && m === 'POST') {
      const b = await readJson(req); const u = store.login(String(b.username ?? ''), String(b.password ?? ''));
      if (!u) return send(res, 401, { error: 'Wrong username or password' });
      return send(res, 200, { user: publicUser(u) }, setCookie(store.newSession(u.id)));
    }
    if (path === '/api/logout' && m === 'POST') {
      const t = cookieOf(req, 'pid'); if (t) store.endSession(t);
      return send(res, 200, {}, { 'set-cookie': 'pid=; Path=/; Max-Age=0' });
    }
    if (path === '/api/rooms/public') return send(res, 200, { rooms: hub.publicList() });
    if (process.env.PIONEERS_DEBUG === '1' && path === '/api/debug/patch' && m === 'POST') { // QA only: never enabled by default
      const b = await readJson(req); const r = hub.rooms.get(String(b.code).toUpperCase());
      if (!r?.state) return send(res, 404, { error: 'no game' });
      const st: any = r.state;
      for (const k of ['phase', 'current', 'devPlayedThisTurn', 'dice', 'afterRobber', 'robber']) if (k in b.patch) st[k] = b.patch[k];
      if (b.patch.bank) Object.assign(st.bank, b.patch.bank);
      if (b.patch.sf) for (const k of ['pirate', 'gold', 'afterGold', 'shipMoved', 'shipsNew', 'bonus']) if (k in b.patch.sf) st.sf[k] = b.patch.sf[k];
      if (b.patch.hexes) for (const [hid, h] of Object.entries(b.patch.hexes)) Object.assign(st.board.hexes[Number(hid)], h); // e.g. {"5":{"terrain":"gold","number":8}}
      // generic QA setter: {"set":[["sf.pirates.pos",3],["buildings.12",{"owner":0,"kind":"city"}],["sf.ships.7",0]]}
      for (const [path, val] of (b.patch.set ?? []) as [string, unknown][]) {
        const parts = path.split('.'); let o: any = st; for (const k of parts.slice(0, -1)) o = o[k]; o[parts[parts.length - 1]] = val;
      }
      for (const [pid, h] of Object.entries(b.patch.hand ?? {})) Object.assign(st.players[Number(pid)].hand, h);
      for (const [pid, d] of Object.entries(b.patch.dev ?? {})) Object.assign(st.players[Number(pid)].dev, d);
      for (const [pid, d] of Object.entries(b.patch.newDev ?? {})) Object.assign(st.players[Number(pid)].newDev, d);
      (hub as any).save(r); return send(res, 200, { ok: true }); // save() persists too, so a tsx-watch restart doesn't revert the patch
    }
    if (path === '/api/rooms/mine') return send(res, 200, { rooms: me ? hub.mine(me) : [] });
    if (path === '/api/rooms' && m === 'POST') {
      if (!me) return send(res, 401, { error: 'Sign in or pick a name first' });
      return send(res, 200, { code: hub.create(me, await readJson(req)).code });
    }
    const rm = path.match(/^\/api\/rooms\/([A-Za-z0-9]{6})(\/join)?$/);
    if (rm) {
      const room = hub.rooms.get(rm[1].toUpperCase());
      if (!room) return send(res, 404, { error: 'No such game' });
      if (rm[2] && m === 'POST') {
        if (!me) return send(res, 401, { error: 'Sign in or pick a name first' });
        const r = hub.join(room.code, me); if (typeof r === 'string') return send(res, 400, { error: r });
        return send(res, 200, { code: room.code });
      }
      return send(res, 200, { code: room.code, status: room.status, host: room.seats[0]?.name, players: room.seats.map(s => s.name), maxPlayers: room.settings.maxPlayers });
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) { send(res, 400, { error: String(e) }); }
});

// ---- websocket ----
const wss = new WebSocketServer({ noServer: true });
interface Conn { ws: WebSocket; user: User; code: string | null }
const conns = new Set<Conn>();

function push(c: Conn, room: Room) {
  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify({ t: 'room', room: hub.view(room, c.user) }));
}
hub.onChange = code => {
  const room = hub.rooms.get(code);
  for (const c of conns) if (c.code === code) { if (room) push(c, room); else c.ws.send(JSON.stringify({ t: 'gone' })); }
};

server.on('upgrade', (req, socket, head) => {
  const user = userOf(req);
  if (!user) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => {
    const c: Conn = { ws, user, code: null };
    conns.add(c);
    const err = (error: string) => ws.send(JSON.stringify({ t: 'error', error }));
    ws.on('message', raw => {
      let msg: any; try { msg = JSON.parse(String(raw)); } catch { return err('Bad message'); }
      if (msg.t === 'sub') {
        const room = hub.rooms.get(String(msg.code ?? '').toUpperCase());
        if (!room) return ws.send(JSON.stringify({ t: 'gone' }));
        if (c.code) hub.setOnline(c.code, user.id, -1);
        c.code = room.code; hub.setOnline(room.code, user.id, 1); return push(c, room);
      }
      const room = c.code ? hub.rooms.get(c.code) : undefined;
      if (!room) return err('Not in a room');
      let e: string | null = null;
      switch (msg.t) {
        case 'action': e = hub.act(room, user, msg.action); break;
        case 'chat': e = hub.chat(room, user, msg.text); break;
        case 'start': e = hub.start(room, user); break;
        case 'settings': e = hub.setSettings(room, user, msg.settings); break;
        case 'leave': hub.leave(room, user); break;
        default: e = 'Unknown message';
      }
      if (e) err(e);
    });
    ws.on('close', () => { conns.delete(c); if (c.code) hub.setOnline(c.code, user.id, -1); });
  });
});

setInterval(() => hub.tick(), 1000);
setInterval(() => hub.tickBots(), 500);
server.listen(PORT, '0.0.0.0', () => console.log(`[pioneers] server on :${PORT}`));

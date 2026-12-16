// Live host+guest validation: two humans (driven by the bot decision code) + bots play through the real HTTP API.
// usage: tsx scripts/livecheck.ts <baseUrl> <label> '<settings json>' [maxSeconds]
import { decide, legalActions, nextBotStep } from '../src/bots';
let dbgN = 0; const nulllog = new Set<string>(); let lastGs: any = null;
import { autoMove } from '../src/engine/auto';

const [base, label, settingsJson, maxS = '420'] = process.argv.slice(2);
const settings = JSON.parse(settingsJson);

class Client {
  cookie = ''; v = -1;
  constructor(public name: string) {}
  async req(path: string, method = 'GET', body?: unknown) {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
    return { status: r.status, json: j };
  }
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main() {
  const host = new Client(label + 'Host'), guest = new Client(label + 'Guest');
  await host.req('/api/guest', 'POST', { name: host.name }); await guest.req('/api/guest', 'POST', { name: guest.name });
  const c = await host.req('/api/rooms', 'POST', settings);
  const code: string = c.json?.code ?? c.json?.room?.code;
  if (!code) { console.log(label, 'CREATE FAILED', c.status, JSON.stringify(c.json).slice(0, 300)); process.exit(1); }
  const j = await guest.req(`/api/room/${code}`, 'POST', { t: 'join' });
  const st = await host.req(`/api/room/${code}`, 'POST', { t: 'start' });
  console.log(label, 'room', code, 'join', j.status, 'start', st.status, st.json?.error ?? '');
  if (st.status >= 400) process.exit(1);
  const t0 = Date.now(); let errors = 0, moves = 0, maxTurn = 0, over = false, lastProgress = Date.now(), lastSig = '';
  const errs: string[] = [];
  while (Date.now() - t0 < Number(maxS) * 1000 && !over) {
    for (const cl of [host, guest]) {
      const r = await cl.req(`/api/room/${code}`);
      const room = r.json?.room ?? r.json; if (!room?.game) { if (r.json?.unchanged) continue; continue; }
      const g = room.game; const me = room.mySeat; maxTurn = Math.max(maxTurn, g.turn);
      if (g.phase === 'over') { over = true; console.log(label, 'GAME OVER winner', g.winner, 'turn', g.turn); break; }
      const sig = `${g.turn}|${g.phase}|${g.current}`; if (sig !== lastSig) { lastSig = sig; lastProgress = Date.now(); }
      if (me == null) continue;
      let a: any = null;
      try { const gs: any = { ...g, devDeck: new Array(g.devDeckCount ?? 0).fill('knight'), rng: 1, players: g.players.map((p: any) => ({ ...p, hand: p.hand ?? { brick: 1, lumber: 1, wool: 1, grain: 1, ore: 1 }, comm: p.comm ?? { paper: 0, cloth: 0, coin: 0 }, dev: p.dev ?? [], progress: p.progress ?? [] })) }; if (g.trade && g.trade.to.includes(me) && !g.trade.responses[me]) { a = { type: 'respondTrade', player: me, response: 'reject' }; } else { lastGs = gs; const st = nextBotStep(gs, { [me]: 'greedy' }); a = st?.action ?? null; if (!a && !nulllog.has(gs.phase)) { nulllog.add(gs.phase); errs.push('null action phase=' + gs.phase + ' cur=' + gs.current + ' me=' + me); } } } catch (e) { errs.push('decide ' + (e as Error).stack?.split('\n').slice(0,3).join(' / ')); }
      if (!a && g.current === me && (g.phase === 'main' || g.phase === 'sbp') && !g.trade) a = { type: 'endTurn' };
      if (!a && me != null && ['robber','discard','gold','respond','displace','sbp'].includes(g.phase)) { try { const la = legalActions(g.__gs ?? lastGs, me); if (la.length) a = la[Math.floor(Math.random() * la.length)]; else errs.push('NOLEGAL ' + g.phase + ' cur=' + g.current + ' me=' + me + ' pend=' + JSON.stringify(g.discards ?? null).slice(0,80)); } catch (e) { errs.push('legal ' + (e as Error).message); } }
      if (!a) continue;
      const pr = await cl.req(`/api/room/${code}`, 'POST', { t: 'action', action: a });
      if (g.phase === 'robber' && dbgN++ < 4) errs.push('ROB ' + JSON.stringify(a).slice(0, 150) + ' -> ' + pr.status + ' ' + String(pr.json?.error));
      if (pr.status >= 400 || pr.json?.error) {
        errors++; errs.push(`${g.phase} ${a.type}: ${pr.json?.error}`);
        // fall back to a random legal move so a quirk doesn't wedge the session
        try { const la = legalActions(g, me); if (la.length) await cl.req(`/api/room/${code}`, 'POST', { t: 'action', action: la[Math.floor(Math.random() * la.length)] }); } catch { /* */ }
      } else moves++;
    }
    if (Date.now() - lastProgress > 90000) { console.log(label, 'STALL >90s at', lastSig); break; }
    await sleep(500);
  }
  console.log(label, JSON.stringify({ over, moves, errors, maxTurn, secs: Math.round((Date.now() - t0) / 1000), sample: errs.slice(0, 3), last: errs.filter(x => x.startsWith('ROB')), code }));
}
main().catch(e => { console.log(label, 'FATAL', e); process.exit(1); });

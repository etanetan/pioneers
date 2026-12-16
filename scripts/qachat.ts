// QA helper: send one chat message into a room as another guest (to test the chat unread badge).
// usage: tsx scripts/qachat.ts <ROOM> <sessionToken> <text> [wsUrl]
import WebSocket from 'ws';
const [code, token, text, url = 'ws://127.0.0.1:4000'] = process.argv.slice(2);
const ws = new WebSocket(url, { headers: { cookie: `pid=${token}` } });
ws.on('open', () => { ws.send(JSON.stringify({ t: 'sub', code })); setTimeout(() => { ws.send(JSON.stringify({ t: 'chat', text })); setTimeout(() => process.exit(0), 300); }, 200); });
ws.on('close', () => process.exit(1));

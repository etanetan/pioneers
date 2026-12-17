// Let one user redo a daily: npx tsx scripts/daily-reset.ts <date> <name> [--apply]  (uses KV_REST_* from .env.local; dry run unless --apply)
import fs from 'node:fs';
const [date, name, flag] = process.argv.slice(2); const apply = flag === '--apply';
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(l => /^\w+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]; }));
const call = async (...cmds: (string | number)[][]) => (await (await fetch(env.KV_REST_API_URL + '/pipeline', { method: 'POST', headers: { authorization: `Bearer ${env.KV_REST_API_TOKEN}` }, body: JSON.stringify(cmds) })).json()).map((x: any) => x.result);
(async () => {
  const [flat] = await call(['HGETALL', `p:daily:${date}`]) as [string[]];
  for (let i = 0; i < flat.length; i += 2) {
    const sc = JSON.parse(flat[i + 1]); if (sc.name.toLowerCase() !== name.toLowerCase()) continue;
    console.log('score', sc);
    const [codes] = await call(['SMEMBERS', `p:mine:${sc.userId}`]) as [string[]];
    for (const code of codes) {
      const [j] = await call(['GET', `p:room:${code}`]); if (!j) continue;
      const room = JSON.parse(j); if (room.daily?.date !== date) continue;
      console.log('room', code, room.status, room.daily);
      if (apply) { room.daily.date = `${date}-retired`; await call(['SET', `p:room:${code}`, JSON.stringify(room), 'KEEPTTL']); }
    }
    if (apply) await call(['HDEL', `p:daily:${date}`, String(sc.userId)]);
  }
  console.log(apply ? 'applied' : 'dry run (add --apply)');
})();

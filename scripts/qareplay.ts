// QA helper: finish a lobby room created through the API by playing it out with bots (seat 0 auto-moves), then save it back to Redis.
// usage: set -a; . .env.local; tsx scripts/qareplay.ts <CODE> [seed]
import { RedisBackend } from '../server/redis-backend';
import { FAST_PACE, Hub } from '../server/hub';
import { MemStore } from '../server/room-service';
import { actorFor, autoMove } from '../src/engine';

(async () => {
  const [code, seedS = '77'] = process.argv.slice(2);
  const b = new RedisBackend(process.env.KV_REST_API_URL!, process.env.KV_REST_API_TOKEN!);
  const { json } = await b.getRoomWithSeen(code);
  const mem = new MemStore([json!]); const hub = new Hub(mem, undefined, FAST_PACE);
  const room = hub.rooms.get(code)!; const host = { id: room.host, name: room.seats[0].name, isGuest: true } as any;
  const err = hub.start(room, host, Number(seedS)); if (err) throw new Error(err);
  let g = 0;
  while (room.status === 'playing' && g++ < 60000) {
    if (hub.botStep(room)) continue;
    const a = autoMove(room.state!); if (!a) break;
    if (actorFor(room.state!, a) === 0 ? hub.act(room, host, a) : (hub as any).applyAction(room, a)) break;
  }
  await b.saveRoom(code, JSON.stringify(room));
  console.log(code, room.status, 'actions', room.replay?.actions.length, 'winner', room.state?.winner);
})();

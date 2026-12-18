// Prod Redis hygiene for the Upstash command burn: dry run by default, --apply to execute.
//   (a) EXPIRE rooms whose key has no TTL (TTL -1) using ROOM_TTL[status] (lobby 12h / playing 7d / over 24h)
//   (b) delete test rooms = every human seat name matches TEST_RE (never a protected name); also SREM p:pub and the
//       seats' p:mine:<uid> sets and DEL p:seen:<code>
//   (c) delete test-name guest users (p:user:<id>, p:mine:<id>, p:hide:<id>) and p:sess:* sessions whose stored user id
//       is one of those deleted users. Registered users and non-test guests are never touched.
// usage: npx tsx scripts/prod-cleanup.ts [--apply]     (reads KV_REST_* from .env.prod; uses SCAN, never KEYS)
import fs from 'node:fs';
import { ROOM_TTL } from '../server/redis-backend';

const apply = process.argv.includes('--apply');
const envFile = '.env.prod';
if (!fs.existsSync(envFile)) { console.error(`${envFile} not found (run from the repo root)`); process.exit(1); }
const env: Record<string, string> = Object.fromEntries(
  fs.readFileSync(envFile, 'utf8').split('\n').filter(l => /^\w+=/.test(l))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^"|"$/g, '')]; }),
);
if (!env.KV_REST_API_URL || !env.KV_REST_API_TOKEN) { console.error(`${envFile} is missing KV_REST_API_URL / KV_REST_API_TOKEN`); process.exit(1); }

const TEST_RE = /^(?:qa|tester|smoke|probe|dbg|base|ck|sf|v00|x00|audit|hudqa|phone|v3qa)/i;
const PROTECTED = new Set(['ethan', 'emily', 'brody', 'henry', 'isaac']);
const isTestName = (name: unknown) => {
  const n = String(name ?? '').trim();
  return n !== '' && TEST_RE.test(n) && !PROTECTED.has(n.toLowerCase());
};

async function pipeline(cmds: (string | number)[][]): Promise<any[]> {
  if (!cmds.length) return [];
  const res = await fetch(`${env.KV_REST_API_URL.replace(/\/+$/, '')}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.KV_REST_API_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!res.ok) throw new Error(`redis ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const out = (await res.json()) as any[];
  if (!Array.isArray(out)) throw new Error('redis bad response');
  return out.map(x => { if (x && x.error) throw new Error(String(x.error)); return x?.result ?? null; });
}
const cmd = async (...args: (string | number)[]) => (await pipeline([args]))[0];

/** Full SCAN walk (never KEYS). One command per page (~COUNT keys per page). */
async function scanAll(pattern: string): Promise<string[]> {
  let cursor = '0';
  const keys: string[] = [];
  for (let page = 0; page < 5000; page++) {
    const [next, batch] = (await cmd('SCAN', cursor, 'MATCH', pattern, 'COUNT', 500)) as [string, string[] | null];
    if (Array.isArray(batch) && batch.length) keys.push(...batch);
    cursor = String(next);
    if (cursor === '0') return [...new Set(keys)];
  }
  throw new Error(`SCAN ${pattern} did not finish`);
}

const READ_BATCH = 25; // room JSON is large; keep each pipeline response small
async function readMany(keys: string[]): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < keys.length; i += READ_BATCH) out.push(...(await pipeline(keys.slice(i, i + READ_BATCH).map(k => ['GET', k]))));
  return out;
}

type RoomRec = { code: string; key: string; ttl: number; status: string; seatIds: number[]; test: boolean };
type UserRec = { id: number; key: string; name: string; isGuest: boolean };

async function analyze() {
  const all = await scanAll('*');
  const roomKeys = all.filter(k => k.startsWith('p:room:'));
  const userKeys = all.filter(k => /^p:user:\d+$/.test(k));
  const sessKeys = all.filter(k => k.startsWith('p:sess:'));

  // Rooms: GET value + TTL together.
  const rooms: RoomRec[] = [];
  let malformed = 0, missing = 0;
  for (let i = 0; i < roomKeys.length; i += READ_BATCH) {
    const chunk = roomKeys.slice(i, i + READ_BATCH);
    const flat = await pipeline(chunk.flatMap(k => [['GET', k], ['TTL', k]]));
    for (let j = 0; j < chunk.length; j++) {
      const key = chunk[j], val = flat[j * 2], ttl = Number(flat[j * 2 + 1]);
      const code = key.slice('p:room:'.length);
      if (typeof val !== 'string') { missing++; continue; } // expired between SCAN and GET
      let r: any;
      try { r = JSON.parse(val); } catch { malformed++; rooms.push({ code, key, ttl, status: '', seatIds: [], test: false }); continue; }
      const seats: any[] = Array.isArray(r.seats) ? r.seats : [];
      const humans = seats.filter(s => !s?.bot);
      const test = humans.length > 0 && humans.every(s => isTestName(s?.name));
      rooms.push({ code, key, ttl, status: String(r.status ?? ''), seatIds: [...new Set(seats.map(s => Number(s?.userId)).filter(id => id > 0))], test });
    }
  }

  // Users: test-pattern guests only.
  const users: UserRec[] = [];
  const userVals = await readMany(userKeys);
  for (let i = 0; i < userKeys.length; i++) {
    const val = userVals[i];
    if (typeof val !== 'string') continue;
    try {
      const u = JSON.parse(val);
      users.push({ id: Number(u.id), key: userKeys[i], name: String(u.name ?? ''), isGuest: !!u.isGuest });
    } catch { /* malformed user record: leave it */ }
  }
  const testGuests = users.filter(u => u.isGuest && isTestName(u.name));
  const deletedIds = new Set(testGuests.map(u => u.id));

  // Sessions belonging to deleted users.
  const sessKeysToDelete: string[] = [];
  const sessVals = await readMany(sessKeys);
  for (let i = 0; i < sessKeys.length; i++) {
    const val = sessVals[i];
    if (typeof val !== 'string') continue;
    try { const u = JSON.parse(val); if (deletedIds.has(Number(u.id))) sessKeysToDelete.push(sessKeys[i]); } catch { /* ignore */ }
  }

  const testRooms = rooms.filter(r => r.test);
  const noTtlRooms = rooms.filter(r => r.ttl === -1 && !r.test);

  const writes: (string | number)[][] = [];
  // (a) rooms without a TTL
  for (const r of noTtlRooms) writes.push(['EXPIRE', r.key, ROOM_TTL[r.status as keyof typeof ROOM_TTL] ?? ROOM_TTL.playing]);
  // (b) test rooms
  for (const r of testRooms) {
    writes.push(['DEL', r.key], ['SREM', 'p:pub', r.code], ['DEL', `p:seen:${r.code}`]);
    for (const id of r.seatIds) writes.push(['SREM', `p:mine:${id}`, r.code]);
  }
  // (c) test guest users + their sessions
  for (const u of testGuests) writes.push(['DEL', `p:user:${u.id}`], ['DEL', `p:mine:${u.id}`], ['DEL', `p:hide:${u.id}`]);
  for (const k of sessKeysToDelete) writes.push(['DEL', k]);

  return { all, rooms, users, testGuests, deletedIds, testRooms, noTtlRooms, sessKeys, sessKeysToDelete, writes, malformed, missing };
}

(async () => {
  const a = await analyze();
  const byStatus: Record<string, number> = {};
  for (const r of a.noTtlRooms) byStatus[r.status || '?'] = (byStatus[r.status || '?'] ?? 0) + 1;

  console.log(`keys scanned: ${a.all.length} (rooms ${a.rooms.length}, users ${a.users.length}, sessions ${a.sessKeys.length})`);
  console.log(`(a) rooms without TTL to EXPIRE: ${a.noTtlRooms.length} ${JSON.stringify(byStatus)}`);
  console.log(`(b) test rooms to delete: ${a.testRooms.length}` + (a.testRooms.length ? ` (e.g. ${a.testRooms.slice(0, 8).map(r => `${r.code}:${r.status}`).join(', ')})` : ''));
  console.log(`(c) test guest users to delete: ${a.testGuests.length}` + (a.testGuests.length ? ` (e.g. ${a.testGuests.slice(0, 8).map(u => `${u.id}:${u.name}`).join(', ')})` : ''));
  console.log(`(c) sessions of deleted users to delete: ${a.sessKeysToDelete.length}`);
  console.log(`protected/non-test guests kept: ${a.users.filter(u => u.isGuest && !isTestName(u.name)).length}; registered users kept: ${a.users.filter(u => !u.isGuest).length}`);
  if (a.malformed) console.log(`malformed room JSON left untouched (not classed as test): ${a.malformed}`);
  if (a.missing) console.log(`room keys gone between SCAN and GET (expired): ${a.missing}`);
  console.log(`total write commands: ${a.writes.length}`);

  if (!apply) { console.log('dry run: nothing written (pass --apply to execute)'); return; }

  const BATCH = 100;
  for (let i = 0; i < a.writes.length; i += BATCH) {
    await pipeline(a.writes.slice(i, i + BATCH));
    process.stdout.write(`\rapplied ${Math.min(i + BATCH, a.writes.length)}/${a.writes.length}`);
  }
  process.stdout.write('\n');

  // Verify by re-scanning.
  const after = await analyze();
  console.log(`verify: rooms without TTL left ${after.noTtlRooms.length}; test rooms left ${after.testRooms.length}; test guests left ${after.testGuests.length}`);
})();

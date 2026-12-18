/**
 * Bot display names for a room. One pool of short, friendly first names; each room gets a
 * deterministic pick from its code so the lobby preview and the started game always agree.
 */
export const BOT_NAME_POOL = [
  'Ada', 'Bram', 'Cleo', 'Dax', 'Edda', 'Finn', 'Greta', 'Hugo', 'Iris', 'Juno',
  'Kai', 'Lena', 'Milo', 'Nora', 'Otis', 'Pia', 'Quinn', 'Remy', 'Sage', 'Theo',
  'Uma', 'Vito', 'Wren', 'Zane',
];

/** Small deterministic hash (FNV-1a) so a room code always yields the same order. */
function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** `count` distinct bot names for a room, deterministic in `seed` (the room code). */
export function botNamesFor(seed: string, count: number): string[] {
  const pool = [...BOT_NAME_POOL];
  let s = hash(seed) || 1;
  for (let i = pool.length - 1; i > 0; i--) { // mulberry32 step
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const j = Math.floor(r * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(0, Math.min(count, pool.length)));
}

/** Names a room will use for its bots: the ones stored on its settings when present, else picked from its code. */
export function roomBotNames(code: string, n: number, stored?: string[]): string[] {
  const out = (stored ?? botNamesFor(code, n)).slice(0, n);
  while (out.length < n) out.push(botNamesFor(code + ':' + out.length, n + 1).find(x => !out.includes(x)) ?? BOT_NAME_POOL[out.length]);
  return out;
}

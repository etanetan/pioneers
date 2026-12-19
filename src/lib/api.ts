'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomView } from '../../server/hub';
import type { Action } from '@/engine';

export type { RoomView };
export interface Me { id: number; name: string; isGuest: boolean; games: number; wins: number }

export async function api<T = any>(path: string, body?: unknown): Promise<T & { error?: string }> {
  try {
    const init: RequestInit = body === undefined
      ? { method: 'GET', headers: { 'x-pv': '2' }, cache: 'no-store' } // x-pv: 2 = current client; older bundles get cached Home lists (server/http.ts legacyCached)
      : { method: 'POST', headers: { 'content-type': 'application/json', 'x-pv': '2' }, body: JSON.stringify(body), cache: 'no-store' };
    const r = await fetch(path, init);
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j.error) j.error = r.status === 429 ? 'Too many requests. Please wait a moment and try again.' : r.status === 403 ? 'Request blocked. Reload the page and try again.' : `Error ${r.status}`;
    return j;
  } catch {
    return { error: 'Network error' } as any;
  }
}

/** DELETE request (JSON in/out), same error handling as `api`. */
export async function apiDelete<T = any>(path: string): Promise<T & { error?: string }> {
  try {
    const r = await fetch(path, { method: 'DELETE', cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j.error) j.error = `Error ${r.status}`;
    return j;
  } catch { return { error: 'Network error' } as any; }
}

export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    const r = await api<{ user: Me | null }>('/api/me');
    setMe(r.user ?? null); setLoaded(true);
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return { me, loaded, refresh };
}

/** Fast polling interval: used whenever a state change is likely soon (my turn, bots/timers running). Hidden tabs pause the poll. */
export const POLL_MS = 700;

/** Adaptive poll delay (ms). Fast while I'm up / a bot or turn timer is running; slower when waiting on another human, in a lobby, spectating or finished. */
/** With a live realtime push channel, rooms with nothing pending (no bot due, no turn timer) only need a slow heartbeat:
 *  it keeps presence fresh (the server treats >15s without a poll as offline) and is a safety net if a push is missed. */
export const PUSH_IDLE_MS = 8000;
export function pollDelay(room: RoomView | null, push = false): number {
  if (!room) return POLL_MS;
  if (push && room.botDue === null && !room.deadline) return PUSH_IDLE_MS;
  if (room.status === 'lobby') return 1500;
  if (room.status === 'over') return 6000;
  const g = room.game;
  if (room.mySeat === null) return 3000; // spectator
  if (!g || room.botDue !== null || room.deadline) return POLL_MS;
  const quietPhase = g.phase === 'roll' || g.phase === 'main';
  if (quietPhase && g.current !== room.mySeat && !g.trade) return 1200; // another human is acting; their move shows up within ~1.2s
  return POLL_MS;
}

let ridSeq = 0;
/** Unique request id for idempotent POSTs (the server ignores a repeat of the same id). */
export function newRid(): string {
  const c: any = typeof crypto !== 'undefined' ? crypto : null;
  if (c?.randomUUID) return c.randomUUID();
  return `r${Date.now().toString(36)}${(ridSeq++).toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function useRoom(code: string, enabled = true) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [gone, setGone] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const vRef = useRef<number>(-1); // last room version we rendered (server bumps it on every save)
  const pRef = useRef<string>(''); // last presence signature
  const errTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const aliveRef = useRef(false);
  const roomRef = useRef<RoomView | null>(null);
  const failRef = useRef(0); // consecutive failed polls -> exponential backoff
  const pushRef = useRef(false); // realtime channel connected -> idle rooms poll slowly
  const codeRef = useRef(code);
  codeRef.current = code;

  roomRef.current = room;

  const showError = useCallback((msg: string) => {
    setError(msg); clearTimeout(errTimer.current);
    errTimer.current = setTimeout(() => setError(''), 3500);
  }, []);

  // Apply a GET /api/room response. Older versions than what we already show are ignored (an in-flight poll
  // landing after a newer action response must not roll the UI back).
  const apply = useCallback((j: any) => {
    if (!j || j.gone) { setGone(true); setConnected(true); return; }
    if (j.unchanged) { setConnected(true); return; }
    if (typeof j.v === 'number') {
      if (j.v < vRef.current) return;
      vRef.current = j.v;
      if (typeof j.p === 'string') pRef.current = j.p;
      if (j.room) { setRoom(j.room); setConnected(true); }
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    aliveRef.current = true;
    vRef.current = -1; pRef.current = '';
    let timer: ReturnType<typeof setTimeout>;
    let busy = false, again = false; // a push that lands mid-request re-polls right after it
    const poll = async () => {
      if (!aliveRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) { timer = setTimeout(poll, 1000); return; }
      busy = true;
      let retryMs = 0;
      const c = encodeURIComponent(codeRef.current);
      const qs = vRef.current >= 0 ? `?v=${vRef.current}&p=${encodeURIComponent(pRef.current)}` : '';
      try {
        const r = await fetch(`/api/room/${c}${qs}`, { cache: 'no-store' });
        const j = await r.json().catch(() => ({}));
        if (!aliveRef.current) return;
        if (r.status === 404 || j.gone) { busy = false; setGone(true); setConnected(true); return; }
        if (r.status === 429) {
          failRef.current += 1; retryMs = Math.max(2000, (Number(j.retryAfter) || 5) * 1000);
          showError('Too many requests. Slowing down for a moment.');
        } else if (!r.ok) { failRef.current += 1; setConnected(false); }
        else { failRef.current = 0; apply(j); }
      } catch {
        failRef.current += 1;
        if (aliveRef.current) setConnected(false);
      }
      busy = false;
      if (aliveRef.current) {
        const backoff = failRef.current ? Math.min(10000, POLL_MS * 2 ** Math.min(failRef.current, 4)) : 0;
        const wait = again && !retryMs && !backoff ? 0 : Math.max(retryMs, backoff, pollDelay(roomRef.current, pushRef.current));
        again = false;
        timer = setTimeout(poll, wait);
      }
    };
    poll();
    const wake = () => { if (!aliveRef.current) return; if (busy) { again = true; return; } clearTimeout(timer); void poll(); };

    // Realtime wake-ups (Ably): the server publishes {v} after each room save. Any failure just leaves normal polling in place.
    let rt: { close(): void } | null = null;
    (async () => {
      try {
        const c = codeRef.current;
        const first = await fetch(`/api/ably-token?code=${encodeURIComponent(c)}`, { cache: 'no-store' });
        if (!first.ok || !aliveRef.current) return; // 503 = realtime not configured
        let firstTok: any = await first.json();
        const { createClient } = await import('@ably/pubsub-device');
        if (!aliveRef.current) return;
        const client = createClient({
          authCallback: (_p: any, cb: any) => {
            if (firstTok) { const t = firstTok; firstTok = null; cb(null, t); return; }
            fetch(`/api/ably-token?code=${encodeURIComponent(c)}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(new Error('token'))).then(t => cb(null, t), e => cb(e, null));
          },
        });
        rt = client;
        client.connection.on((st: any) => { const up = st.current === 'connected'; if (up !== pushRef.current) { pushRef.current = up; if (up) wake(); } });
        client.channels.get(`room:${c}`).subscribe((m: any) => { const v = Number(m?.data?.v); if (!(v <= vRef.current)) wake(); });
      } catch { pushRef.current = false; }
    })();
    const onVis = () => { if (!document.hidden && aliveRef.current) { clearTimeout(timer); poll(); } };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
    return () => {
      aliveRef.current = false; clearTimeout(timer); pushRef.current = false;
      try { rt?.close(); } catch { /* ignore */ }
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    };
  }, [code, enabled, apply]);

  const send = useCallback(async (m: object) => {
    const c = encodeURIComponent(codeRef.current);
    const body = JSON.stringify({ ...m, rid: newRid() });
    const post = () => fetch(`/api/room/${c}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, cache: 'no-store' });
    try {
      let r: Response;
      try { r = await post(); } catch { r = await post(); } // one retry with the same request id: the server ignores it if the first one landed
      const j = await r.json().catch(() => ({}));
      if (r.status === 429 && !j.error) j.error = 'Too many requests. Please wait a moment.';
      if (r.status === 404 || j.gone) { setGone(true); return; }
      if (j.error) showError(j.error);
      if (j.room) {
        if (typeof j.v === 'number' && j.v >= vRef.current) {
          vRef.current = j.v;
          if (typeof j.p === 'string') pRef.current = j.p;
        }
        setRoom(j.room); setConnected(true);
      }
    } catch {
      setConnected(false); showError('Network error');
    }
  }, [showError]);

  const act = useCallback((action: Action) => { void send({ t: 'action', action }); }, [send]);
  return { room, gone, connected, error, send, act };
}

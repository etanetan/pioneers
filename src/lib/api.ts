'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomView } from '../../server/hub';
import type { Action } from '@/engine';

export type { RoomView };
export interface Me { id: number; name: string; isGuest: boolean; games: number; wins: number }

export async function api<T = any>(path: string, body?: unknown): Promise<T & { error?: string }> {
  try {
    const init: RequestInit = body === undefined
      ? { method: 'GET', cache: 'no-store' }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' };
    const r = await fetch(path, init);
    const j = await r.json().catch(() => ({}));
    if (!r.ok && !j.error) j.error = `Error ${r.status}`;
    return j;
  } catch {
    return { error: 'Network error' } as any;
  }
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

/** Polling interval while the tab is visible. Hidden tabs pause the poll (resumes on visibilitychange). */
export const POLL_MS = 700;

export function useRoom(code: string, enabled = true) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [gone, setGone] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const vRef = useRef<number>(-1); // last room version we rendered (server bumps it on every save)
  const pRef = useRef<string>(''); // last presence signature
  const errTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const aliveRef = useRef(false);
  const codeRef = useRef(code);
  codeRef.current = code;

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
    const poll = async () => {
      if (!aliveRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) { timer = setTimeout(poll, 1000); return; }
      const c = encodeURIComponent(codeRef.current);
      const qs = vRef.current >= 0 ? `?v=${vRef.current}&p=${encodeURIComponent(pRef.current)}` : '';
      try {
        const r = await fetch(`/api/room/${c}${qs}`, { cache: 'no-store' });
        const j = await r.json().catch(() => ({}));
        if (!aliveRef.current) return;
        if (r.status === 404 || j.gone) { setGone(true); setConnected(true); return; }
        if (!r.ok) setConnected(false);
        else apply(j);
      } catch {
        if (aliveRef.current) setConnected(false);
      }
      if (aliveRef.current) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    const onVis = () => { if (!document.hidden && aliveRef.current) { clearTimeout(timer); poll(); } };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
    return () => {
      aliveRef.current = false; clearTimeout(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    };
  }, [code, enabled, apply]);

  const send = useCallback(async (m: object) => {
    const c = encodeURIComponent(codeRef.current);
    try {
      const r = await fetch(`/api/room/${c}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m), cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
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

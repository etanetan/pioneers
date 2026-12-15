'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomView } from '../../server/hub';
import type { Action } from '@/engine';

export type { RoomView };
export interface Me { id: number; name: string; isGuest: boolean; games: number; wins: number }

export async function api<T = any>(path: string, body?: unknown): Promise<T & { error?: string }> {
  const r = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}

export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => { const r = await api<{ user: Me | null }>('/api/me'); setMe(r.user); setLoaded(true); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return { me, loaded, refresh };
}

const wsUrl = () => process.env.NEXT_PUBLIC_WS_URL ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:4000`;

export function useRoom(code: string, enabled = true) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [gone, setGone] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const errTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!enabled) return;
    let closed = false; let retry = 0; let timer: ReturnType<typeof setTimeout>;
    const open = () => {
      const ws = new WebSocket(wsUrl()); wsRef.current = ws;
      ws.onopen = () => { retry = 0; setConnected(true); ws.send(JSON.stringify({ t: 'sub', code })); };
      ws.onmessage = ev => {
        const m = JSON.parse(ev.data);
        if (m.t === 'room') setRoom(m.room);
        else if (m.t === 'gone') setGone(true);
        else if (m.t === 'error') { setError(m.error); clearTimeout(errTimer.current); errTimer.current = setTimeout(() => setError(''), 3500); }
      };
      ws.onclose = () => { setConnected(false); if (!closed) timer = setTimeout(open, Math.min(5000, 500 * 2 ** retry++)); };
    };
    open();
    return () => { closed = true; clearTimeout(timer); wsRef.current?.close(); };
  }, [code, enabled]);

  const send = useCallback((m: object) => { if (wsRef.current?.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify(m)); }, []);
  const act = useCallback((action: Action) => send({ t: 'action', action }), [send]);
  return { room, gone, connected, error, send, act };
}

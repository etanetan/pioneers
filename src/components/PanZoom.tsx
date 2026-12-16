'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fitTransform } from '@/lib/sfui';

interface T { x: number; y: number; k: number }
const MIN = 0.7, MAX = 4;

/** Drag to pan, pinch / wheel to zoom. Taps still reach children (clicks right after a drag are swallowed). */
export default function PanZoom({ children, aspect }: { children: React.ReactNode; aspect?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [t, setT] = useState<T>({ x: 0, y: 0, k: 1 });
  const tRef = useRef(t); tRef.current = t;
  // "home" view: wide scenario maps are zoomed to fill a portrait phone; reset by the fit button
  const [home, setHome] = useState<T>({ x: 0, y: 0, k: 1 });
  const touched = useRef(false);
  useEffect(() => {
    const el = box.current; if (!el || !aspect) return;
    const upd = () => { const h = fitTransform(aspect, el.clientWidth, el.clientHeight); setHome(h); if (!touched.current) setT(h); };
    upd(); const ro = new ResizeObserver(upd); ro.observe(el); return () => ro.disconnect();
  }, [aspect]);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef({ moved: false, d0: 0, k0: 1, t0: { x: 0, y: 0, k: 1 }, m0: { x: 0, y: 0 }, p0: { x: 0, y: 0 } });

  const rel = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const clamp = (n: T): T => {
    const r = box.current?.getBoundingClientRect(); const w = r?.width ?? 0, h = r?.height ?? 0;
    const k = Math.min(MAX, Math.max(MIN, n.k));
    // keep some of the board on screen
    const x = Math.min(w * 0.6, Math.max(-(w * k - w * 0.4), n.x)), y = Math.min(h * 0.6, Math.max(-(h * k - h * 0.4), n.y));
    return { x, y, k };
  };
  const zoomAt = useCallback((p: { x: number; y: number }, k2: number, base: T) => {
    const k = Math.min(MAX, Math.max(MIN, k2));
    const wx = (p.x - base.x) / base.k, wy = (p.y - base.y) / base.k;
    return clamp({ x: p.x - wx * k, y: p.y - wy * k, k });
  }, []);

  useEffect(() => {
    const el = box.current!;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); touched.current = true; const p = rel(e); setT(zoomAt(p, tRef.current.k * Math.exp(-e.deltaY * 0.0015), tRef.current)); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const down = (e: React.PointerEvent) => {
    touched.current = true;
    ptrs.current.set(e.pointerId, rel(e));
    const gs = g.current; gs.t0 = tRef.current;
    if (ptrs.current.size === 1) { gs.moved = false; gs.p0 = rel(e); }
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      gs.d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1; gs.k0 = tRef.current.k; gs.m0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; gs.moved = true;
    }
  };
  const move = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId)) return;
    ptrs.current.set(e.pointerId, rel(e));
    const gs = g.current;
    if (ptrs.current.size === 1) {
      const p = rel(e); const dx = p.x - gs.p0.x, dy = p.y - gs.p0.y;
      if (!gs.moved && Math.hypot(dx, dy) > 8) gs.moved = true;
      if (gs.moved) setT(clamp({ ...gs.t0, x: gs.t0.x + dx, y: gs.t0.y + dy }));
    } else if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1; const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const base = zoomAt(gs.m0, gs.k0 * d / gs.d0, gs.t0);
      setT(clamp({ ...base, x: base.x + (m.x - gs.m0.x), y: base.y + (m.y - gs.m0.y) }));
    }
  };
  const up = (e: React.PointerEvent) => {
    ptrs.current.delete(e.pointerId);
    const gs = g.current; gs.t0 = tRef.current;
    if (ptrs.current.size === 1) { const [p] = [...ptrs.current.values()]; gs.p0 = p; }
  };
  const swallow = (e: React.MouseEvent) => { if (g.current.moved) { e.stopPropagation(); e.preventDefault(); g.current.moved = false; } };
  const zoomed = Math.abs(t.k - home.k) > 0.01 || Math.abs(t.x - home.x) > 1 || Math.abs(t.y - home.y) > 1;

  return (
    <div ref={box} className="panzoom" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClickCapture={swallow}>
      <div className="pzin" style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.k})` }}>{children}</div>
      <div className="zoomctl">
        <button aria-label="Zoom in" onClick={() => { touched.current = true; setT(zoomAt({ x: box.current!.clientWidth / 2, y: box.current!.clientHeight / 2 }, t.k * 1.3, t)); }}>＋</button>
        <button aria-label="Zoom out" onClick={() => { touched.current = true; setT(zoomAt({ x: box.current!.clientWidth / 2, y: box.current!.clientHeight / 2 }, t.k / 1.3, t)); }}>－</button>
        {zoomed && <button aria-label="Fit board" data-testid="fit" onClick={() => { touched.current = false; setT(home); }}>⤢</button>}
      </div>
    </div>
  );
}

'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ClientState } from '@/engine';
import { play, setSound, soundOn, subscribeSound } from '@/lib/sound';

const DICE_FACES = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Mute/unmute chip (persisted in localStorage, off by default). */
export function SoundToggle() {
  const on = useSyncExternalStore(subscribeSound, soundOn, () => false);
  return <button className="chip sndtoggle" data-testid="sound-toggle" aria-pressed={on} aria-label={on ? 'Mute sounds' : 'Unmute sounds'} title={on ? 'Sounds on — tap to mute' : 'Sounds off — tap to turn on'} onClick={() => setSound(!on)}>{on ? '🔊' : '🔇'}</button>;
}

/** Add a one-shot CSS animation class to an element found after the next paint, and remove it when done. */
function flash(sel: string, cls: string, ms = 700) {
  if (reduced() || typeof document === 'undefined') return;
  requestAnimationFrame(() => {
    const el = document.querySelector(sel); if (!el) return;
    el.classList.remove(cls); void (el as HTMLElement).getBoundingClientRect?.(); el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms);
  });
}

/** Brief fixed overlay (never intercepts input) anchored to a board element's centre; removed when its animation is done. */
function floater(sel: string, cls: string, text: string, ms: number) {
  if (reduced() || typeof document === 'undefined') return;
  requestAnimationFrame(() => {
    const el = document.querySelector(sel); if (!el) return;
    const r = (el as Element).getBoundingClientRect(); if (!r.width && !r.height) return;
    const d = document.createElement('div');
    d.className = cls; d.textContent = text; d.setAttribute('aria-hidden', 'true');
    d.style.left = `${r.left + r.width / 2}px`; d.style.top = `${r.top + r.height / 2}px`;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), ms);
  });
}

/**
 * Game feedback driven purely by state diffs (so it works for live games, spectators and replays alike):
 * placement pop (+ thunk sound), road/ship swish, robber drop, dice rattle, resource-gain chime, turn-start nudge, win fanfare.
 * Visuals are CSS classes toggled on existing Board elements by test-id; Board.tsx itself is untouched.
 */
export default function GameFx({ s, me }: { s: ClientState; me: number | null }) {
  const prev = useRef<ClientState | null>(null);
  useEffect(() => {
    const p = prev.current; prev.current = s;
    if (!p || s.log.length < p.log.length || p.board.hexes.length !== s.board.hexes.length) return; // first render / new game / replay seek backwards: no effects
    if (s.log.length - p.log.length > 12) return; // big jump (scrubbing): stay quiet
    let placed = 0, roads = 0;
    s.buildings.forEach((b, v) => { const o = p.buildings[v]; if (b && (!o || o.kind !== b.kind || o.owner !== b.owner)) {
      placed++; flash(`[data-testid="vertex-${v}"]`, 'fx-pop');
      const base = b.kind === 'city' ? (o?.owner === b.owner ? 1 : 2) : 1;
      const bonus = s.sf.islandBonus > 0 ? (s.sf.bonus[b.owner] ?? 0) - (p.sf.bonus[b.owner] ?? 0) : 0; // new-island / token bonus that came with this placement
      const gain = base + bonus;
      if (s.phase !== 'setup') floater(`[data-testid="vertex-${v}"]`, bonus > 0 ? 'fx-vp fx-vp-bonus' : 'fx-vp', gain > 1 || bonus > 0 ? `+${gain} VP` : '+1 VP', bonus > 0 ? 2200 : 1300);
    } });
    s.roads.forEach((r, e) => { if (r !== null && p.roads[e] === null) { roads++; flash(`[data-testid="edge-${e}"]`, 'fx-pop'); } });
    s.sf.ships.forEach((r, e) => { if (r !== null && p.sf.ships[e] === null) { roads++; flash(`[data-testid="edge-${e}"]`, 'fx-pop'); } });
    if (placed) play('place'); else if (roads) play('road');
    if (s.robber !== p.robber && s.robber >= 0) { flash(`[data-testid="hex-${s.robber}"]`, 'fx-robber', 900); play('robber'); }
    const rolled = s.dice && (!p.dice || p.turn !== s.turn || p.dice[0] !== s.dice[0] || p.dice[1] !== s.dice[1]);
    if (rolled && s.dice && s.dice[0] + s.dice[1] !== 7) { // hexes that produced: matching number, no robber, a building on a corner
      const tot = s.dice[0] + s.dice[1];
      s.board.hexes.forEach(h => { if (h.number === tot && h.id !== s.robber && h.vertices.some(v => s.buildings[v])) { flash(`[data-testid="hex-${h.id}"]`, 'fx-hexhit', 1300); floater(`[data-testid="hex-${h.id}"]`, 'fx-hexnum', `${tot}`, 1500); } });
    }
    if (s.dice && (!p.dice || p.turn !== s.turn || p.dice[0] !== s.dice[0] || p.dice[1] !== s.dice[1])) play('dice');
    if (me !== null) {
      const h = (x: ClientState) => Object.values(x.players[me]?.hand ?? {}).reduce((a, b) => a + b, 0);
      if (h(s) > h(p) && s.phase !== 'discard') play('gain');
      const myTurnNow = (x: ClientState) => x.current === me && (x.phase === 'roll' || x.phase === 'main');
      if (myTurnNow(s) && (!myTurnNow(p) || p.current !== s.current) && s.phase === 'roll') { play('turn'); flash('.prompt', 'fx-nudge', 1200); flash('.primary', 'fx-nudge', 1200); }
    }
    if (s.phase === 'over' && p.phase !== 'over') play('win');
  }, [s, me]);
  return null;
}

/** Rattling dice: cycle random faces briefly, then settle on the real roll. Honors prefers-reduced-motion. */
export function useDiceShuffle(d: [number, number]): [number, number] {
  const [face, setFace] = useState<[number, number]>(d);
  useEffect(() => {
    if (reduced()) { setFace(d); return; }
    let n = 0;
    const t = setInterval(() => {
      n++;
      if (n >= 7) { clearInterval(t); setFace(d); return; }
      setFace([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
    }, 70);
    return () => clearInterval(t);
  }, [d[0], d[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return face;
}
export { DICE_FACES };

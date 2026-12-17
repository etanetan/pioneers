import React from 'react';

/** Own-art stat icons (viewBox 20x20) for player tiles and the winner screen. Palette: cream card, brown ink, orange accent. */
const INK = '#3a2c15';
/** Flat one-colour glyphs for the dark player tiles: currentColor art, details cut out with var(--cut). */
const CUT = 'var(--cut, #2b2316)';
function Flat({ size, children }: { size: number; children: React.ReactNode }) {
  return <svg className="sico fl" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false" fill="currentColor" strokeLinejoin="round" strokeLinecap="round">{children}</svg>;
}
const FLAT = {
  /** card-back stack: outlined back card + solid front card with a diamond emblem */
  cards: <>
    <rect x="2.6" y="4.2" width="9" height="12.6" rx="1.8" transform="rotate(-14 7 10.5)" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <rect x="8" y="3" width="9.4" height="13.4" rx="1.8" transform="rotate(9 12.7 9.7)" />
    <path d="M12.7 6.4l2 3.3-2 3.3-2-3.3z" fill={CUT} transform="rotate(9 12.7 9.7)" />
  </>,
  /** development card: outlined card with a solid star */
  dev: <>
    <rect x="3.8" y="2.2" width="12.4" height="15.6" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.7" />
    <path d="M10 5.4l1.4 2.9 3.1.4-2.3 2.1.6 3.1L10 12.4l-2.8 1.5.6-3.1-2.3-2.1 3.1-.4z" />
  </>,
  /** army: helmet with plume, visor slit and cheek guard */
  army: <>
    <path d="M2.800 17.400V11.400C2.800 8 5.800 5.600 9.600 5.600c3.800 0 6.600 2.400 6.600 5.800v6z" />
    <path d="M10 5.600C10 3.600 11.600 2.400 14.200 2.800" fill="none" stroke="currentColor" strokeWidth="1.900" />
    <path d="M3.600 9.600h12.800v2H3.600z" fill={CUT} />
    <path d="M9 11.600h2v5.800H9z" fill={CUT} />
  </>,

  /** longest road: road in perspective with a dashed centre line */
  road: <>
    <path d="M7.200 2.400h5.600l4.600 15.200H2.600z" />
    <path d="M10 4.200v2.600M10 8.600v2.600M10 13v3" stroke={CUT} strokeWidth="1.700" fill="none" />
  </>,
  /** Seafarers ships: sailboat hull + two sails */
  ship: <>
    <path d="M9.400 2.600v9.600H3.800z" />
    <path d="M10.800 5.200v7h5.400z" fillOpacity=".7" />
    <path d="M2.600 13.600h14.800l-2.400 3.600H5z" />
  </>,
  /** C&K knight strength: heater shield with a cross cut-out */
  shield: <>
    <path d="M10 2l6.800 2.400V10c0 3.800-2.800 6.400-6.800 8-4-1.600-6.800-4.200-6.800-8V4.400z" />
    <path d="M10 5v10.200M5.800 8.800h8.400" stroke={CUT} strokeWidth="1.600" fill="none" />
  </>,
  /** C&K progress cards: solid card with a cut-out spark */
  progress: <>
    <rect x="3.800" y="2.200" width="12.400" height="15.600" rx="2.200" />
    <path d="M10.800 5l-3.200 5.400h2.400l-.8 4.600 3.200-5.600h-2.400z" fill={CUT} />
  </>,
};
export function CardsIcon({ size = 17, flat }: { size?: number; flat?: boolean }) {
  if (flat) return <Flat size={size}>{FLAT.cards}</Flat>;
  return (
    <svg className="sico" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <g transform="rotate(-16 10 11)"><rect x="3" y="4" width="9" height="13" rx="1.8" fill="#8a5a2b" stroke={INK} strokeWidth="1.2" /></g>
      <g transform="rotate(14 10 11)"><rect x="8" y="3.5" width="9" height="13" rx="1.8" fill="#e8720c" stroke={INK} strokeWidth="1.2" /><rect x="9.6" y="5.2" width="5.8" height="9.6" rx="1" fill="none" stroke="#ffe2b0" strokeWidth="1" /><circle cx="12.5" cy="10" r="1.5" fill="#ffe2b0" /></g>
    </svg>
  );
}
export function DevIcon({ size = 17, flat }: { size?: number; flat?: boolean }) {
  if (flat) return <Flat size={size}>{FLAT.dev}</Flat>;
  return (
    <svg className="sico" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <rect x="4" y="2.5" width="12" height="15" rx="2" fill="#f7f1e1" stroke={INK} strokeWidth="1.3" />
      <path d="M10 5.6l1.2 2.6 2.8.3-2.1 1.9.6 2.8L10 11.8 7.5 13.2l.6-2.8L6 8.5l2.8-.3z" fill="#e0a82e" stroke="#9a4404" strokeWidth=".8" strokeLinejoin="round" />
      <rect x="6.5" y="14.2" width="7" height="1.3" rx=".6" fill="#b9a373" />
    </svg>
  );
}
export function ArmyIcon({ size = 17, flat }: { size?: number; flat?: boolean }) {
  if (flat) return <Flat size={size}>{FLAT.army}</Flat>;
  return (
    <svg className="sico" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M3.2 11.5C3.2 6.6 6.2 3 10 3s6.8 3.600 6.800 8.500V16.500H3.200z" fill="#aeb6c0" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M10 3c.9 0 1.600.8 1.600 1.800V9H8.400V4.800C8.400 3.800 9.100 3 10 3z" fill="#c62828" stroke={INK} strokeWidth=".8" />
      <rect x="4.600" y="9.200" width="10.800" height="2.600" rx="1" fill="#2a2216" />
      <rect x="9.200" y="9.200" width="1.600" height="7.300" fill="#6d7681" stroke={INK} strokeWidth=".6" />
    </svg>
  );
}
export function ShipIcon({ size = 14 }: { size?: number }) { return <Flat size={size}>{FLAT.ship}</Flat>; }
export function ShieldIcon({ size = 17, flat }: { size?: number; flat?: boolean }) {
  if (flat) return <Flat size={size}>{FLAT.shield}</Flat>;
  return (
    <svg className="sico" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M10 2.200L16.600 4.600V10c0 3.600-2.700 6.200-6.600 7.800C6.100 16.200 3.400 13.600 3.400 10V4.600z" fill="#4a79c4" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M10 2.200v15.600M3.400 8.600h13.200" stroke="#f7f1e1" strokeWidth="1.500" />
    </svg>
  );
}
export function RoadIcon({ size = 17, flat }: { size?: number; flat?: boolean }) {
  if (flat) return <Flat size={size}>{FLAT.road}</Flat>;
  return (
    <svg className="sico" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M7.200 2.500h5.600l4.200 15H3z" fill="#7d6a4d" stroke={INK} strokeWidth="1.300" strokeLinejoin="round" />
      <path d="M10 4v2.600M10 8.300v2.600M10 12.600v3" stroke="#ffe9a8" strokeWidth="1.600" strokeLinecap="round" />
    </svg>
  );
}
export function ProgressIcon({ size = 17, flat }: { size?: number; flat?: boolean }) {
  if (flat) return <Flat size={size}>{FLAT.progress}</Flat>;
  return (
    <svg className="sico" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <rect x="4" y="2.500" width="12" height="15" rx="2" fill="#6a4aa8" stroke={INK} strokeWidth="1.300" />
      <path d="M10 5.800l1.200 2.400 2.600.4-1.900 1.800.5 2.600L10 11.800 7.600 13l.5-2.600L6.200 8.600l2.600-.4z" fill="#ffe2b0" />
    </svg>
  );
}
export function HouseIcon({ size = 17 }: { size?: number }) {
  return (
    <svg className="sico" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M3.5 9.5L10 3.2l6.5 6.3V17h-13z" fill="#5aa0d6" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" />
      <rect x="8.2" y="11.2" width="3.6" height="5.8" rx=".8" fill="#f7f1e1" stroke={INK} strokeWidth=".8" />
    </svg>
  );
}
export function CityIcon({ size = 17 }: { size?: number }) {
  return (
    <svg className="sico" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M2.500 17V9.500h5V17z" fill="#2f6fb0" stroke={INK} strokeWidth="1.200" strokeLinejoin="round" />
      <path d="M7.500 17V7.500L12 3l4.500 4.500V17z" fill="#5aa0d6" stroke={INK} strokeWidth="1.200" strokeLinejoin="round" />
      <rect x="10.600" y="11.500" width="2.800" height="5.500" rx=".6" fill="#f7f1e1" stroke={INK} strokeWidth=".7" />
    </svg>
  );
}
/** Stat pill: icon + number with an aria-label/tooltip. */
export function Stat({ icon, n, label, hold, testid, className }: { icon: React.ReactNode; n: React.ReactNode; label: string; hold?: boolean; testid?: string; className?: string }) {
  const zero = n === 0 || n === '0' || n === '0/0';
  return <span className={'stat' + (hold ? ' hold' : '') + (zero ? ' zero' : '') + (className ? ' ' + className : '')} title={label} aria-label={`${label}: ${typeof n === 'object' ? '' : n}`} data-testid={testid}>{icon}{typeof n === 'string' && n.includes('/') ? <><b>{n.split('/')[0]}</b><i>/{n.split('/')[1]}</i></> : <b>{n}</b>}</span>;
}

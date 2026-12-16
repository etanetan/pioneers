/** Hand-tray density: how compact the card row gets, by number of distinct card kinds in hand (resources with cards + dev kinds). */
export type HandDensity = '' | 'snug' | 'tight' | 'tiny';

export function handDensity(kinds: number): HandDensity {
  return kinds >= 9 ? 'tiny' : kinds >= 7 ? 'tight' : kinds >= 5 ? 'snug' : '';
}

/**
 * Approximate desktop width (px) of the card row for a density tier — mirrors the .hand rules in globals.css
 * (stack width + margin-right + gap per resource stack, card width + gap per dev kind, separator, tray padding).
 * Keep in sync with the CSS; tests assert the maximal hand fits at 1280px.
 */
const TIER: Record<HandDensity, { stack: number; margin: number; gap: number; dev: number; sep: number }> = {
  '': { stack: 62, margin: 40, gap: 14, dev: 58, sep: 10 },
  snug: { stack: 62, margin: 30, gap: 10, dev: 58, sep: 10 },
  tight: { stack: 52, margin: 22, gap: 6, dev: 52, sep: 10 },
  tiny: { stack: 44, margin: 20, gap: 3, dev: 44, sep: 7 },
};
export function handWidth(resourceKinds: number, devKinds: number): number {
  const t = TIER[handDensity(resourceKinds + devKinds)];
  const items = resourceKinds + devKinds + (devKinds ? 1 : 0);
  return resourceKinds * (t.stack + t.margin) + devKinds * t.dev + (devKinds ? t.sep : 0) + Math.max(0, items - 1) * t.gap + 40;
}
/** Space the desktop tray may use: viewport minus the left (log + zoom) and right (action panel) gutters set in globals.css. */
export const handAvailable = (vw: number) => vw - 376 - 258;

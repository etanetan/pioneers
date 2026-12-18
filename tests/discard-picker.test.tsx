import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { KindCard, CkDiscardModal } from '../src/components/CkPanels';

// X-032: the C&K discard tiles nested a disabled <button> (display-only KindCard) inside the tap-target <button>.
// Browsers do not deliver mouse/touch clicks to a disabled button, so tapping a tile did nothing.
describe('discard picker markup', () => {
  it('a display-only KindCard is not a button; a clickable one is', () => {
    expect(renderToStaticMarkup(createElement(KindCard, { k: 'paper', n: 2 }))).not.toContain('<button');
    expect(renderToStaticMarkup(createElement(KindCard, { k: 'paper', n: 2, onClick: () => {} }))).toContain('<button');
  });
  it('C&K discard tiles contain no nested button', () => {
    const me = 0;
    const s = { players: [{ hand: { brick: 2, lumber: 1, wool: 1, grain: 1, ore: 1 }, comm: { paper: 1, cloth: 1, coin: 1 } }] } as never;
    const html = renderToStaticMarkup(createElement(CkDiscardModal, { owe: 4, s, me, act: () => {} }));
    const tiles = html.split('dsc-card').slice(1);
    expect(tiles.length).toBeGreaterThanOrEqual(8);
    for (const t of tiles) expect((t.split('</button>')[0].match(/<button/g) ?? []).length).toBe(0);
  });
});

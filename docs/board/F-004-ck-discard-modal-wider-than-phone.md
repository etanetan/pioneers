# F-004 Cities & Knights discard modal is 636 px wide on a 390 px phone; commodity cards and the Discard button are cut off
- type: bug
- priority: P2
- area: c&k
- status: todo
## What's wrong / what to improve
With C&K the discard modal lists 8 columns (5 resources + paper/cloth/coin). The panel is `636px` wide inside a `386px` viewport (`panel wide` scrollWidth 636/clientWidth 386, `.srow` 624/362): only brick..ore are visible, the Discard button and the title are clipped, and the whole panel has to be scrolled sideways to reach paper/cloth/coin. A player holding commodities may not realise they can pick them, and cannot easily see the "(n/5)" counter while choosing.
## Steps to reproduce (measured once on 390x844; layout is deterministic)
1. C&K 3-player room, give the human 5 resources + paper/cloth/coin (>7 cards) and set `phase='discard'`, `discards={0:5}` (Redis fixture) or roll a 7 with a big hand.
2. Open on a 390 px wide viewport: `document.querySelector('[data-testid=discard-modal]')` -> panel scrollWidth 636 vs 386. Setting `scrollLeft` on the panel shows the commodities but cuts the title and Discard button.
(Discarding itself works: 5 cards incl. paper/cloth/coin were accepted.)
## Expected
Card columns wrap into two rows (5 + 3) or shrink to fit width on phones; no sideways scroll.
## Suggested fix
Discard modal in `src/components/GameView.tsx`/`CkPanels.tsx` (`.srow` + `.panel.wide` in globals.css): `flex-wrap: wrap` / `grid-template-columns: repeat(4,1fr)` under `@media (max-width: 480px)`.
## Evidence
docs/board/shots/F-004-ck-discard-modal-cut.png

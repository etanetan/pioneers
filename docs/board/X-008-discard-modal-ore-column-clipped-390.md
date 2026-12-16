# X-008 Discard modal: the Ore +/- column is clipped at the right edge on a 390px phone
- type: bug
- priority: P2
- area: robber/discard
- status: done (917fd1b)
## What's wrong / what to improve
On a 7 with a 15-card hand the discard sheet lays five resource columns (card + - / count / +) in a row that is wider than the viewport: the Ore `+` button right edge is at x=403 while `innerWidth` is 390, so the last button is half off screen and the row has to be scrolled sideways (no scroll hint). Measured: `discard-ore-plus` right = 403, `discard-brick-plus` right = 90. This is the exact flow where a player is under pressure. (Seen once, but it is pure geometry so it repeats with any hand.) PROGRESS.md notes horizontal discard rows lack a scroll hint; this is the concrete clipped-button evidence.
## Steps to reproduce (or where to look)
1. Phone 390x844, fixture: your hand 3/4/3/3/2, `phase='discard'`, `discards={me:7}`.
2. Open the discard sheet, measure `[data-testid=discard-ore-plus]`.getBoundingClientRect().right = 403.
## Expected
All five columns visible with 44px targets at 360-390px (e.g. 5-column grid, narrower cards, +/- stacked under the card), and no horizontal scrolling.
## Suggested fix (files/functions if you know them; small and specific)
`src/components/GameView.tsx` `DiscardModal` (~line 806-815, `.srow > .sc > .pm`) and the `.srow/.sc/.pm` rules in globals.css: use `display:grid; grid-template-columns: repeat(5, 1fr)` and shrink `.sc` card width / `.pm` button width on `max-width: 480px`.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
X-008-discard-ore-clipped.png

## Resolution
globals.css: new `@media (max-width: 480px)` block at the end — `.modal .srow` stays one nowrap row of 5 flexible columns; each `.pm` becomes a column (+ / count / −, 44x44 buttons). Also applies to the Seafarers gold picker (same classes). Verified in a real browser with a 20-card/6-each hand: 390px plus buttons x 27..363, 320px x 20..300, all 44x44, no horizontal scroll; 1280px unchanged (32x26). Shots: docs/board/shots/V-001-after-{320,390,1280}.png. No unit test (pure CSS layout).

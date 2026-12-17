# V-001 Discard picker: +/- buttons run off the right edge on phones
- type: bug
- priority: P1
- area: robber/discard
- status: done (917fd1b)
## What's wrong / what to improve
The discard sheet lays 5 resource columns in a row (`.srow`/`.sc`/`.pm`). At 390px the Ore `+` button (x 371-403) is partly off-screen; at 320px the Grain `+` and both Ore buttons (x 293-403) are off-screen, so a player holding ore/grain cannot choose cards to discard. A 7 with 8+ cards in all 5 resources is the normal case for this sheet. Buttons are also 32x44 (< 44 wide).
## Steps to reproduce (or where to look)
1. Phone viewport 320x568 (also 390x844). Fixture: phase 'discard', `discards={'0':20}`, hand with all five resources >= 6.
2. Open `/room/CODE`; measure `[data-testid=discard-ore-plus]` getBoundingClientRect().right = 403 > innerWidth 390 (and 320).
## Expected
Every +/- control fully visible and >= 44x44 at 320px.
## Suggested fix (files/functions if you know them; small and specific)
globals.css ~line 169 (`.srow { flex-wrap: nowrap }`, `.pm button { width: 32px }`) and the discard block GameView.tsx ~811. Let `.srow` wrap, or stack as 5 rows (card, count, - / +) like the trade modal rows (`.tr-row`), which already fit at 320.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-001-discard-picker-clipped-390.png, V-001-discard-picker-clipped-320.png. Reproduced at 320 and 390.

## Resolution
globals.css: new `@media (max-width: 480px)` block at the end — `.modal .srow` stays one nowrap row of 5 flexible columns; each `.pm` becomes a column (+ / count / −, 44x44 buttons). Also applies to the Seafarers gold picker (same classes). Verified in a real browser with a 20-card/6-each hand: 390px plus buttons x 27..363, 320px x 20..300, all 44x44, no horizontal scroll; 1280px unchanged (32x26). Shots: docs/board/shots/V-001-after-{320,390,1280}.png. No unit test (pure CSS layout).

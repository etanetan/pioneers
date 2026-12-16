# V-014 Board only ~200px wide on 320x568 phones; empty hand tray wastes space
- type: visual
- priority: P2
- area: mobile
- status: todo
## What's wrong / what to improve
At 320x568 the fixed HUD (top bar, prompt, hint, player strip 106-163px, tray 418-502px, action bar 494-568px) leaves 238px for the board, so hexes span 209x193px (65% of the width, number tokens ~10px). With zero cards the tray still reserves an 84px high box showing 5 ghost cards plus text. At 360x640 the board is 274px wide of 360. Portrait boards also keep ~44px of ocean margin on each side at 390.
## Steps to reproduce (or where to look)
320x568 and 360x640 base game, empty or small hand: board rect 61-270 x 194-387.
## Expected
Board uses most of the free space; empty tray collapses to a thin strip.
## Suggested fix (files/functions if you know them; small and specific)
`.hand`/`.emptyhand` (globals.css ~543): at <=568px height collapse the empty tray to 1 line ('No cards yet') or overlap it with the board; reduce the viewBox margin in Board.tsx fit (ports included) so hex scale is +10%.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-014-board-small-320.png.

# V-008 Board only 480px wide at 1024x768 (300px dead gutter on the left)
- type: visual
- priority: P2
- area: desktop
- status: todo
## What's wrong / what to improve
`.boardwrap { inset: 40px 244px 100px 300px }` reserves 300px on the left for the Log & chat dock and 244px for the player panels. At 1024px that leaves a 480x628 SVG and the board uses only ~390px (38% of the width); the left 300px is empty ocean except for a small log pill. Same layout at 1180px iPad landscape. Desktop 1440 is fine (board 670px).
## Steps to reproduce (or where to look)
1024x768 non-touch, any game: hexes extent x 354-746.
## Expected
Board grows to fill the free space on mid-size screens; chat dock overlays instead of reserving a column.
## Suggested fix (files/functions if you know them; small and specific)
globals.css:43. Add `media (max-width: 1200px) { .boardwrap { inset: 40px 244px 100px 16px } }` and let the log dock float above the board (it is already a separate absolutely positioned element).
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-008-board-small-1024.jpg.

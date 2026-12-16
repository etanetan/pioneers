# V-011 Phone landscape: trade modal shows only 2 of 5 resources
- type: ux
- priority: P2
- area: trade
- status: todo
## What's wrong / what to improve
At 844x390 the trade panel keeps its full header, description, tab bar and fixed footer (Propose button + error line = ~230px of 390), leaving ~150px for the resource list: only Brick and Lumber (and half of Wool) are visible, the player has to scroll inside a scroll.
## Steps to reproduce (or where to look)
844x390 touch, open Trade in main phase.
## Expected
Landscape trade UI shows all five rows or a compact grid.
## Suggested fix (files/functions if you know them; small and specific)
`.trade-panel` / `media (max-height:500px) and (min-width:600px)` block: hide the sub-header text, put tabs inline with the title, make the give/get columns a 5-column icon grid (cards with +/- under each) and keep the footer one line.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-011-landscape-trade-modal-844.png.

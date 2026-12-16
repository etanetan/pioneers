# V-018 Players differ only by colour: red / orange / green pieces share one shape
- type: enhancement
- priority: P3
- area: board
- status: todo
## What's wrong / what to improve
Player colours are `#e0403a #2f8fe6 #f59e1b #3aa85c #8e5bd4 #14b8c4` and settlements/cities/roads/ships have identical shapes for every player, so red/orange/green (the classic confusion set) are only separable by hue. A proper colour-blind simulation was NOT run (my quick matrix test was not reliable), so this is based on the palette, not on an observation.
## Steps to reproduce (or where to look)
Look at any 4-6p game; compare red/orange/green pieces.
## Expected
Optional colour-blind mode (or default): per-player marker (letter or pattern) on settlements/cities, dashed vs solid road edge.
## Suggested fix (files/functions if you know them; small and specific)
Board.tsx piece rendering: add the player's initial (already shown in the panel avatar) in white on the settlement roof/city body, plus a darker outline pattern per colour; toggle in the settings sheet.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
None (palette inspection).

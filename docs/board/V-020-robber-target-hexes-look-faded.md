# V-020 Robber/move target hexes pulse white (washed out) while the current robber hex looks selected
- type: visual
- priority: P3
- area: robber/discard
- status: todo
## What's wrong / what to improve
When picking a robber hex, all legal hexes get a pulsing white overlay (`fill:#fff fill-opacity:.3`, opacity .45-1), so terrain becomes pale, like it is disabled; the hex currently holding the robber is the only fully saturated one and therefore looks like the highlighted/selected hex. Prompt says 'Tap a glowing hex' but nothing glows. Observed twice (after two different 7s) on base.
## Steps to reproduce (or where to look)
Roll a 7 (or patch phase 'robber') and look at the board at 390x844.
## Expected
Legal targets get a bright ring/glow in an accent colour (e.g. orange stroke + inner glow); the robber hex stays dimmed or is excluded.
## Suggested fix (files/functions if you know them; small and specific)
Board.tsx hex `.pulse` polygon (fill #fff 0.3 / stroke #fff .8): use `stroke:#ff9f1c; stroke-width:4` with `fill-opacity:.12` and a drop-shadow-free glow, similar to the settlement ghosts.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-020-robber-targets-390x2.png (2x crop).

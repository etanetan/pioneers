# V-003 C&K barbarian HUD sits on top of the player panels (phones <= 430px)
- type: bug
- priority: P1
- area: c&k
- status: todo
## What's wrong / what to improve
With C&K on phones the player panels wrap into tall narrow cards (121px tall at 320-390px, 93px at 430px) but the barbarian/HUD bar is positioned at a fixed top of 178px (`.cktop`), so it paints over the bottom third of every panel: hand count, dev/progress counts and knight/defence stats are hidden behind it. Only desktop/768px (panels 43px tall) is clean.
## Steps to reproduce (or where to look)
390x844 (also 320, 360, 430), start a C&K game, measure `.pp` bottom 227 vs `[data-testid=ck-hud]` top 178.
## Expected
Panels and HUD never overlap; all stats readable.
## Suggested fix (files/functions if you know them; small and specific)
globals.css line 444-445 (`.cktop { top: calc(178px ...) }`, `.gv[data-ck] .boardwrap`). Either make panels short in C&K (single-row compact stats like the base game; the vertical stacking comes from `.pp` flex-direction at <=480px) or position `.cktop` from the actual `.players` height (CSS var set from a ResizeObserver, or put the HUD inside the same flex column).
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-003-ck-hud-covers-player-panels-360.png. Measured at 320/360/390/430.

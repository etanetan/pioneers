# V-010 Phone landscape: turn prompt overlaps the top chips (chat, scenario banner)
- type: visual
- priority: P2
- area: mobile
- status: todo
## What's wrong / what to improve
At 844x390 `.promptbox` is centred (`left:50%`, top 4px) over a topbar that is wider in 6p/Seafarers/C&K. In C&K the 'VisQA's turn' pill covers the chat button; in 6p Seafarers it covers half of the scenario banner and the 💬 button, which then cannot be tapped.
## Steps to reproduce (or where to look)
844x390 touch, 6p newShores room or C&K room (spectator or player): compare `.promptbox` and `.topbar` rects.
## Expected
Prompt never overlaps interactive chips.
## Suggested fix (files/functions if you know them; small and specific)
globals.css ~line 179 / 270 (`.promptbox { top: 4px; max-width: 40vw }`): in landscape put the prompt on a second row below the topbar (top: 40px) or right-align the topbar and let the prompt sit between the chips and the player column (compute with `left: calc(...)`).
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-010-landscape-prompt-overlaps-chips-ck.png, V-010-landscape-prompt-overlaps-chips-6p.png.

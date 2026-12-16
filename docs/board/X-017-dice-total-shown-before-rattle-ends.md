# X-017 The dice total is displayed while the dice are still rattling
- type: feel
- priority: P3
- area: board
- status: todo
## What's wrong / what to improve
In the dice panel the total label already shows the final number from the first frame while the two faces cycle random values for ~0.5 s (sampled with a MutationObserver: first mutation `⚅ ⚂ 9`, then faces `⚀ ⚁ 9`, `⚁ ⚀ 9`, `⚅ ⚅ 9`, ...). The suspense is spoiled and the face/total mismatch looks like a glitch. Seen in two rolls (my own and a remote one). Animations are only on when reduced-motion is off.
## Steps to reproduce (or where to look)
1. Install a MutationObserver on the body, roll, read `.dice` innerText sequence.
## Expected
Hide the total (or show "…") until the faces settle.
## Suggested fix (files/functions if you know them; small and specific)
`src/components/GameView.tsx` `Dice` (~line 581) uses `useDiceShuffle` (Fx.tsx ~line 54) for the faces but prints the total from `d`: show the total only after the shuffle settles (or compute it from the shuffled faces).
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (mutation log)

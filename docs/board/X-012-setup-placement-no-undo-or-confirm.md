# X-012 Setup settlement/road placement is instant and cannot be undone
- type: enhancement
- priority: P2
- area: setup
- status: todo
## What's wrong / what to improve
A tap on a glowing spot places the first settlement immediately (checked in the real UI: tap, then the prompt changed to "Place your road" within 1 s). Setup is the most consequential decision of the game and the one place a misplaced finger or a "wait, I meant the 8" is permanent. The tap logic is already careful (nearest spot, A/B chooser for roads) but there is no confirm/undo. Settlement ghosts measure ~25px on a 390px phone. Note this is a design choice that colonist.io shares, so treat as an enhancement.
## Steps to reproduce (or where to look)
1. Phone, vs bots, setup phase. Tap any glowing spot: it is placed and the prompt advances.
2. There is no undo button or confirm.
## Expected
During setup only: after tapping a spot, show the piece as a ghost with ✓ / ✕ buttons (or a 5 s "Undo" toast) before sending the action.
## Suggested fix (files/functions if you know them; small and specific)
`src/components/GameView.tsx` `onVertex`/`onEdge` setup branches: stage the choice in local state when `s.phase==='setup'`, render confirm chips near the `.prompt`, call `act` on ✓. No engine change needed.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (placement observed in the live UI)

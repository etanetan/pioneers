# X-011 A roll does not show which hexes paid out
- type: feel
- priority: P2
- area: board
- status: todo
## What's wrong / what to improve
After a roll the only feedback is the dice panel, a faint "+1 wool" chip that floats near the bottom of the board for ~1.5 s (easy to miss, it sits on the sea under the hexes), and a "Production:" log line that is hidden behind the collapsed log on phones. Nothing lights up the hexes that matched the number, and a roll that gives you nothing says nothing. `Fx.tsx` has pop/robber/dice flashes but no hex flash for production. For a newcomer the number->hex->resource link is the core loop and it is not visible.
## Steps to reproduce (or where to look)
1. Roll on a phone (rolled 5 and got +1 wool): only the chip near the board bottom and the dice box change.
2. `grep -n "flash(" src/components/Fx.tsx`: no production hex flash.
## Expected
For ~1 s after a roll, pulse every hex whose token equals the roll (not the robber hex), and show per-player gain chips next to the matching pieces or in the hand tray; if I got nothing, show a brief "No resources for you".
## Suggested fix (files/functions if you know them; small and specific)
`src/components/Fx.tsx` GameFx: on dice change `flash('[data-testid="hex-N"]','fx-prod')` for hexes with `tokens === dice sum` (hex data on `s.board.hexes`), add `.fx-prod` keyframes in `src/app/extras.css` (respect reduced motion like the other effects).
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (observed on phone; one roll sampled at 0.1/0.5/1/2 s)

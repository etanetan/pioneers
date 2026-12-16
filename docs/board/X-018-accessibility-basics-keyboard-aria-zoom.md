# X-018 Accessibility basics missing: no keyboard shortcuts, no live region, page zoom disabled
- type: enhancement
- priority: P3
- area: desktop
- status: todo
## What's wrong / what to improve
(1) No keyboard handling in the game except chat and the hand stacks (grep `onKeyDown`): roll / end turn / cancel build mode cannot be done from the keyboard on desktop. Board spots (`g[data-testid^=vertex-]`) are not focusable. (2) No `aria-live` region: prompt changes, incoming offers and dice results are silent for screen readers. (3) `export const viewport` sets `maximumScale: 1` (verified in the served HTML: `maximum-scale=1`) which blocks browser pinch-zoom for low-vision users (the board has its own zoom, the rest of the UI does not). (4) Piece ownership is mostly colour (red/blue/orange roads); the player strip has letters, but pieces have no shape/pattern difference. Reduced-motion and sound-off defaults are fine.
## Steps to reproduce (or where to look)
1. Desktop game: Tab through the page, try Space/R/E: nothing rolls or ends a turn.
2. `curl -s https://pioneers-deploy.vercel.app | grep -o 'maximum-scale=1'`.
## Expected
Space = roll / End turn (with focus guard), Esc cancels build mode / closes sheets; `role="status" aria-live="polite"` on `.prompt`; drop `maximumScale: 1`.
## Suggested fix (files/functions if you know them; small and specific)
`src/app/layout.tsx` line 9 (viewport), `src/components/GameView.tsx` (`useEffect` keydown, `.prompt` element), `Board.tsx` is out of scope here.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
curl output (live site) and grep of src

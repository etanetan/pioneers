# V-009 Ocean wave texture stops at a visible rectangle on desktop; hint pill and tray cover harbours
- type: visual
- priority: P2
- area: board
- status: todo
## What's wrong / what to improve
The wave pattern is painted inside the board SVG (`Board.tsx` rect x=-1200..1200 of the viewBox) while the rest of the `.gv` background is a flat gradient, so on desktop/tablet you can see the texture end in a hard line at the SVG box edge (x≈300 on the left and y≈800 at the bottom at 1440x900). Also at 1440x900 the 'Build, trade, or end your turn' hint pill sits over the top-left 3:1 harbour and the hand tray covers the 2:1 brick harbour at the bottom, so harbours become unreadable.
## Steps to reproduce (or where to look)
1440x900 base game, your turn: look at the left/bottom edge of the waves; hint pill at (647,75) over a port circle; tray at (725,760) over the brick port.
## Expected
Texture covers the whole screen (or fades out); harbours never hidden by HUD.
## Suggested fix (files/functions if you know them; small and specific)
Move the wave `<pattern>` rect to a CSS background on `.gv` (or enlarge the SVG to the full viewport with `overflow: visible` + `overflow:hidden` on `.gv`); give `.boardwrap` an inset that keeps `.promptbox`/`.hand` outside the fitted hex+port bounds (board fit already uses 'meet', just include the HUD rects in the inset).
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-009-wave-seam-1440.png (crop). Seen at 1440 and 1024.

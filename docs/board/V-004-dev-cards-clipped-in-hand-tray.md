# V-004 Hand tray clips dev cards at the right edge with no scroll cue
- type: bug
- priority: P2
- area: hand/tray
- status: todo
## What's wrong / what to improve
On phones the hand tray (`.handscroll`, overflow-x:auto) is only ~376px wide. Five resource stacks already end at x≈320, so with all 5 resource types in hand the first dev card is half cut off and every further dev card (Monopoly, Road Building, ...) is fully off-screen. Nothing shows that the tray scrolls (no fade, arrow or scrollbar on touch), so players will not find their dev cards. Same at 360, 390, 430 (dev cards start at x=353-357 regardless of width).
## Steps to reproduce (or where to look)
1. Room with a 4-6p game on a 390x844 phone viewport, human in main phase.
2. Patch hand to e.g. brick 3, lumber 2, wool 4, grain 2, ore 3 and dev = knight 1 + monopoly 1 (QA fixture, `p_hand2` style).
3. Look at the tray: Knight is cut at the edge, Monopoly invisible. Measured: `.handscroll` scrollWidth 453 vs clientWidth 376, dev card rects 357-401 and 407-451 on a 390px screen.
## Expected
All cards reachable at a glance, or an obvious cue that the tray scrolls.
## Suggested fix (files/functions if you know them; small and specific)
`.handscroll`/`.hand.tiny` in src/app/globals.css (~lines 198-208) and the hand render near GameView.tsx:489. Options: render dev cards as a second row or a compact `⚔️3 🎁1` chip row above the stacks on <=480px; or overlap the resource stacks more when dev cards exist; at minimum add a right-edge fade gradient + `scroll-snap`, and auto-scroll so the newest/playable dev card shows.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-004-devcards-clipped-390.png (realistic fixture), V-004-devcards-offscreen-360-fixture.png (extreme fixture, 40 cards + 5 dev types).

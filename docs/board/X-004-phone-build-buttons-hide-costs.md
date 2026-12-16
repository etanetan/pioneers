# X-004 On phones the build buttons show no cost and a disabled tap says nothing
- type: ux
- priority: P1
- area: hand/tray
- status: todo
## What's wrong / what to improve
`.act .cost { display: none }` in the `max-width: 820px` CSS blocks (globals.css lines ~163 and ~186), so on phones Road/Settlement/City/Dev card show only an icon and a label. Desktop shows the cost icons (e.g. "Road 🧱 🌲"). The only place the cost exists on a phone is the `title=` tooltip ("Road: 1 Brick, 1 Lumber"), which touch devices never show. Tapping a disabled button (I tapped Road with 1 lumber + 2 wool) does nothing: no toast, no shake, no "need 1 more brick". A newcomer cannot learn the costs or why the button is dead without leaving the game.
## Steps to reproduce (or where to look)
1. Phone 390x844, vs bots, reach the main phase with an unaffordable hand.
2. Tap `Road`: nothing changes, no message (`.prompt` and hint unchanged). `[data-testid=build-road]` has `disabled`, `title="Road: 1 Brick, 1 Lumber"`.
## Expected
Phone build bar shows the cost compactly (tiny resource dots under the label, or a one-tap "?" cost card), and tapping a disabled build button shows a toast like "Road needs 1 more Brick" (what is missing, or "No legal spot").
## Suggested fix (files/functions if you know them; small and specific)
`src/app/globals.css` lines 163/186 (`.act .cost`): show a 2-icon-wide micro cost row at >=10px instead of hiding. `GameView.tsx` ~line 559 (`build-${k}` button, `disabled=...`): switch from `disabled` to `aria-disabled` + `onClick` that sets a transient toast with the missing resources (cost via `COSTS`, hand via `hand`).
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
X-002-phone-build-bar-no-costs.png

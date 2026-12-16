# V-006 Home: Bots row spills out of the card at <= 360px; auth tabs wrap
- type: visual
- priority: P2
- area: lobby
- status: todo
## What's wrong / what to improve
In the New game card the `Bots 0..5` segmented control is wider than the card: at 320px the `5` button hangs over the card edge onto the blue background (right edge 352 > viewport 320, so it also makes the button semi-transparent/unreadable); at 360px it overshoots the card by ~22px. The auth tabs at 320px wrap into two-line buttons ('Play as / guest', 'Log / in', 'Sign / up').
## Steps to reproduce (or where to look)
Logged in as a guest, open `/` at 320x568 and 360x640, scroll to Bots. Logged out at 320: look at the tab row.
## Expected
Segmented controls stay inside the card; tabs on one line.
## Suggested fix (files/functions if you know them; small and specific)
`.seg` in globals.css (home `.seg .tab` rule has `min-width:44px; min-height:44px`). Add `flex-wrap: wrap` / smaller `min-width` and `white-space: nowrap` on `.seg`/auth tabs for <=360px (or render bots as a select/stepper).
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-006-home-bots-row-overflow-360.png, V-006-auth-tabs-wrap-320.png. Reproduced at 320 and 360.

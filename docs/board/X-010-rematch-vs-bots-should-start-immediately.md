# X-010 Rematch drops you in the lobby (with Start 1300px down) instead of a new game
- type: ux
- priority: P2
- area: lobby
- status: todo
## What's wrong / what to improve
Tapping `Rematch` after a solo-vs-bots game returns to the full lobby, where the host must scroll to the bottom and tap Start again (same layout as X-001). For a game with only bots as opponents there is nothing to wait for. Observed once after a win; the lobby is the same page that X-001 measured at 1285px.
## Steps to reproduce (or where to look)
1. Finish a game vs bots, tap Rematch.
2. Land in the lobby (Players 3/3, full settings), no game running.
## Expected
If all non-bot seats are the same humans and the rematch requester is host, start the new game immediately (or at least scroll/focus the Start button and show "Start rematch").
## Suggested fix (files/functions if you know them; small and specific)
`server/hub.ts` `rematch()` (~line 186) resets to lobby; add an auto-start branch when every seat is a bot or has already tapped Rematch. Client side: `Winner.tsx` Rematch button.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (see X-001 for lobby layout)

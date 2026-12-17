# F-003 Invite page shows "1/3 players" and a Join button for a room that is already full of bots
- type: bug
- priority: P2
- area: lobby
- status: todo
## What's wrong / what to improve
`src/app/join/[code]/page.tsx` builds the count as `room.seats.length / maxPlayers`. Bot seats are added at start and are only represented by `settings.bots`, so a lobby with 1 human + 2 bots (3-player) reads "1/3 players", offers "Join game", and then fails with "Game is full" after the guest has typed a name. The room lobby itself correctly says "Players (3/3)".
## Steps to reproduce (reproduced in UI and via API)
1. Create a 3-player room with 2 bots. Open /join/CODE as a new guest, pick a name: "Game CODE · 1/3 players · lobby", "Join game".
2. Tap Join -> red "Game is full" (`POST join` -> `Game is full`).
## Expected
Count includes bots (`seats.length + settings.bots`), and a full room shows "Full - watch" instead of Join.
## Suggested fix
In the join page use `room.seats.length + room.settings.bots` for the count and hide/disable the join button when it equals `maxPlayers` (offer the Watch link, as for started games).
## Evidence
docs/board/shots/F-003-invite-full-count.png

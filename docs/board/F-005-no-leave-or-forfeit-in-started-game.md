# F-005 There is no way to leave or forfeit a started game; abandoned games stay in "My games" for 7 days
- type: enhancement
- priority: P2
- area: lobby
- status: todo
## What's wrong / what to improve
`Hub.leave()` returns immediately unless `status === 'lobby'` (the API answers 200 with no change) and the game UI has no Leave/Resign button (the only Leave is in Lobby.tsx). `Hub.mine()` lists every non-`over` room the user has a seat in, and playing rooms live 7 days (`ROOM_TTL.playing`), so abandoned/dead games pile up in the Home "My games" list with no way to remove them. A player who must go cannot hand their seat to a bot, so everyone else waits (see F-006).
## Steps to reproduce (code review + API; not a visual repro)
1. Start any game, POST `{t:'leave'}` -> 200, seat unchanged. 2. `GET /api/rooms/mine` keeps returning the room until it finishes or expires.
## Expected
A seated human can leave a running game from the menu: their seat is taken over by a bot of the room's level (or auto-played) and the room is removed from their My games list; if every human has left the room is deleted/ended.
## Suggested fix
`Hub.leave`: for `status === 'playing'` set `seat.bot = r.settings.botLevel` (keep the name, add "(bot)"), `userId` = negative id so `mine()` drops it; delete the room when no human seat remains. Add a "Leave game" entry in the GameView menu with a confirm.
## Evidence
server/hub.ts `leave()` early return; `mine()` filter `r.status !== 'over'`.

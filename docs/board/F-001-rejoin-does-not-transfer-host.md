# F-001 Rejoining a lost-cookie host leaves the room with no host (cannot start, change settings, or hand over)
- type: bug
- priority: P1
- area: lobby
- status: todo
## What's wrong / what to improve
`Hub.rejoin()` (server/hub.ts) re-points `seats[i].userId` to the new guest id but never updates `room.host`. If the host lost their cookie and used "Rejoin as <name>", `room.host` still holds the dead old guest id, so `hostSeat` is -1: nobody can press Start, change settings, or (after a rematch, which resets to a lobby) start the next game. `hub.leave()` does not repair it either (`r.host === u.id` is false). The invite page also says "Someone invited you" (`seats[hostSeat]?.name`).
## Steps to reproduce (reproduced 3 times: once in the real UI, twice by script)
1. Host creates a room (guest A), a second player joins. Host's cookie is lost (new browser context); open /room/CODE as a fresh guest with the same name, click Rejoin.
2. Start / change settings -> "Only the host can start" / "Only the host can change settings" for everyone. `GET /api/room/CODE` -> `hostSeat: -1`.
UI case: I rejoined in a running game, the game finished, pressed Rematch: the lobby showed `hostSeat -1` and 30 of 32 buttons disabled (all settings greyed, no Start).
Script (MemoryBackend): create room as `Hosty`, `Other` joins, new guest `Hosty` sends `{t:'rejoin'}` at now=100000 -> `start` error "Only the host can start" for both; after rejoined host `leave`s, hostSeat is still -1.
## Expected
Rejoining a seat that belongs to the host transfers hosting to the new id; a room whose host id matches no seat gets the first human seat as host.
## Suggested fix
In `Hub.rejoin`: `if (r.host === oldUserId) r.host = u.id` (read oldUserId before overwriting). Also in `Hub.leave`/`Hub.rematch`/room view: if no seat has `userId === r.host`, set `r.host` to the first human seat. Add a test in tests/spectate-rematch.test.ts.
## Evidence
Script output: `rejoin err undefined mySeat 0 hostSeat -1 / start as rejoined host -> Only the host can start / start as other -> Only the host can start / settings as rejoined host -> Only the host can change settings`.

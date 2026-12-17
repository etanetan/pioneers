# F-007 New World: the order of the face-down port tiles is sent to every client
- type: bug
- priority: P3
- area: seafarers
- status: todo
## What's wrong / what to improve
In "New World" the port tiles are drawn face-down at random, one per turn. `viewFor()` (src/engine/view.ts) redacts `sf.fog` and dev tokens but leaves `sf.portPool` intact, so `GET /api/room/CODE` returns the exact future draw order (e.g. `["any","grain","any","ore","wool",...]`), also to spectators. A player reading the network tab can plan settlements around the next ports.
## Steps to reproduce (reproduced on a live room, API)
1. Create a `newWorld` room (3p + 2 bots), start it. 2. `GET /api/room/CODE` -> `room.game.sf.portPool` is a full list of 10 port types, `portTurn: 0`.
## Expected
Clients only get the count (the UI uses `portPool.length`), not the types.
## Suggested fix
In `viewFor`, replace `portPool` by an array of `'?'` of the same length (or a separate `portPoolLeft` number) and adjust the one reader in `GameView.tsx` (`s.sf.portPool.length`) if needed. The engine/legal-edge logic is server-side only.
## Evidence
Output of `GET /api/room/FD9N9A` (newWorld): `ports True ['any','grain','any','ore','wool','any','any','any','lumber','brick'] 0`.

# X-014 Invite link needs three steps and shows a different player count than the lobby
- type: ux
- priority: P3
- area: lobby
- status: todo
## What's wrong / what to improve
Opening `/join/CODE` as a new guest: type name, tap Continue, then a second screen "Joining as X" with another `Join game` button. The card also says "1/3 players" while the lobby the same instant says "Players (2/3)" (the bot seat is not counted on the invite page). Both seen once with a greedy bot in the room.
## Steps to reproduce (or where to look)
1. Host room with 3 seats + 1 bot, open `/join/CODE` in a fresh browser.
2. Continue, then Join game; compare "1/3 players" vs lobby "Players (2/3)".
## Expected
Joining happens when the name is submitted (or the first button reads "Join game"), and the count includes bots (or says "1 player + 1 bot, 1 seat free").
## Suggested fix (files/functions if you know them; small and specific)
`src/app/join/[code]/page.tsx` (the only file under `src/app/join/`) and the component it renders (look for "invited you"); count from `room.seats.length` not human seats.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (observed at 1280x800 and on the live lobby)

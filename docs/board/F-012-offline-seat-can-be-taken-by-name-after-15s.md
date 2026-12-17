# F-012 Any visitor can take over a guest seat by typing its name once the owner has not polled for 15 s
- type: enhancement
- priority: P3
- area: auth
- status: todo
## What's wrong / what to improve
`Hub.reclaimSeat` lets any signed-in guest whose name equals an offline guest seat's name take that seat (cookie-loss recovery). "Offline" = no poll for `ONLINE_MS` = 15 s, and polling stops while a phone tab is hidden (`document.hidden`), so a player who answers a message or switches apps for 20 s can lose their seat to a spectator who sees the name on screen and has the link. No confirmation reaches the original owner.
## Steps to reproduce (code review + earlier QA reproduction of the rejoin panel)
1. Player A (guest "Ann") is in a game, locks the phone for >15 s. 2. Spectator opens the link, signs in as guest "Ann" and presses "Rejoin as Ann": seat taken (`rejoin` returns null).
## Expected
Longer grace for guest seats (e.g. 2-3 min) or a short secret (the seat's join code) in the rejoin flow; at least a chat/log line "Ann's seat was taken over".
## Suggested fix
`ONLINE_MS` is shared with the presence dots: add a separate `REJOIN_AFTER_MS = 120000` in `reclaimSeat`, and push a log line in `rejoin`.
## Evidence
server/hub.ts `reclaimSeat()`; src/app/room/[code]/page.tsx rejoin panel text "A seat that is still connected can't be taken over."

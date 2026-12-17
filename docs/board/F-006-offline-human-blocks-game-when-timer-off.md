# F-006 With the turn timer Off (the default) one offline human freezes the game for everybody
- type: enhancement
- priority: P2
- area: network
- status: todo
## What's wrong / what to improve
Bots and timers only advance while someone polls, and the default turn timer is Off. If a human closes the tab or loses signal on their turn (or owes a discard after a 7), the game waits indefinitely: other humans see "Waiting for discards (X)" / "X's turn" with the red offline dot but no action to take. Only the host-chosen 60 s/2 m timer helps, and nobody can change it once the game has started.
## Steps to reproduce (reasoned from code, server sim confirmed that timer-driven auto-play works)
1. 2 humans + bot, timer Off. Player B closes the browser on their turn. Player A can only wait (`hub.advance` skips seats without a deadline).
## Expected
A way out for the remaining players: e.g. "Skip offline player" / "Let a bot play for X" after the seat has been offline for 2+ min, or an automatic offline-seat timer even when the lobby timer is Off.
## Suggested fix
In `Hub.touchTimer`/`advance`: if the actor's seat has not polled for 120 s (`seen` map is available in `roomOp`), use a 60 s deadline regardless of `settings.turnTimer`. Or add a host-only `settings` change during `playing` for `turnTimer`.
## Evidence
server/hub.ts `touchTimer` returns `deadline = null` when `settings.turnTimer` is 0.

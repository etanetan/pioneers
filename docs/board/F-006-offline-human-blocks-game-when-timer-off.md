# F-006 With the turn timer Off (the default) one offline human freezes the game for everybody
- type: enhancement
- priority: P2
- area: network
- status: done (COMMIT)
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

## Resolution
- Server (`server/hub.ts`, `room-service.ts`, route whitelist): `roomOp` passes per-seat last-poll times to the Hub. `Hub.stall()` finds the first human the game is waiting on (current/setup/ports/discard/gold/respond/displace actor, or a human target of a bot's open trade offer) that has not polled for 60 s; `RoomView.stall = {seat, offlineMs, skippable}` (skippable after 120 s = a further 60 s). New message `{t:'skip'}`: any seated human; refused unless the blocker is offline >=120 s (never while online, bots never stall, spectators refused). It auto-plays that seat via `autoMove` (discard/gold restricted to the offline debtor, trade offer -> reject) repeatedly until the seat no longer blocks, logs "X was offline — a move was played for them." Works with the turn timer on or off; timers/bots untouched. The presence signature `p` gains a `|<seat>w|s` suffix so idle pollers receive the banner without a version bump.
- UI: `StallBanner` in GameView ("⏸ Waiting for X — offline", then a "Skip X's turn" button; "Skip available shortly" before that) + `.stallban` CSS block at the end of globals.css.
- Tests: `tests/stall.test.ts` (6): warn/skip thresholds, not skippable while online, spectator refused, setup autoMove progress, discard (only offline debtor), robber, bot-offer target auto-reject, bot actor no stall.
- Browser (real Redis, 3 guests, dev :3313, timer Off): phone 390x844 + desktop banner and skip verified; skipping played the offline seat's roll+turn and passed to the next seat. Shots: `shots/F-006-after-skip-phone.png`, `F-006-after-skip-desktop.png`.
- Left: skipping is manual (no automatic skip); after a skip the same offline seat is immediately skippable again on its next turn.

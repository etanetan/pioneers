# F-002 After "Sign in to rejoin" the page stays a spectator view; the Rejoin panel only appears after a manual reload
- type: bug
- priority: P2
- area: auth
- status: todo
## What's wrong / what to improve
A player whose cookie was lost opens /room/CODE and sees the spectator board with a "Sign in to rejoin" button. They sign in as a guest with their old name; the sign-in form closes, but the page keeps the spectator view (top bar "Spectating", no "Sign in to rejoin" button any more, no Rejoin panel). Nothing tells them what to do; only a full reload shows the `rejoin-btn` panel ("A seat named X is offline...").
## Steps to reproduce (reproduced twice, local dev)
1. Game in progress with an offline guest seat named `QAF-One`. In a browser without the cookie open /room/CODE (spectator board).
2. Tap "Sign in to rejoin" -> Play as guest -> name `QAF-One` -> Continue.
3. Page still shows "Spectating" and the prompt of the game. After `location.reload()` the "Rejoin as QAF-One" panel is shown.
## Expected
After sign-in succeeds the room page re-evaluates: show the rejoin panel (or auto-join) without a reload.
## Suggested fix
`src/app/room/[code]/page.tsx`: the auth form's `onDone` should call `refresh()` of `useMe` AND restart/refetch `useRoom` (e.g. key the hook on `me?.id`, or bump `vRef` to -1 so the next poll returns the room view with `canRejoin`). The room view depends on the caller, but the poll uses `?v=` and gets `unchanged:true`, so the stale spectator view is kept: include the viewer id in the poll presence signature (`p`) or reset `vRef` when `me` changes.
## Evidence
Observed in session qa-func (room TDWWEE) and qa-func2 (room FXBNXC): after Continue `document.body` still showed the spectator board, `/api/me` returned the new guest, `[data-testid=rejoin-btn]` absent until reload.

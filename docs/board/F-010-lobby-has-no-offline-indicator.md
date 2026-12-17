# F-010 Room lobby gives no sign when the connection is lost (only the in-game view shows "Reconnecting...")
- type: ux
- priority: P3
- area: network
- status: todo
## What's wrong / what to improve
`useRoom` tracks `connected`, but only `GameView` renders the "Reconnecting..." chip. In the lobby (and the rejoin / spectate panels) going offline for 5+ s (CDP `Network.emulateNetworkConditions offline`) shows no change: player dots stay green, Start stays enabled, and clicking it fails silently or with a short toast.
## Steps to reproduce (reproduced once)
1. Open a lobby, emulate offline for 5 s: page text unchanged. In-game the chip exists.
## Expected
Same "Reconnecting..." chip in the lobby.
## Suggested fix
Pass `connected` from `src/app/room/[code]/page.tsx` to `Lobby` and render the `chip warn` there; also dim the player dots.
## Evidence
Page text identical before/after the offline window; `src/components/GameView.tsx:289` is the only user of `connected`.

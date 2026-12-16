# X-001 Start game button is ~1300px down the lobby on phones
- type: ux
- priority: P1
- area: lobby
- status: todo
## What's wrong / what to improve
When you create a game vs bots on a phone (390x844) the lobby shows players, then the whole scenario list and every setting, and the `Start game` button is at y=1285 of a 1414px page (measured twice, two rooms). The room is already full (you + bots) so the only useful action is hidden 1.5 screens down. A newcomer sees a settings wall and no obvious next step.
## Steps to reproduce (or where to look)
1. Phone 390x844, guest, Create game (3 players, 2 bots).
2. In the lobby note that `[data-testid=start-game]` has `getBoundingClientRect().top + scrollY == 1285.75`.
## Expected
When the host can start (seats+bots >= min), a start button is visible without scrolling (sticky bottom bar), or the settings block is collapsed behind a "Change settings" row under the player list.
## Suggested fix (files/functions if you know them; small and specific)
`src/components/Lobby.tsx` ~line 67 (`start-game`): render it in a `position: sticky; bottom: 0` footer on `max-width: 820px`, or move it above the Settings card for the host. Keep the existing disabled label ("Need N more players").
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
X-001-lobby-start-below-fold.png (top of lobby; Start is not visible)

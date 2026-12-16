# X-013 Waiting room has no chat and gives no feedback when a friend joins
- type: ux
- priority: P2
- area: lobby
- status: todo
## What's wrong / what to improve
Players wait in the lobby until the host starts. `Lobby.tsx` has no chat (grep for "chat" in the file: no matches), no ready state, and no sound/title/flash when someone joins; a joined guest only sees faded settings and "Waiting for the host to start…". Friends who arrive via invite cannot say "give me 2 min" or "pick 12 VP". The in-game chat exists but only after the game starts.
## Steps to reproduce (or where to look)
1. Host creates a room, a second browser joins via the invite link.
2. Compare the host/guest lobby: roster only, no chat box, no join toast.
## Expected
Reuse the in-game chat box in the lobby (two lines is enough), and flash the roster row + play the join sound (when enabled) as seats fill; non-host sees who the host is ("Waiting for FeelNewbie to start…").
## Suggested fix (files/functions if you know them; small and specific)
`src/components/Lobby.tsx`: render the chat component used by `GameView.tsx` (~line 455 `chat-input`, same `send({t:'chat'})`). `hub.chat` (server/hub.ts ~336) only needs a seat, not a started game, so no server change; note `rematch()` clears `r.chat`.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
X-001-lobby-start-below-fold.png (roster only, no chat)

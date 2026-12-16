# V-016 Replay viewer shows live prompts ("Wait for your turn to place") and a Spectating chip
- type: ux
- priority: P3
- area: replay/stats
- status: todo
## What's wrong / what to improve
In `/replay/CODE` the read-only board reuses GameView: the chip says '👁 Spectating', the prompt reads 'Ada (bot) is placing a settlement…' and the hint 'Wait for your turn to place', and the chat toggle remains. It reads like a live game, not a recording; the scrub bar buttons are also 36px wide.
## Steps to reproduce (or where to look)
Finish a game (or patch room.status='over' with a recorded replay), open `/replay/CODE` at 390x844.
## Expected
Replay chrome: '⏪ Replay' chip, prompt shows the logged action ('Ada placed a settlement'), no chat toggle.
## Suggested fix (files/functions if you know them; small and specific)
ReplayViewer.tsx passes a spectator room view to GameView; add a `replay` prop that swaps the chip text and prompt/hint strings (GameView.tsx ~285 and the promptbox).
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-016-replay-live-prompts-390.png.

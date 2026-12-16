# X-009 Game-over sheet covers the board and has no way to close it
- type: ux
- priority: P2
- area: replay/stats
- status: todo
## What's wrong / what to improve
When someone wins, `Winner.tsx` shows a full-height modal (`.modal.win`, 844px tall on a phone) containing standings and stats, and the only exits are Rematch, Replay and Back to lobby. There is no close/"View board" control, so a player cannot look at the final position (who built what, where the robber ended) without opening a replay. Seen once on the phone win; the modal has no close handler (Winner.tsx lines 40-60).
## Steps to reproduce (or where to look)
1. Win a game (fixture: 9 VP + city upgrade).
2. The overlay instantly covers the board; look for an X / "View board": none.
## Expected
A "View board" / collapse control that minimises the sheet to a bar ("🏆 FeelNewbie wins - Show results") so the board is visible, with Rematch still reachable.
## Suggested fix (files/functions if you know them; small and specific)
`src/components/Winner.tsx`: add `const [open,setOpen]=useState(true)`; when closed render a small fixed bar instead of `.modal.win`. Keep the existing sheet for the default state.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (observed on the win screen; sheet height 844 = full viewport)

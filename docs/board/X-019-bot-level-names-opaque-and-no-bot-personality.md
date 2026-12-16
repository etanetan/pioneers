# X-019 Bot level buttons ("random / greedy / smart") mean nothing to a newcomer
- type: ux
- priority: P3
- area: bots
- status: todo
## What's wrong / what to improve
The lobby offers Bot level `random | greedy | smart` with no explanation and `smart` pre-selected. A first-time player cannot tell that "random" is a toddler and "smart" will beat them, so the likely first game is vs smart bots. The bots are named Ada, Bram, Cleo, Dax, Edda with "(bot)" and no personality (`BOT_NAMES` in server/hub.ts) so nothing in the log tells you why a bot did something.
## Steps to reproduce (or where to look)
Lobby with Bots >= 1: read the Bot level control; no hint text.
## Expected
Labels "Easy (random) / Medium (greedy) / Hard (smart)" with a one-line description, and default "Medium" for guests with 0 wins (or when `FeelNewbie` has played < 3 games).
## Suggested fix (files/functions if you know them; small and specific)
`src/components/Home.tsx` line 55 and `src/components/Lobby.tsx` (bot level control); keep the stored value `random|greedy|smart`, only change labels/title.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
X-001-lobby-start-below-fold.png (settings list; bot level row is lower down)

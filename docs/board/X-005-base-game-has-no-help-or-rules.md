# X-005 No help / cost card / "how to win" for the base game
- type: ux
- priority: P2
- area: other
- status: todo
## What's wrong / what to improve
The rules sheet (`RulesSheet`) and its top-bar button only exist for scenarios (`{sc && <button className="chip scbanner" ...>}` GameView.tsx ~286). In a base game the top bar is just: game code, VP target, sound, chat. There is no way to see building costs, what the dice/7 do, what Longest Road/Largest Army need, or how to win, and no link to any rules page from landing, lobby or game. The Home page has no "How to play" either.
## Steps to reproduce (or where to look)
1. Start a base game. Look at the top bar: no help control.
2. Tap every chip: game code, 🏆 10 VP, 🔇, 💬 - none explain the rules.
## Expected
A `?` chip in the game top bar (and a link on the landing page) opening a one-screen cheat sheet: building costs, the VP sources (settlement 1, city 2, Longest Road 2 at >=5 roads, Largest Army 2 at >=3 knights, VP cards), "7 = discard if >7 cards + robber", bank 4:1 / ports 3:1 / 2:1, and the target VP of this game.
## Suggested fix (files/functions if you know them; small and specific)
Reuse the `RulesSheet` modal in `src/components/ScenarioPanels.tsx` (`def.rules` list) with a static base-rules list; render the chip when `!sc` in `GameView.tsx` ~line 286. Costs can come from `COSTS` in the engine so they never drift.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (top bar visible in X-002 screenshot)

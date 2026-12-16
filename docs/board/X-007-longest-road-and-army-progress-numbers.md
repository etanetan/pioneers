# X-007 Longest Road / Largest Army show only a holder badge, no lengths or progress
- type: ux
- priority: P2
- area: board
- status: todo
## What's wrong / what to improve
The player strip shows 🃏 cards, 📜 dev cards, ⚔️ knights played, and a 🛣️/🛡️ icon only for the current holder (GameView.tsx ~402). Nobody can see their own road length, the holder's length, or "need 5". The two emoji are title-only tooltips (invisible on touch). Players cannot answer "how close is everyone to winning" beyond the public VP circle: no "needs N for Longest Road", no hint when someone is 1-2 VP from the target. The end-game stats screen computes "Longest road reached" so the data exists in the engine.
## Steps to reproduce (or where to look)
1. Start a base game, build a few roads.
2. Look at the strip: no road length anywhere; only the holder gets 🛣️.
## Expected
Strip shows `🛣️ 4` (my longest road length, accent when I hold it) and `⚔️ 2`; holder badge reads e.g. "🛣️ 6 (2 VP)". Add a thin "VP x/target" under the VP circle or highlight a panel in gold when a player is within 2 VP of winning.
## Suggested fix (files/functions if you know them; small and specific)
`src/components/GameView.tsx` PlayerStrip (~395-405). Longest road length per player: `longestRoadLength(s, p)` in `src/engine/game.ts` line 398 (GameView already casts `s as unknown as GameState` for engine helpers, ~line 54); army size is `s.largestArmy.size` / `p.knightsPlayed`. Add `aria-label`s instead of title-only spans.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (code reading plus phone strip screenshots in X-002)

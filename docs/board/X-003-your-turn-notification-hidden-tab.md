# X-003 No "it is your turn" / "trade offered" signal when the tab is in the background
- type: feel
- priority: P1
- area: network
- status: todo
## What's wrong / what to improve
`document.title` is always "Pioneers" (verified on my turn, during an incoming trade offer, and while waiting - 3 observations), there is no `navigator.vibrate`, no Notification and no favicon badge anywhere in `src` (grep). The only turn cue is the in-page orange prompt and a `turn` sound, and sounds are OFF by default. In a 2-3 human game on phones (the whole point of invite links) a player who switched to another app has no idea the table is waiting. Polling also pauses while the tab is hidden, so nothing could notify them anyway until they return.
## Steps to reproduce (or where to look)
1. Two sessions in one game (host + invited guest).
2. Background session B, let session A finish its turn; read `document.title` in B on its turn: still "Pioneers".
3. `grep -rn "document.title\|vibrate\|Notification" src` returns nothing.
## Expected
- Title becomes "(1) Your turn - Pioneers" (or "Trade offer - Pioneers") when it is my turn / an offer needs an answer, and resets afterwards; also set it when it is hidden and the poll resumes.
- Short `navigator.vibrate(60)` on turn start and incoming offer (phones, feature-detected).
- Optional: tiny sound for "your turn" even with other sounds off, or a one-time prompt to enable sound.
## Suggested fix (files/functions if you know them; small and specific)
`src/components/Fx.tsx` already detects "my turn started" (the `myTurnNow` diff near line 47) - add `document.title`/vibrate there, plus a `useEffect` in `TradeBanner`/`GameView` for an offer addressed to me. For true background alerts the poll loop (`src/lib/api.ts` `useRoom`) would need to keep a slow poll while hidden; keep that out of scope for this item.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (code grep + title read in 3 states)

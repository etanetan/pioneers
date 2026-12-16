# X-016 The hint "Watch the log - trade offers appear here" shows while an offer is on screen and says nothing useful
- type: ux
- priority: P3
- area: hand/tray
- status: todo
## What's wrong / what to improve
Whenever it is not my turn the hint is this one string (`nextHint` fallback in `src/lib/sfui.ts` line 128). I saw it on three different occasions, including with an incoming offer banner directly below it and with the log collapsed (on phones the log is hidden by default so "watch the log" cannot be followed). The prompt above only says "Bram (bot)'s turn".
## Steps to reproduce (or where to look)
1. Phone game, bot's turn: hint reads "Watch the log - trade offers appear here".
2. Bot offers a trade: banner appears; hint is unchanged.
## Expected
Contextual text: "Bram is building…", "Bram offered you a trade - accept, decline or counter", "Waiting for Ada to discard", otherwise nothing at all; if the log is mentioned make it a button that opens it.
## Suggested fix (files/functions if you know them; small and specific)
`src/lib/sfui.ts` line 128: take `s.trade` and `room.botSeat` into account; `GameView.tsx` line ~296 renders `hintline`.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (3 observations)

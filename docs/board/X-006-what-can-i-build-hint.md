# X-006 The main-phase hint never says what you can build; End turn is primary even with unspent resources
- type: ux
- priority: P2
- area: hand/tray
- status: todo
## What's wrong / what to improve
In the main phase the hint line is the same generic "Build, trade, or end your turn" whether you hold nothing or 15 cards (`nextHint` in `src/lib/sfui.ts`, base game falls to the default). After the roll the orange primary button is `End turn` even when you can afford a city (I held 5 grain + 5 ore + settlements: no cue). There is no confirm or nudge before ending a turn with affordable builds, and nothing says "you hold 8+ cards, a 7 will cost you".
## Steps to reproduce (or where to look)
1. Fixture or play to a hand with enough for a settlement/city.
2. After rolling, read `[data-testid=next-hint]`: "Build, trade, or end your turn". The affordable build button is not emphasised; End turn is the orange primary.
## Expected
When it is my turn in `main`, the hint (or a small chip) lists what is affordable: "You can build: City, Dev card". Affordable build buttons get a subtle ring. Optional: a once-per-turn soft confirm ("You can still build a City - end turn anyway?"), and a tray warning when hand >= 8 ("7 would make you discard N").
## Suggested fix (files/functions if you know them; small and specific)
`src/lib/sfui.ts` `nextHint` (needs `hand` + spot legality already computed as `spotOk` in `GameView.tsx`; pass the affordable list in via `o`). Ring: add `.act.can` class next to the `disabled` logic at GameView.tsx ~559.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (hint text read from DOM in main phase, three games)

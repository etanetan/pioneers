# F-011 Pirate Islands: bots at 10-13 VP never capture their fortress in ~12% of games (500-turn cap)
- type: bug
- priority: P3
- area: bots
- status: todo
## What's wrong / what to improve
In The Pirate Islands a player wins only with VP >= target AND the own fortress captured (`piratesWinOk`). In a seeded all-bot sweep (20 games x 3p and 20 x 4p, mixed levels) 5 of 40 games hit the 500-turn cap with leaders sitting at 12-13 VP and ship-trading 4:1 forever, e.g. seed 9134 (3p: vp 5/13/13, turn 501, log "smart1 trades 4 ore for 1 grain"), 9168, 9355, 9287, 9338. No illegal move or stall - the bots just don't finish. A human + bots game in this scenario can therefore run for hours, and the lobby has no hint that bots may never win.
## Steps to reproduce
`playGame(9134, ['random','smart','greedy'], {scenario:'pirates', maxTurns:500})` -> `capped`, `vp [5,13,13]`. Sweep: 18/20 finished at 3p, 17/20 at 4p; every other scenario/size finished 20/20 (tribe, fog, newWorld, C&K included; 5-6p too).
## Expected
Bots with enough VP prioritise warships + the fortress line (see `src/bots/sf.ts` ~line 340-410) so >99% of games finish.
## Suggested fix
In the pirates branch of the bot move picker: when `totalVP >= vpTarget` and fortress not captured, weight warship purchases and the ship line to the fortress above any other build / trade.
## Evidence
Numbers above (scripts/qa_sweep.ts, local only).

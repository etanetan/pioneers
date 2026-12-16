# TODO (next 3)
1. Phone follow-ups from the C&K/6p QA pass: top-bar chips (💬 42×32, Game code, VP) are still under 44 px — needs a row-height rework so the prompt pill does not collide; Espionage Play is enabled when no opponent holds progress cards (opens a dead-end disabled picker); build buttons do nothing when you cannot afford a piece (disable or say why); spectator setup hint says "Wait for your turn to place".
2. Verify 5-6 player + C&K 5-6 numbers against the official extension rulebooks (docs/rules/p56.md warnings); browser-click C&K knight move/displace (displacement), Treason and Guild Dues pickers.
3. Room TTL/cleanup in Redis + rate limiting; watch Upstash command budget.

## Open from the phone QA pass (t_d7c820cd, 2026-12-16)
- Top-bar chips under 44 px on phones (layout change needed, logged above).
- Espionage: Play enabled with 0 targets → opens a modal with every target disabled (only ✕ closes it).
- SBP / main build buttons: tapping Road with no brick+lumber does nothing and gives no reason.
- Spectator during setup: hint "Wait for your turn to place" (spectators never have a turn).
- Discard / Wedding card row scrolls horizontally on a 390 px phone (CLOTH/COIN/PAPER off-screen) with no visible scroll hint.
- Not re-clicked in the real browser this pass: knight displace (pushing another knight), Treason, Guild Dues / Commercial Harbor / Invention pickers, 6p SBP building a piece, rematch from a *bot's* win overlay, spectator on a phone viewport.

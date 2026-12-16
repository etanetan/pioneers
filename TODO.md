# TODO (next 3)
1. Phone follow-ups from the C&K/6p QA pass: top-bar chips (💬 42×32, Game code, VP) are still under 44 px — needs a row-height rework so the prompt pill does not collide; Espionage Play is enabled when no opponent holds progress cards (dead-end disabled picker); spectator setup hint says "Wait for your turn to place"; discard/Wedding card row scrolls horizontally on 390 px.
2. UI polish toward colonist.io (ORCHESTRATOR.md 2026-12-15 feedback): illustrated terrain, cream chrome, real card faces, board fit. Needs colonist in-game screenshots from Ethan (bot-blocked for automation).
3. Hardening before sharing widely: Redis room TTL/cleanup, rate limits, ws/origin checks; watch Upstash command budget.

## Later
- Greedy C&K bots (knight timing only fixed for smart); bots proposing trades in C&K.
- End-game stats screen (dice histogram, resources gained, VP breakdown).
- Browser click-through: SBP building, knight move/displace, Treason/Guild/Espionage modals.
- Seafarers 5-6p and more C&K+Seafarers lobby scenarios: BLOCKED on rulebook text (see docs/rules/p56.md, ck.md §11).
- Vercel auto-deploy on push (needs Ethan's OK); (replays, animations, sounds: done.)
- Browser click-through still open: knight displace, Treason (now same-or-lower strength), Guild Dues / Commercial Harbor / Invention pickers, 6p SBP building a piece, rematch from a bot's win overlay, spectator on phone.
- Paired Players 5-6 rule (official replacement for the SBP) not implemented; official 5-6 harbor frame positions / lettered number spiral not reproduced.

# TODO (next 3)
1. Decide on the unmerged branches `wt/audit` (5-6p + C&K rules audit vs official rulebooks) and `wt/ckqa` (phone QA fixes, C&K redacted-view crash fix) — review + merge.
2. UI polish toward colonist.io (ORCHESTRATOR.md 2026-12-15 feedback): illustrated terrain, cream chrome, real card faces, board fit. Needs colonist in-game screenshots from Ethan (bot-blocked for automation).
3. Hardening before sharing widely: Redis room TTL/cleanup, rate limits, ws/origin checks; watch Upstash command budget.

## Later
- Greedy C&K bots (knight timing only fixed for smart); bots proposing trades in C&K.
- End-game stats screen (dice histogram, resources gained, VP breakdown).
- Browser click-through: SBP building, knight move/displace, Treason/Guild/Espionage modals.
- Seafarers 5-6p; more C&K+Seafarers scenarios in lobby (only New Shores + Through the Desert now).
- Vercel auto-deploy on push (needs Ethan's OK); animations/sounds; replays.

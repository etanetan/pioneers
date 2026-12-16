# Progress

## M2 — multiplayer + lobby + auth (DONE, local only)
- Engine: `proposeTrade / respondTrade (accept|reject|counter) / confirmTrade / cancelTrade`, `vpTarget` option, `actorFor()` (who may send an action), `viewFor()` (per-player redaction), `autoMove()` (timer expiry / fuzz).
- Server (`server/`): Node http + `ws`, SQLite (better-sqlite3). Rooms persisted as JSON after every action, reload on restart. Server-authoritative: clients send intents, server checks seat == actor.
- Auth: guest (name only) or account (username+password, scrypt-hashed, session cookie `pid`). Win/game stats for accounts.
- Lobby: create (3/4 players, VP 8/10/12, turn timer off/60/120s, public/private), invite link `/join/<code>`, public list, "your games", reconnect (cookie + WS auto-reconnect).
- Hidden info: other players' hands/dev cards sent as counts only. Deck + RNG never sent.
- Chat + log merged feed; turn timer auto-plays when expired.
- Verified: 43 vitest tests; real browser run: account host + 2 guests via invite link, full setup via UI clicks, roll 7/robber/steal, propose→accept/decline→confirm trade, chat, page-reload reconnect.
- Choices: scrypt (node crypto) instead of argon2/bcrypt to avoid another native module. Bots/Seafarers/C&K are disabled placeholders in lobby.

## Node note
better-sqlite3 is compiled for /usr/local/bin/node (v21). Run with that node first on PATH (`export PATH=/usr/local/bin:$PATH`). If you switch node, `npm rebuild better-sqlite3`.

## M3 — colonist-style UI + mobile (DONE for base game, local only)
- Board: saturated terrain hexes, glowing sand rim, cream number tokens with pips (6/8 red), harbor badges w/ ratios, robber pawn, ghost pieces + pulsing legal spots, big invisible hit targets for touch.
- Game screen: top prompt ("Your turn — roll the dice"), player panels (VP, cards, dev cards, knights, longest road/largest army, online dot, turn ring), merged log+chat with colored names/icons, hand as stacked cards with +/- gain chips, dev cards, single primary Roll/End-turn button, build bar with costs in tooltips, dice animation, trade modal (players + bank/ports tabs, counter flow), incoming-offer banner, discard modal, victim picker, Year of Plenty/Monopoly picker, winner overlay, turn timer chip.
- Mobile/responsive: board pan (drag) + pinch/wheel zoom + fit button; top player strip; bottom card tray + thumb-reach action bar (>=44px); chat as bottom sheet with unread badge; modals are bottom sheets; safe-area insets; landscape-phone layout; PWA manifest + icon; no horizontal scroll at 390/768/844/1440 widths.
- Verified in real browsers (CDP emulation): phone portrait 390x844 with real touch taps (synthesizeTapGesture) for setup placements, roll, robber move, trade modal, chat drawer; pinch + drag pan; tablet 768x1024; landscape 844x390; desktop 1440x900. Screenshots in docs/screenshots/.
- Full game played to completion through the real websocket (3 clients, account + guests), winner overlay shown, account stats recorded (games +1), fresh browser reconnect via session cookie showed the finished game.
- colonist.io comparison: only the public landing page was reachable (in-game requires a live game; browser sessions kept resetting). Matched its palette/token/pip/hex style from that. In-game layout follows my knowledge of colonist (log bottom-left, players right, hand bottom-center, actions bottom-right) — not verified against a live game.

## Known gaps / next
- Dev-card play UI exists but wasn't exercised in browser (engine tests cover rules). Road Building/Year of Plenty/Monopoly need a manual click-through.
- Guest identity is a cookie; losing it loses the seat. No rematch / spectate yet.
- No rate limiting, no origin check on ws; fine for LAN/Tailscale, harden before public deploy.
- QA tooling: scripts/autopilot.js (in-page bot), scripts/wsbot.ts (headless ws bot, builds + bank trades).

## Rules job + dev-card QA + M6 bots (base game, local only, 2026-12-15)
- Rules: official CN3081 (2025) text extracted (`docs/rules/src/*.txt`, PDFs gitignored) -> `docs/rules/base.md` (cited), `docs/rules/CHECKLIST.md` (159 base rows, 154 ticked with named passing tests via `docs/rules/gen-checklist.mjs`; 5 unticked: first-player roll, variable setup, trade-only-with-current-player (structural), hidden-hand view, dice distribution). Seafarers + C&K skeleton sections present, all unticked.
- Engine fixes: dev cards (all kinds) playable before the roll (CN3081 p.9); Road Building returns to roll/main; win checked at turn start (Longest Route stolen on opp's turn); discard/playerTrade reject unknown keys; log uses card names.
- Dev-card UI clicked through in real browser: Knight (robber + auto-victim + victim picker), Road Building (2 free roads), Year of Plenty, Monopoly (incl. pre-roll), VP card (not clickable; wins on reveal at target) on desktop and 390x844 touch emulation. Screenshots: `docs/screenshots/m6-*.png`. QA backdoor `/api/debug/patch` exists ONLY when server runs with `PIONEERS_DEBUG=1`.
- Bots (`src/bots/`): `legalActions()` generator (exact; tested against engine), `decide()`/`nextBotStep()` with levels random / greedy / smart. Smart = pip+diversity+port spot scoring, road-toward-spot, goal-directed bank trades, city/settlement/dev tempo, knight timing (army / robbed hex), YoP to finish a build, monopoly from opp production, robber targeting (leader + production), discard keeping build costs, trade-offer eval. Every bot action is validated by `apply()`; failure -> random legal -> autoMove; Hub counts stalls and force-plays after 3. Lobby: Bots 0-3 + level (Home and Lobby), bot seats in game, bots answer human trade offers (never propose).
- Benchmark (`npm run bench`, 500 seeded games/matchup, seats rotated, results in `docs/bench-results.txt`): smart vs 3 random 99.6% (fair 25%); greedy vs 3 random 93.6%; 2 smart vs 2 greedy 77.4% team share (target >60%); 1 smart vs 3 greedy 53.2% (fair 25%). 2000 games: 0 illegal moves, 0 stalls, 0 fallbacks, 4 hit the 300-turn cap.
- Browser: human + 3 smart bots on 390x844 touch played to completion (110 turns, bot won), winner overlay screenshot.
- Tests: 188 passing (engine 26, rules 129, bots 15, bot-stall 1, multiplayer 9, server 8).

## Remaining gaps
- Bots never propose player trades; no MCTS/tuning beyond heuristics; smart is ~even-ish vs 3 greedy at 53% (fair 25%) so there is headroom.
- Hand tray overflows/wraps with many dev cards on desktop; chat unread badge counts log lines (badge fixed: now counts chat only).
- Still no 5-6p, spectators, rematch; first-player roll-off is modelled (`rollForFirst` option, default in rooms) but not the "first player rolls first" variant.

## M4 — Seafarers (DONE, local only, 2026-12-15)

**Status: all 9 Seafarers scenarios implemented, rules-checklist rows 58/58 ticked with named passing tests. `npm test` = 364 tests in 14 files, all passing; `tsc --noEmit` clean.**

- Engine (`src/engine/`): ships (place/move/limit), pirate + Knight (robber-or-pirate), gold fields with bank shortage, setup ships on the coast,
  Longest Route over roads+ships, island regions + per-player island bonus. Scenarios: Heading for New Shores, The Four Islands, The Fog Islands,
  Through the Desert, The Forgotten Tribe, Cloth for Catan, The Pirate Islands, The Wonders of Catan, **New World** (SF-057/058).
  - `src/engine/sf/cloth.ts`, `sf/pirates.ts`, `sf/wonders.ts`; `scenarios.ts` holds the original map layouts + `newWorldMap` (random 3-5 islands).
  - Rules + decisions: `docs/rules/seafarers.md`, `sf-tribe-cloth.md`, `sf-pirates.md`, `sf-wonders.md`, **`sf-newworld.md`**; checklist in `docs/rules/CHECKLIST.md`
    (base 159/159, Seafarers 58/58 including SF-057/SF-058 New World; Cities & Knights skeleton unticked).
- New World (SF-057, SF-058): random 7×6 frame, 23 land + 19 sea hexes from the Seafarers component set, 23 discs (no adjacent 6/8, no red on gold),
  **`phase: 'ports'`**: 10 face-down ports placed one per turn in turn order from the first player (`placePort`, `legalPortEdges`, ⚓ ghosts on the board),
  home islands = setup settlement regions, first later settlement on each unexplored island = +1 VP per player, win at 12 VP. Bots + fuzzer + autoMove handle the phase.
  Assumptions (component table not in the extracted text; "one edge away"; no hand-shuffling of hexes; robber starts on the 12) are listed in `sf-newworld.md`.
- Bots (`src/bots/`): `legal.ts` is the exact legal-move generator for every scenario phase (incl. gold picks, ships, ship moves, wonders, ports);
  `sf.ts` = scenario planner; `common.ts` shared helpers; `index.ts` `decide()` routes phases. `playGame` covers any scenario (`sim.ts` `{scenario}`),
  newWorld smart/greedy games finish at 12 VP with 0 illegal/fallbacks/stalls. Perf work recovered in this pass: `cloneState` (~30× cheaper than structuredClone),
  faster `longestRoadLength` (component bound + pruning) and cached BFS in `sf/pirates.ts`; `scripts/perf.ts` (golden-hash + micro-timings), `scripts/qasf.ts`/`qapatch.sh` QA helpers.
- UI: scenario picker lists all 9 scenarios + rules; game screen has scenario banner + rules sheet, HUD chips (fog stack, villages empty, fleet, tokens, wonder claims,
  ports to place), road/ship toggle, move-ship mode, wonders panel, pirates panel, chooser for ambiguous edge taps, rotate hint for wide maps on phones,
  fit-to-height on portrait phones (`fitTransform`), prompt + next-hint line.
- Verified in a real browser (390×844 touch emulation, `PIONEERS_DEBUG=1 … npm run dev:all`): created a **New World** room from the Home picker (3 players, 2 smart bots),
  placed ports by tapping ⚓ ghosts (turn order Wrap → Ada → Bram …), played setup + 12+ turns with rolls/robber/steals to VP 2–4–6, opened the rules sheet.
  Screenshots: `docs/screenshots/seafarers-wrap-newWorld-ports.png`, `seafarers-wrap-newWorld-ingame.png`; earlier scenario screenshots `sf-*.png`.
  No horizontal scroll at 390 (scrollWidth 390 / clientWidth 390).
- Tests: 364 total = engine 26, base rules 147, Seafarers core 36, maps 63 (9 scenarios × 7), tribe+cloth 20, pirates 14, wonders 12, **newworld 7**,
  bots 15, bot-stall 1, multiplayer 9, server 8, server-seafarers 4, ui-logic 2.
- Not done: bots never propose player trades (still base-star); no 5-6 player Seafarers maps; official printed maps are artwork so maps remain original layouts;
  New World hand-arranged hexes / free "further setup options" not exposed; the 500-game benchmark was not re-run for Seafarers.

## Remaining gaps / next
- UI polish toward colonist.io (Ethan's feedback in ORCHESTRATOR.md: saturated terrain, cream chrome, real card faces, tighter board fit).
- Bots: propose trades, strength tuning; hand-tray overflow with many dev cards.
- Next milestone: M5 Cities & Knights (goes after Seafarers; not started). Still no 5-6p, spectators, rematch.

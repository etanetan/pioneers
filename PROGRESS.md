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

## Fix: number-token spiral placement (CN3081 p.11, 2026-12-15)
- `generateBoard()` now always uses the official Variable Setup spiral: hexes are seeded-shuffled, then `SPIRAL_NUMBERS` (A..R) are laid along `spiralOrder(hexes, rot, false)` with a random starting corner (`rot` 0..5), counterclockwise, outer ring -> inner ring -> centre, desert skipped. `board.spiral` is always populated; `{spiral:true}` remains accepted as a no-op for compatibility. Removed the random-number default shuffle/rejection path (`NUMBERS`).
- Verified no adjacent 6/8 for all 6 rotations (test enumerates every rotation + 300 seeded boards); token multiset stays the standard 18.
- Seafarers scenario maps were left unchanged: their official Variable Setup (CN3083 p.5-11, p.20 New World) is random discs with red-number restrictions, not the base game's A-R spiral; `SPIRAL_NUMBERS`/base spiral geometry does not apply to the 23-disc random New World map. All SF map tests remain green.
- Tests: rewrote the three B-SETUP-12 tests for default spiral/direction/rotations and fixed `botstall.test.ts` to read the actual setup actor instead of assuming seat 0 is first (seed RNG order changed with the spiral draw). `npm test` = 369 passed in 15 files; `npm run typecheck` clean. Checklist regenerated (base 159 rows, all ticked).

## M8 — Vercel deployment (DONE, LIVE at https://pioneers-deploy.vercel.app, 2026-12-15)
**Live URL: https://pioneers-deploy.vercel.app** (Vercel project `pioneers-deploy`, prod alias). Base game + all 9 Seafarers scenarios, guests/accounts, bots, invite links, chat, reconnect — all playable on the live site.

### Architecture (Vercel-native: HTTP polling + Upstash Redis, no extra services)
- **Transport**: WebSocket + Node server replaced by Next App Router route handlers. Client polls `GET /api/room/[code]?v=&p=` every 700 ms (paused while the tab is hidden, resumes on `visibilitychange`); messages go through `POST /api/room/[code]` (`{t:'action'|'chat'|'start'|'settings'|'join'|'leave'}`). Same `RoomView` per player via `hub.view`/`viewFor` (hands/decks never leave the server).
- **Routes** (`src/app/api/`): `GET /api/me`; `POST /api/guest|register|login|logout`; `GET /api/rooms/public`, `GET /api/rooms/mine`, `POST /api/rooms`; `GET|POST /api/room/[code]`. Session cookie `pid` (httpOnly, SameSite=Lax, Secure in prod, 90d) set/read with `NextResponse`/`NextRequest`.
- **Store**: `server/backend.ts` = async `Backend` interface; `server/redis-backend.ts` = Upstash REST (`/pipeline`, plain `fetch`, no SDK) using `KV_REST_API_URL`/`KV_REST_API_TOKEN`; `server/memory-backend.ts` = in-process fallback (local dev without env, unit tests). Keys: `p:room:<CODE>` (room JSON incl. full game state), `p:pub` set (public lobby index), `p:mine:<uid>` sets, `p:user:<id>`, `p:uname:<lower>`→id, `p:pass:<id>`, `p:sess:<token>` (TTL 90d), `p:seen:<CODE>` hash (presence, TTL 5 min), `p:lock:<CODE>`.
- **Hub refactor**: `server/hub.ts` still sync & pure-ish over `AuthStore`/`RoomStore` (`server/store.ts`; SQLite `server/db.ts` implements it; better-sqlite3 is never imported by route handlers). `Room.v` bumps on every save; `Room.stalls` persists the bot-stall counter across requests; `hub.advance({budgetMs, maxSteps})` is the serverless auto-advance (expire turn timer via `autoMove`, then bot moves until the next human decision, ≤1.5 s / ≤80 steps per request).
- **Request transaction** (`server/room-service.ts` `roomOp`): acquire per-room lock (`SET NX PX 5000`, 40 × 40 ms retries → 503 if still busy) → load room + seen → apply the message → `hub.advance` → save only if dirty → release lock. GET returns `{v,p,room}` or `{unchanged:true}` when version + presence signature match (cheap polls). Presence = polled within 15 s.
- **Client**: `src/lib/api.ts` `useRoom` is polling-only (no `NEXT_PUBLIC_WS_URL`); responses older than the rendered `v` are dropped so an in-flight poll can't roll back a just-applied action; error banner + "Reconnecting…" chip kept. `/join/[code]` now reads `GET /api/room/[code]` and joins with `POST {t:'join'}`. `/api` rewrite removed from `next.config.mjs`.
- **Local dev**: `npm run dev` (`.env.local` → Redis, same code path as prod) serves the whole game on http://localhost:3000; `npm run dev:all` is an alias. The old Node ws server (`server/index.ts`, `npm run server`, SQLite `data/pioneers.db`) is kept only as an optional legacy path and is unused by the UI. Without `KV_REST_API_*` env the API silently falls back to an in-process memory backend (fine for poking around, not multiplayer).
- **Deploy config**: `package.json` `engines.node: 26.x`; `vercel.json` `{"installCommand":"npm install --ignore-scripts --no-audit --no-fund"}` (skips better-sqlite3 native build).

### Verified
- `npm test` = **369 passed** in 15 files (364 before + 5 new in `tests/api.test.ts`: auth, create/join/start/action/hidden hands, unchanged polling + presence + chat version bump, bots/timer auto-advance on polls, leave/404/400). `npm run typecheck` clean. `npm run build` succeeds (Next 16.5.2 / Turbopack, 11 dynamic API routes).
- Local browser (390×844 touch): host guest-name → create room (3p + 1 bot) → guest joins via invite link → setup placements on both, roll/end-turn, bot auto-played, chat, reload reconnect. No console errors.
- Live (https://pioneers-deploy.vercel.app, 390×844, two browser sessions): LiveHost created room B4JKTC (3p + 1 smart bot), LiveGuest joined via invite link, both placed 2 settlements + roads, rolled (incl. a 7 + robber move), ended turns, bot auto-played turns and bought a dev card via polling only, chat message persisted, both reloaded mid-game and reconnected to the same seat. No console errors. Screenshots: `docs/screenshots/vercel-live-host-phone.png`, `vercel-live-host-chat.png`, `vercel-live-guest-phone.png`.
- Live API smoke (curl): register/login/me/logout (scrypt + HttpOnly Secure cookie), create Seafarers room, public list and "your games" read across lambda invocations (proves Redis is shared), start with 2 bots → bots place settlements during the start request.

### Known limits / leftovers
- **Upstash free tier**: every room request costs ~4–8 Redis commands (lock SET/DEL, GET room + HGETALL seen, seen touch, pipeline save ≈ 3–6 commands) and each poll is 3 HTTP round-trips (lock, load, unlock) ≈ 80–180 ms from Rochester. 4 players polling at 700 ms ≈ 6 req/s ≈ ~1.2–1.5k commands/min → a few hours of play per day fits a 500k/month free tier; a long play-test day could hit the cap. If it becomes a problem: drop the lock on read-only polls (check version first), single-command GET, or raise poll to 1 s.
- **Race safety**: per-room lock gives mutual exclusion for 3–4 friends; lock TTL is 5 s (a request slower than that could overlap). No idempotency keys for retried POSTs (a double-tapped action is validated by the engine, so it errors instead of double-applying in nearly all cases). No rate limiting; a public URL is exposed (rooms are unguessable 6-char codes, but there's no abuse protection).
- Old WS-only features not ported to Vercel: `PIONEERS_DEBUG=1 /api/debug/patch` QA backdoor, server-side `online` map (replaced by 15 s poll presence). `server/index.ts` remains for local SQLite play only.
- Guest identity is still just the cookie (clearing it loses the seat); accounts live in Redis (`p:user:*`). No room TTL/cleanup on Redis — abandoned rooms stay until deleted (a lobby emptied via Leave is deleted). Game logs/history not persisted beyond the room.
- Vercel Hobby function limits: `advance` budgets 1.5 s / 80 steps per request so requests stay well under the default function timeout; a bot-heavy turn that needs more steps continues on the next poll (visible as bots taking a few 700 ms steps to finish a long turn).

## 2-player variant (DONE, 2026-12-15)

**Status: 2-player rooms work end to end (lobby → game → win) with 2 humans or 1 human + 1 bot. `npm test` = 394 tests in 16 files (all passing); `tsc --noEmit` clean.**

- Variant rules (`docs/rules/2p.md`, sources: colonist.io ranked 1v1 settings — help docs "How does the Ranked system work?" + blog "Ranked 1v1 – A Comprehensive Strategy Guide"): base game only, 2 seats, snake setup A,B,B,A, **15 VP** default win target, **9-card** 7-discard limit, **Friendly Robber** (player openly showing ≤2 VP — settlement/city/Longest Road/Largest Army, not VP dev cards — can't be blocked or robbed; their buildings still produce if on the robber hex). Trading (bank/ports + player trades between the two), robber, dev cards, Longest Road, Largest Army unchanged. Colonist's Balanced Dice / 30s timer / fast speed are not implemented (seeded RNG, existing timer options) — noted in the doc. 3-4p untouched; CN3081's 3-4p clause is a documented variant deviation (B-SETUP-08 updated).
- Engine (`src/engine/game.ts`): `newGame` accepts 2-4 names, rejects 2p + non-base scenario, defaults 2p VP target to 15; `isTwoPlayer`, `robberProtected`, `discardLimit`; `robberHexes` skips hexes with protected opponents' buildings; `robberVictimsAt` skips protected opponents; `produce` doesn't block protected owners; roll-7 discards use the 9/7 limit.
- Bots (`src/bots/legal.ts`, `src/bots/index.ts`): legal generator + smart robber picker skip Friendly-Robber-protected targets; trade answers work with one opponent. Seeded sims (60 games per lineup): smart-smart, greedy-greedy, smart-greedy, smart-random, greedy-random all finish at 15 VP with 0 illegal moves, 0 fallbacks; smart-smart ~91 turns, smart beats greedy 53/60.
- Server (`server/hub.ts`): `Settings.maxPlayers` 2|3|4; `cleanSettings` accepts 2, clamps bots to 1, forces base scenario, defaults/switches VP (2p 15, back to 3/4 → 10); `minPlayers(2)=2`; start requires 2 seats+bots for a 2-seat room; a third human is rejected ("Game is full").
- UI (`src/components/Home.tsx`, `Lobby.tsx`): Players 2/3/4 segmented control (data-testids `players-2`, `lobby-players-2`), 2-player note, base scenario picker disabled for 2p, VP choices 10/12/15 for 2p, bot count clamped. Clean at 390×844 with no horizontal scroll; 3-4p controls unchanged.
- Tests (`tests/two-player.test.ts`, 25 new, IDs 2P-*): setup/VP default, 2p rejection of Seafarers, bank/port trades 4:1 & 3:1 & 2:1, player trade propose→accept→confirm and counter, Friendly Robber protection/unlock/production/self-block, 9-card limit, longest road & Largest Army, dev-card timing, 15 VP win + 14 VP no-win + custom target, bot legal generator, 20-game sims per level, smart-vs-smart seed sweep, bot robber/trade decisions, hub settings/start/full game vs bot, room-service API create/start/hidden hands/bot advance. Updated `tests/rules.test.ts` B-SETUP-08 and `tests/engine.test.ts` player-count test. `docs/rules/CHECKLIST.md` regenerated (base 147 rows + new 2-player section; generator extended).
- Browser QA (real headless Chromium, 390×844 touch emulation, `PIONEERS_DEBUG=1 npx next dev -p 3102` because another worktree held :3000): guest "Phone2P" → Home → tapped Players **2** (VP switched to 15, base picker disabled, note shown) → Bots 1 → Create → lobby (2/2, Ada bot, Start enabled) → full game vs smart bot driven by `scripts/autopilot.js` clicks through the real UI: setup snake, rolls, 7/robber/steals, discards (9-card rule active), builds, game over at turn 82, Ada won 15–2, winner overlay shown, no console errors, scrollWidth 390. Screenshots: `docs/screenshots/2p-phone-home.png`, `2p-phone-lobby.png`, `2p-phone-ingame.png`, `2p-phone-winner.png`.
- Not done: player-trade modal and bank-trade modal were not clicked through in the browser for 2p (engine/bot/API tests cover both paths); 2-player Seafarers/C&K not supported; no 2p benchmark beyond the 60-game lineups above.
## M5 — Cities & Knights slice 1 (setup, turn phases, commodities, event die, barbarians) — 2026-12-15
- Rules: `docs/rules/ck.md` (CN3087 p.2-11 citations, decisions/flags); official text already in `docs/rules/src/ck.txt`. Checklist now generated from `tests/ck*.test.ts`: C&K rows 18/52 ticked (CK-001..010, 012..016, 018, 019, 049); base still 159/159.
- Engine: `newGame(seed, names, { ck: true })` (engine option only; **C&K stays disabled in the lobby**), `GameState.ck` (`CkState`), `Player.comm` (paper/cloth/coin). Setup round 1 settlement+road, round 2 city+road in reverse with 1 resource per adjacent hex (no commodities — rulebook says "resource card"; flagged in ck.md). 13 VP target, no dev deck/Largest Army/pirate. Roll = Roll Dice + Production phase (2 production dice `[red, yellow]` + event die resolved first; `main` = Action phase). City production: forest 1 lumber+1 paper, pasture 1 wool+1 cloth, mountain 1 ore+1 coin, field 2 grain, hill 2 brick (bank/supply shortage per card type). 7: discard half of resources+commodities over 7 (+2 per city wall), robber inactive until first barbarian attack (7 before then only discards); trades accept mixed resources/commodities, commodities 4:1/3:1 generic harbor (not 2:1 resource harbors). Event die ship face advances `CK_BARBARIAN_TRACK` (7); at the last space the attack resolves: barb strength = cities, defenders = active knight strength, pillage lowest-contributor tier (metropolis immune, wall removed, flipped city when no settlement piece left, next tier if none pillageable), unique top defender gets a 1 VP token, tied top recorded in `pendingDraws` (progress cards later), ship resets and knights go inactive, first attack activates the robber on the desert.
- New: `src/engine/ck.ts`, `tests/ck.test.ts` (19 tests). Modified: `src/engine/game.ts`, `types.ts`, `auto.ts`, `view.ts`, `index.ts`, `src/bots/{index,sf}.ts` (type narrowing for Card trade keys only), `docs/rules/gen-checklist.mjs`, `docs/rules/CHECKLIST.md`.
- Verified: `npm test` = 388 passed in 16 files; `npm run typecheck` clean.
- Not yet (later slices): knights actions, improvements/metropolises, city walls building, merchant, progress cards (decks/draws/19 cards), Longest Route with knights, Seafarers combo, 5-6p, UI/lobby enablement.

## Fixes (2026-12-15, live playtest feedback: missing roads, trade auto-decline, bot fairness)
- **Roads vanished when vertical**: the UI-restyle owned-road `<g>` carried `filter="url(#drop)"`; an SVG filter on a group whose bbox is a straight vertical line has a zero-width filter region, so the road paints nothing (verified in-browser: filtered vertical line = transparent pixel, unfiltered = opaque). 24 of the 72 base edges are vertical. `Board.tsx` now draws the drop shadow as an offset line instead of a filter; vertical + diagonal roads for all three colours verified painted in a real browser (desktop 1200x800, Redis fixture room).
- **Trade auto-decline when the target lacks the cards requested**: `proposeTrade` records `{ kind: 'reject', auto: true }` (log: "X can't afford it and declines.") for every target that cannot pay, so an offer never waits on someone who could never accept; `respondTrade accept` from a player who can't pay also becomes an auto-decline (no error toast); re-rejecting an auto-declined target is a no-op; an auto-declined player may still COUNTER. Tests AUTO-DECLINE-01..04 (`tests/trading.test.ts`), multiplayer test updated. UI (`TradeBanner`): incoming banner shows "You don't have the cards X asked for — auto-declined." with the Counter button; the proposer's list shows "declined — can't afford".
- **Bot acceptance fairness**: smart bots now accept offers worth ≥ 0 against their next build (previously ≥ 0.25, so they declined every neutral 1:1 swap); they still decline value-losing deals and never feed a player within 2 VP of winning (BOT-TRADE-EVAL-05). A bot proposer whose targets all auto-declined resolves immediately instead of waiting (BOT-TRADE-AUTO-01).
- Verified: `npm test` = 453 passed (20 files), `npm run typecheck` clean; browser QA screenshots reviewed (auto-decline banner readable, vertical roads visible). Live prod deployed after commit.

# Pioneers roadmap (owner: Ethan; orchestrated by default agent, built by pioneers agent)

Goal: self-hosted multiplayer Catan-style game, UI very close to colonist.io (original art/branding), playing vs friends (invite link, guest name or account) and vs smart bots. Run locally for now; Vercel/GitHub later (do NOT push/deploy without Ethan's approval).

## Milestones (do in order; each ends with tests passing + a short report + screenshots)
- M1 DONE: base engine + hot-seat board (26 tests).
- M2 Multiplayer + lobby + auth:
  - Node server (ws) hosting engine rooms; Next.js frontend; one command `npm run dev:all` starts everything. Document LAN/Tailscale access.
  - Lobby: create game (choose ruleset: base / seafarers / cities-knights, players 3-4 (5-6 later), VP target, bots count, private/public), shareable invite link `/join/<code>`.
  - Joining: guest (type a name, no signup) or account (username+password, SQLite, hashed with argon2/bcrypt; persistent stats). Session cookie. Reconnect to a game in progress.
  - Hidden information per client (server sends each client only its own hand/dev cards; others see counts).
  - Real propose / counter / accept / reject player-trade flow with other players, plus bank trade; game log; chat; turn timer option.
  - Server-authoritative; clients send intents only.
- M3 UI to colonist.io feel (see UI SPEC below). Compare against live colonist.io in a browser tool and iterate with screenshots until close.
- M4 Seafarers (all official scenarios incl. the standard ones: Heading for New Shores, Four Islands, Fog Islands, Through the Desert, Forgotten Tribe, Cloth for Catan, Pirate Islands, Wonders). Fetch official rule PDFs, cite sections in tests.
- M5 Cities & Knights (full: commodities, event die, barbarians, knights, city improvements, metropolises, progress cards (all), walls, merchant, defender of Catan VP, 13 VP).
- M6 Bots (base game DONE 2026-12-15, see PROGRESS.md; Seafarers/C&K bots later): strong, rules-aware, uses the same engine action API (legal-move generator). Start with heuristic/expectimax (production value of intersections/pips, port/resource diversity, robber targeting, dev card timing, trade evaluation, longest road blocking, city/dev-card tempo, discard choice), then MCTS / rollouts for tuning. Difficulty levels. Benchmark: bots must beat a random bot ~100% and a naive greedy bot >60% in self-play over 500 seeded games; report results. Bots must never make illegal moves or stall.
- M7 Polish: animations, sounds (original), mobile layout, 5-6 players, spectators, replays, rematch.

## Rules correctness (non-negotiable)
Every rule in base, 5-6 extension, Seafarers, and Cities & Knights must be implemented per the OFFICIAL rulebooks (catan.com/game-rules PDFs). Fetch the PDFs, extract rules into docs/rules/*.md with section citations, and write tests per rule (incl. edge cases: bank shortage, longest road splits/ties, robber/pirate, discard half, knights activation, barbarian attack ties, metropolis stealing, etc). Where the rulebook is ambiguous, pick the official/FAQ answer and note it. Make known house-rule variants lobby options. Never claim rules complete without a rule-by-rule checklist (docs/rules/CHECKLIST.md) all ticked with test names.

## UI SPEC (colonist.io-like; original art)
- Full-screen ocean-blue board centered, hexes with rounded pastel terrain colors, number tokens w/ pip dots (6/8 red), harbors with ratio badges, robber as dark pawn, hover highlights on legal vertices/edges (ghost pieces), click to build.
- Top-left: game log / chat panel (collapsible) with colored player names and icons for events (dice, builds, trades, steals).
- Right (or left) side: player panels list: avatar, name, VP, resource card count, dev card count, longest road/largest army badges, turn indicator ring.
- Bottom center: your hand as real card faces (resource cards fanned/stacked with counts), dev cards beside it; bottom action bar: dice (roll button), build buttons (road/settlement/city/dev card) with costs & disabled states, trade button, end turn.
- Trade UI: modal with offer/request card pickers, bank/port rates legend, propose to all or specific; incoming offers as banners with accept/decline/counter.
- Dice with animation, robber steal/discard modals, resource-gain floating cards, sounds off by default.
- Winning screen with stats. Dark/light. Responsive.
- Research colonist.io in a browser (landing page, help pages, YouTube gameplay stills if reachable); grab screenshots to a docs/ui-reference folder (for internal reference only; don't ship their assets).

## RESPONSIVE / MOBILE REQUIREMENT (added by Ethan; applies to every milestone)
- The whole app (landing, lobby, join page, game, trade, modals, game-over) must be fully usable on a phone (iPhone Safari, ~390x844, portrait AND landscape), tablet and desktop. Test each at 390x844, 768x1024, 1440x900 with screenshots.
- Mobile game UI: board fills the screen with pinch-zoom + drag-pan and tap targets >=44px; hand as a compact bottom card tray; collapsible log/chat and player panels (drawers/sheets); big, thumb-reachable action bar (roll, build, trade, end turn); legal build spots easy to tap; no hover-only interactions; no horizontal page scroll; safe-area insets; works as a Home Screen web app (PWA manifest).
- Easy to use: first-time player can create a game and start playing in <30s; tooltips/legend for costs and trade rates; clear "your turn" indicator and prompts of what to do next; undo-free but confirm-on-risky actions; readable at a glance.
- Orchestrator rejects "done" unless mobile screenshots (portrait phone) of lobby + in-game + trade modal look good and a full turn can be played with touch emulation.

## M8 Vercel deployment (Hobby/free tier) -- AFTER M4/M5/M6/M7 are complete locally
Ethan approved deploying to Vercel free (CLI is logged in as etanetan; `vercel` CLI available). Still NO GitHub push/repo creation without separate approval.
- Vercel serverless cannot hold WebSockets or in-memory rooms, and SQLite files don't persist. Redesign for Vercel free: Next.js on Vercel; room/game state in a free hosted store (Upstash Redis via Vercel Marketplace, or Vercel KV equivalent); accounts in a free hosted DB (Neon/Turso/Supabase free) or Redis; realtime via SSE/short polling through route handlers, or a free realtime service (Ably/Pusher/Supabase Realtime free tier). Pick the simplest that keeps latency < ~1s and stays within free limits; document the choice. Keep the local `npm run dev:all` path working.
- Keep the engine pure and shared; server actions still authoritative; bots run server-side per action (watch function time limits: keep bot moves inside single request budgets or chain them).
- If a third-party signup/API key is needed, STOP and report exactly what Ethan must do (he adds secrets via the app's key field; never ask him to paste secrets in chat).
- Deploy with `vercel` (preview first, then `--prod`), set env vars via `vercel env add`. Give the live URL.
- Validate on the live URL: create game, join as guest via invite link from a second browser session, play full games (humans + bots) for base, Seafarers, C&K on phone-size emulation; reconnect; account signup/login; no cold-start breakage; within free-tier limits.

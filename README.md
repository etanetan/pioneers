# Pioneers

Original multiplayer island-settling game (working name). Base-game rules + all Seafarers scenarios, 2-4 players (the 2-player option is a documented variant, `docs/rules/2p.md`), real-time via short polling, invite links, guest or account play, bots. No third-party game assets.

**Play now: https://pioneers-deploy.vercel.app**

## Run (local)
    export PATH=/usr/local/bin:$PATH   # node for vitest/better-sqlite3 tests (v21 locally; Vercel uses node 26.x)
    npm install
    npm run dev        # everything on http://localhost:3000 (Next route handlers + in-process memory store; .env.local is intentionally not used)
    npm test           # engine + hub + API tests (vitest, 394 tests)
    npm run typecheck
    npm run build

Local dev and tests use the in-process memory backend; prod Redis creds live in `.env.prod` (not auto-loaded by Next, gitignored) and are only read by prod scripts (`daily-reset`, `qareplay`, `prod-cleanup`). Rooms/auth persist in Upstash Redis when `KV_REST_API_URL` + `KV_REST_API_TOKEN` are set (Vercel production env has them from the `pioneers-kv` integration). Without them the API falls back to the in-process memory store (single process only — not multiplayer). `npm run dev:all` is an alias of `npm run dev`. The legacy Node ws + SQLite server (`npm run server`, port 4000, `data/pioneers.db`, `DB_PATH`) is still in `server/index.ts` but the Next UI no longer proxies to it.

## Deploy (Vercel)
    vercel deploy --yes --prod
`vercel.json` skips native install scripts (`better-sqlite3` isn't needed on Vercel — route handlers never import it). `package.json` pins `engines.node` to 26.x. Do NOT push to GitHub without Ethan's approval.

Phone: open the site, Share, Add to Home Screen (PWA manifest included).

## Layout
- `src/engine/` pure, seeded, deterministic engine. `apply(state, action) -> {ok,state} | {ok:false,error}`. `actorFor` (who may send an action), `viewFor` (per-player redaction), `autoMove` (timer/fuzz/bots).
- `src/app/api/` Next route handlers (HTTP polling transport): `/api/me`, `/api/guest|register|login|logout`, `/api/rooms` (POST create), `/api/rooms/public`, `/api/rooms/mine`, `/api/room/[code]` (GET latest view `?v=&p=`, POST `{t:'action'|'chat'|'start'|'settings'|'join'|'leave'}`).
- `server/`: `hub.ts` (rooms/authorization/timer/chat/bots, sync, unit-tested), `store.ts` (shared sync store interfaces), `room-service.ts` (serverless transaction: lock → apply → auto-advance → save → view), `backend.ts` + `redis-backend.ts` + `memory-backend.ts` (async auth/room store), `http.ts` (cookie/json helpers), `db.ts` + `index.ts` (legacy SQLite + ws server, local only).
- `src/lib/api.ts` `useRoom` polls `GET /api/room/[code]` every 700 ms (paused when the tab is hidden) and POSTs messages.
- `src/components/` Home, Lobby, GameView, Board (SVG), PanZoom (touch pan/pinch).
- `scripts/autopilot.js` browser-console bot for manual QA; `scripts/wsbot.ts` is legacy (ws server).
- `tests/` vitest. `docs/screenshots/` QA screenshots. `tests/api.test.ts` covers the serverless room-service layer against the in-memory backend.

## Rules notes
- Player trades: propose, then each target accepts / declines / counters, then proposer confirms (`proposeTrade`, `respondTrade`, `confirmTrade`, `cancelTrade`). The atomic `playerTrade` is hot-seat only and blocked on the server. Smart bots also *initiate* trades: on their own turn they offer a fair 1:1 (or 2:1) swap of a surplus card for the card their next build is missing, to the players who produce it (max one proposal per bot turn, none while an offer is open). A bot's open offer waits for human targets to accept/decline/counter; bot targets answer on their own (accept when the deal is worth it, else decline) and the proposing bot then confirms a good acceptance/counter or cancels. Tests: `tests/bottrades.test.ts`.
- Longest Road tie: holder keeps; if holder is overtaken by a tie of others, it goes unclaimed.
- Guest identity = cookie. Lose the cookie, lose the seat (accounts don't have this problem).

## Bots & benchmark
Lobby/Home: pick 0-3 bots and a level (2-player rooms: 0-1 bot) (random / greedy / smart). Bots live in `src/bots/` and use only the engine's `apply()` via a legal-move generator. On Vercel bots move during API requests (`hub.advance`), so they progress as clients poll. Bot turns are human-paced: room state stores a `botDue` due time + `botKey` decision point (`hub.ts` `BOT_PACE`): think 1.0-1.5s -> roll (dice shown ~700ms before anything else) -> production/robber -> build/dev actions 0.8-1.5s apart -> end turn (~1s). A poll before `botDue` changes nothing (`{unchanged:true}`); a poll at `botDue` applies exactly one bot action (fast mode with all delays 0 loops until a human must decide). `RoomView.botSeat`/`botDue` drive the "⏳ Ada is thinking…" indicator in `GameView`. Tests use `FAST_PACE` / `roomOp(..., { fast: true })`; pacing tests are in `tests/botpacing.test.ts`. Production is logged for everyone ("Production: … gets N …"). Lobby/Home: pick 0-3 bots and a level (2-player rooms: 0-1 bot) (random / greedy / smart); 2-player rooms allow 0-1 bot. Bots live in `src/bots/` and use only the engine's `apply()` via a legal-move generator. On Vercel bots move during API requests (`hub.advance`), so they progress as clients poll.
    npm run bench                  # 4 matchups x 500 seeded games, writes a table (see docs/bench-results.txt)
    npm run bench -- --games 50    # quick
Rules docs: `docs/rules/base.md`, `docs/rules/2p.md`, `docs/rules/CHECKLIST.md` (regenerate ticks with `node docs/rules/gen-checklist.mjs`).

## 2-player variant
Create a room with **Players 2** (2 humans, or 1 human + 1 bot). It is a documented deviation from CN3081's 3-4 player base
game, modelled on colonist.io ranked 1v1: base board only, snake setup (A, B, B, A), **15 VP** to win by default (lobby offers
10/12/15), **9-card hand limit** before discarding on a 7, and **Friendly Robber** (a player openly showing at most 2 VP cannot
be blocked or robbed; VP dev cards don't count). Trading, robber, dev cards, Longest Road and Largest Army work as in the
3-4 player game. Details, citations and decisions: `docs/rules/2p.md`. 3-4 player behaviour is unchanged.

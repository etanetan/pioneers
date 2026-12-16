# Pioneers

Original multiplayer island-settling game (working name). Base-game rules, 3-4 players, real-time, invite links, guest or account play. No third-party game assets.

## Run (local)
    export PATH=/usr/local/bin:$PATH   # node 21: better-sqlite3 is built for it (or: npm rebuild better-sqlite3)
    npm install
    npm run dev:all    # web http://localhost:3000 + game server :4000 (ws + /api, /api proxied by Next)
    npm test           # engine + server tests (vitest)
    npm run typecheck

Data (SQLite) lives in `data/pioneers.db` (gitignored). Override with `DB_PATH`; server port with `PORT_SERVER`.

### Play with friends on LAN / Tailscale
Open `http://<your-LAN-or-tailnet-IP>:3000` on the other devices (Next dev already allows 192.168.*, 10.*, 100.*, *.ts.net origins). The browser opens its websocket to `<same host>:4000`, so both ports must be reachable. Behind HTTPS (e.g. `tailscale serve`) set `NEXT_PUBLIC_WS_URL=wss://host:port` and expose port 4000 too.
Phone: open the site, Share, Add to Home Screen (PWA manifest included).

## Layout
- `src/engine/` pure, seeded, deterministic engine. `apply(state, action) -> {ok,state} | {ok:false,error}`. `actorFor` (who may send an action), `viewFor` (per-player redaction), `autoMove` (timer/fuzz/bots later).
- `server/` Node http + ws + SQLite: `db.ts` (users/sessions/rooms), `hub.ts` (rooms, authorization, timer, chat; unit-tested without sockets), `index.ts` (transport).
- `src/components/` Home, Lobby, GameView, Board (SVG), PanZoom (touch pan/pinch).
- `scripts/autopilot.js` browser-console bot for manual QA.
- `tests/` vitest. `docs/screenshots/` QA screenshots.

## Rules notes
- Player trades: propose, then each target accepts / declines / counters, then proposer confirms (`proposeTrade`, `respondTrade`, `confirmTrade`, `cancelTrade`). The atomic `playerTrade` is hot-seat only and blocked on the server.
- Longest Road tie: holder keeps; if holder is overtaken by a tie of others, it goes unclaimed.
- Guest identity = cookie. Lose the cookie, lose the seat (accounts don't have this problem).

## Bots & benchmark
Lobby/Home: pick 0-3 bots and a level (random / greedy / smart). Bots live in `src/bots/` and use only the engine's `apply()` via a legal-move generator.
    npm run bench                  # 4 matchups x 500 seeded games, writes a table (see docs/bench-results.txt)
    npm run bench -- --games 50    # quick
QA backdoor for browser testing (edits a live game's hands/phase): start the server with `PIONEERS_DEBUG=1`. Never set it in production.
Rules docs: `docs/rules/base.md`, `docs/rules/CHECKLIST.md` (regenerate ticks with `node docs/rules/gen-checklist.mjs`).

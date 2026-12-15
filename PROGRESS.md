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

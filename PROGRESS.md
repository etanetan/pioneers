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

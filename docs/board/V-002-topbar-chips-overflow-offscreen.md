# V-002 Top bar overflows on phones: chat/sound buttons and "Reconnecting…" chip pushed off-screen
- type: bug
- priority: P1
- area: mobile
- status: done (0aab189)
## What's wrong / what to improve
`.topbar` is one non-wrapping flex row of chips: Game code, VP, role (`You: player 1` / `Spectating`), scenario banner (`⛵ Rules ▾`), sound, chat (and the `Reconnecting…` warning chip appended in GameView.tsx:289). In 6p Seafarers and C&K it is wider than the phone: sound x 403-435 and chat x 440-476 on a 390px screen, banner half cut. So on those phones the chat button is unreachable, and when the connection drops the Reconnecting chip is clipped to 'Re' (seen at 360 in C&K). Base 4p fits.
## Steps to reproduce (or where to look)
1. 390x844 (or 360x640), create a 6p Seafarers (`newShores`) room with 5 bots, start, open as the host or spectator -> `[data-testid=feed-toggle]` rect 440-476 > 390.
2. 360x640 C&K room as spectator, go offline (`Network.emulateNetworkConditions offline`): chip reads 'Re' at the right edge.
## Expected
All controls on screen at every width; connection warning always readable.
## Suggested fix (files/functions if you know them; small and specific)
globals.css `.topbar` (line 58, 147): add `flex-wrap: wrap; max-width: calc(100vw - 12px)` or hide the code chip text on <=480px (show only the code), shrink the scenario banner to its icon, and move `Reconnecting…` to the prompt/hint line (fixed, centered) instead of the topbar.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-002-topbar-overflow-6p-seafarers-390.png, V-002-reconnecting-chip-clipped-ck-360.png. Reproduced in 3 states.

## Resolution
Phone (<=480px) top bar: game-code/VP word labels and the scenario 'Rules' label are hidden (icon/number only), chips don't shrink, spectating/role chips ellipsize, topbar gets right:6px and z-index 8. The `Reconnecting…` chip (now `data-testid=reconnecting`) is fixed-positioned, centered just above the hand tray, so it is always fully readable. CSS block at the end of globals.css + small spans in GameView.tsx.
Verified in browser (6p newShores + 5 bots, host): all chips right edge <= 260 at 390/360/320, no horizontal scroll; worst case at 320 with extra Spectating + role chips injected: chat right edge 314; offline emulation shows full 'Reconnecting…' chip on top. Desktop 1280 unchanged. Not verified: C&K room live, no automated test (pure CSS).

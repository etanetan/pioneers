# X-021 Make the in-game layout feel like colonist (board-first, compact HUD, bottom hand, floating action cluster, inline trade) in our own style
- type: ux
- priority: P1
- area: game-ui (mobile + desktop)
- status: todo
## What's wrong / what to improve
Reference: Ethan's colonist mobile recording (docs/board/shots/X-021-*.png). Colonist spends almost all pixels on the board and keeps everything else in thin, always-in-the-same-place strips. Ours spends ~35% of a phone on empty ocean + big prompt pill + a 4-button build bar with a hand tray that says "No resource cards yet". Gaps, biggest first:
1. **Board dominates.** Colonist: board fills width, ports are small pegs with a resource icon + ratio, hex numbers are big white tokens with pips. Ours: board ~60% of width on phone with +/- zoom buttons eating space. Want: board fits width edge to edge, pinch/pan only (drop +/- on touch), ports as small labelled pegs.
2. **Compact top HUD, one row.** Colonist: settings + info icons left, bank strip centre (5 resource stacks with remaining counts + dev deck count), collapsible "build costs" and "dev cards" chevrons right. Ours: game code, VP target, chat chip. Want: gear/info left, bank counts centre (useful and missing), build-cost cheat sheet + dev-card drawer as dropdown chevrons right. Game code moves into the info sheet.
3. **Player panels = 4 equal tiles in a row (phone), column on desktop.** Each tile: coloured name tag with VP badge on the left, then resource-card count, dev-card count, army, longest-road length. Active player's tile gets the turn timer chip underneath ("Your Turn 03:59"). Ours: 2 wide cards with an inline stats line; will not scale to 4-6 players on a phone (see V-007 truncation).
4. **Bottom hand strip always visible and full width.** Cards are stacked by type with a count badge in the corner, dev cards sit at the right end of the same strip. Ours: floating rounded tray with an empty-state sentence. Want: fixed-height strip, grouped stacks + count badges, tap a dev card to play it, no text empty state (just empty strip).
5. **Floating action cluster above the hand, bottom-right.** Colonist: two big dice (with the roll as a tap target before rolling), then 3 square icon buttons: build/trade/end turn as icons only. Ours: one wide "Roll" + 5 labelled build buttons in a bar (V-005 overflow, X-004 hidden costs). Want: dice sit on the board bottom-right; after rolling they show the result; right of them icon buttons [Build] [Trade] [End turn >>]. Build opens a small popover with the 4 items + costs (fixes X-004 for free) instead of 4 permanent buttons. End turn pulses when nothing else is possible.
6. **Turn guidance as one line, not a pill.** Colonist shows "Placing Road 01:30" / "Your Turn 03:59" as a small chip attached to the active player tile. Ours: big brown prompt pill under the top bar that pushes the board down. Want: chip on the player tile + a one-line hint above the hand only when the player must act.
7. **Inline trade panel.** Colonist: a cream card slides down from the top over the board (not a full modal): rows "player -> gets (green arrow) card icons" / "you give (red arrow) card icons", row of per-opponent accept/decline buttons (coloured X per opponent), a collapse chevron. Offer builder at the bottom with the same rows + bank/player toggle buttons on the right. Want the same: trade as a non-modal sheet so you can still see the board, with one coloured accept/decline per opponent.
8. **Chat + log as two left-edge round buttons** (log = stacked-pages icon, chat = bubble) floating on the board's left edge, opening a sheet. Ours: chat chip in the top bar and a log that takes screen space. Want the same two floating buttons, unread dot on chat.
9. **On-board feedback.** Colonist: "+1 trophy" ribbons on a settlement when it scores, glowing dots on legal spots, the die result floats on the hex that produced. We have glow spots; add the "+1 VP" ribbon pop and highlight producing hexes (X-011).
10. **Desktop version of the same ideas.** Board centre-left, player panels stacked in a right sidebar (with the turn timer chip), chat/log docked bottom-right, hand strip across the bottom of the board column, action cluster (dice + buttons) bottom-right of the board, bank strip + info top. No new screens, same components as phone laid out wider, so one layout system with 2 breakpoints.
## Keep our own style (do NOT copy)
- No colonist art: keep our own hex textures, token style, piece shapes, port art, icon set and our blue/wooden-brown palette. Take the layout and information hierarchy only.
- Our own icons for dice/build/trade/end-turn (no copies of their raised-button look; use our rounded wood/navy style).
- Don't copy their sounds, avatar robots, Santa robber skin, wording of tooltips.
## Suggested plan (small slices, each shippable alone; stop after any slice)
1. **Hand strip + bank strip** (items 4 + 2): fixed bottom strip with stacked cards + badges; bank counts in the top bar. Smallest, biggest feel change.
2. **Action cluster** (item 5): dice bottom-right of board, icon buttons, build popover with costs. Removes the build bar (supersedes X-004, V-005, V-012 for that bar).
3. **Player tiles + timer chip** (items 3 + 6): 4-in-a-row tiles on phone; drop prompt pill. Check V-007, V-003 (C&K HUD overlap).
4. **Board fills width** (item 1): remove +/- on touch, shrink ports, tighten ocean padding (V-008, V-014).
5. **Inline trade sheet** (item 7) and **floating chat/log buttons** (item 8).
6. **Desktop layout pass** (item 10) once phone slices are in.
7. VP ribbon + producing-hex highlight (item 9).
## Notes / risks
- C&K and Seafarers add extra HUD rows (commodities, improvements, ships); the hand strip and tile design must handle 8+ card types without overflow (F-004, X-020).
- 5-6 player games need tiles to wrap into 2 rows of 3 on phones.
- Needs Ethan's call on: (a) build popover vs always-visible build buttons, (b) trade as non-modal top sheet.
## Evidence
docs/board/shots/X-021-colonist-mobile-ref-flow.png (frames across the recording), docs/board/shots/X-021-colonist-mobile-ref-action-cluster-trade.png (action cluster, hand strip, trade panel), our current phone: docs/screenshots/2p-phone-ingame.png

## Integration pass (t_840633da) — status
All 10 items are in. Shots: `docs/board/shots/X-021-integ-*.png` (360/390/430 portrait, 640x360 / 844x390 / 932x430 landscape, 1280x800, build popover, trade sheet, game over, C&K and 6p).
Fixed in the pass: in-game disclaimer overlapped the hand strip (strip now reserves 11px); short-landscape layout was broken (board 52px tall at 640x360, players overlapped dice) — now board left, players column top-right, dice/actions bottom-right beside the strip; C&K HUD overlapped board in landscape; trade composer stayed open over the game-over sheet; added tests/css.test.ts (balanced braces guard).
Follow-ups (not done):
- No component/e2e test infra exists; layout is verified by browser only. Consider a Playwright smoke at 360/390/1280.
- Desktop zoom buttons are 28px; touch has none (pinch).
- Landscape: hint line sits over the board's bottom edge; 5-6p column scrolls.
- Knight / Road Building use window.confirm before playing; replace with an inline confirm.
- Not browser-verified: Seafarers tiles, spectator/game-over on desktop, +1 VP ribbon and hex highlight screenshots, accepting a trade end to end.
- Chat/log floating buttons overlap the board's left edge at 360px portrait (board is full width).

## Final pass
Shots: `docs/board/shots/X-021-final-*.png` (side-by-sides vs Ethan's colonist recording: `-compare-main.png`, `-compare-trade.png`).
- **Trade**: no steppers, no scroll. One docked panel above the hand strip (colonist keeps it at the bottom too): Give row + Get row of 5 (8 with C&K) tappable card faces, count badge, tap = +1, long-press / right-click / red − dot / tapping a summary chip = −1; cards you don't hold or already chose on the other side are dimmed. Summary strip `give ⇄ get`, per-opponent coloured dots (all lit = everyone), Cancel + Propose. `⚓ Bank & ports` toggles the same rows with `4:1/3:1/2:1` badges and one tap per side (give selects the ratio qty). 260px tall at 360/390/430/1280, 234px landscape; tapping a hand stack pre-selects it. Banners are one-line. Same actions (`proposeTrade`, `bankTrade`, `respondTrade`).
- **Player tiles**: one ~47px row (VP+name tag, 🃏📜⚔️🛣️ inline); turn state is a thin bar hanging under the active tile; 5-6p = 2 rows of 3. Top chrome above the board on a phone is 110px (was ~185).
- **Board**: phone-portrait boards ≤1.15 aspect are pinned to the top of their box (spare ocean sits at the bottom, where the trade dock/dice overlay it), tighter viewBox padding. Floating chat/log buttons moved to the lane left of the dice (not over hexes). Landscape/desktop board bottoms clear the hint line; zoom buttons 40px; actions 48px.
- Dev-card confirm (Knight / Road Building) is inline, not `window.confirm`. Roll hint mentions Knight/Alchemy only when held.
- **Privacy**: an auto-declined offer is now identical to a manual decline in the client view (`auto` stripped for everyone but the owner) and in the log ("X declines the offer.").
- Not done / residual: the auto-decline still happens instantly at propose time (a timing tell); landscape 5-6p player column still scrolls; Seafarers tiles with the extra `.px` row are ~60px; transient +1 VP ribbon / producing-hex glow were confirmed in the DOM (`.fx-hexhit`) but no still screenshot was caught; discard modal still uses steppers.

## Final2 pass (chat/log lane, landscape sizes, game-over + spectator)
Shots: `docs/board/shots/X-021-final2-*.png` (360/375/390/430 portrait, `land-*` 640x360/844x390/932x430, `over-*` game over, `spectator-mid-*`).
- **Chat/log buttons**: 40px round column (44px tap via `::after`) hugging the left edge, bottom-aligned with the dice/action row; below 400px the action row gives up ~18px (`--bs` 48) so the lane is free. Measured with elementsFromPoint over both buttons at 360x640, 375x667, 390x844, 430x932 (base, C&K, 6p): 0 board hits, >=20px clearance to the action row.
- **Landscape** (844x390, 932x430, 640x360): dice 48px, buttons 48px (was 34/42), hint line moved to the empty bottom-right corner so the board's bottom edge is clear, board gets 20px back, hand strip/players/actions don't overlap (rect checks). 6 players: 2-column tile grid, no scrolling (640x360 included).
- **Game over**: rendered at 390x844 and 1280x800 as player and spectator and at 640x360/844x390; fixed: own-art stat icons (House/City/Road/Army/Dev/Shield/Progress from Icons.tsx) instead of emoji, new "Board" button collapses the sheet to a "Results" pill so the final board can be seen, stable sheet height across tabs on phones. Rematch verified (returns to lobby); spectators get Replay + Back to lobby only.
- **Spectator mid-game**: dice now use the same dark tray as players; no hand strip, so `--strip-h: 0` reclaims its height.
- Not seen/left: Replay link needs a recorded replay (fixture rooms have none); game-over for Seafarers/C&K VP parts only checked via a base 3p finished game (C&K/6p fixtures were generated but only base was opened as game over); desktop 5-6p not re-checked; C&K spectator shows a large dark log box over the board top right after a barbarian attack (looked transient, not investigated).

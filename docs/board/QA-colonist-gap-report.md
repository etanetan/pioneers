# Colonist vs Pioneers gap report (live QA)

Method: live https://pioneers-deploy.vercel.app, 3-player room vs 2 smart bots, setup played via UI, roll, build popover, road ghosts, trade composer, dev-card tap, fixtured discard/robber/steal/incoming offer, log+chat. Viewports 390x844 (primary), 360x640, 430x932, 844x390, 1280x800. Colonist references: Ethan's phone recording (frames at t=7,10,20,31,36,44s), docs/ui-reference/*. Layout/hierarchy only - no colonist art/sounds/wording to be copied. Already queued elsewhere (not filed): unified bank+player trade composer, dev-card modal covered. Accepted by Ethan (not filed): dice look and total pill.

Screenshots: `docs/board/shots/QA-colonist-*.png` (left = colonist where applicable, right = ours).

## Could not compare
- Spectator view and game-over screen (not played to the end / no second guest).
- Colonist discard UI, robber-steal chips and per-opponent trade accept/decline are only partially visible in the recording; discard compared against Ethan's stated preference, not a frame.
- 430x932, 844x390, 1280x800 only captured in the roll phase (other phases at 390/360).
- Our own per-opponent accept/decline in the composer not exercised (composer is being rebuilt).
- Animations not measured (static frames only).

## 1. [P1] Hand tray: all 5 resources + dev cards visible without horizontal scroll, slimmer tray
- **Colonist:** Colonist: one slim (~50px) dark strip at the bottom; resource cards are small, overlapped per type with a corner count badge; the whole hand always fits in one row; the board sits directly above it.
- **Ours:** At 390x844 the tray is 94px tall ivory; `.hand` > `.handscroll` is only 216px wide (cards ~64x80) and the `.devs` stack (154px) sits on top of the right side, so GRAIN and ORE are hidden behind/after it and need horizontal scroll (a 4/4/4/3/3 hand shows 3 types). At 360 only 2 types are visible. Dev-card stack shows overlapping badge circles (2,1,1,1,1) with emoji faces that are hard to tell apart.
- **Fix:** In the `max-width:480px` block at the end of globals.css shrink `.hand .card` to ~44x60, overlap cards of the same type (negative margin, show count badge), cap `.handscroll` so 5 types + dev stack fit 360px (type stacks ~40px each => 200px + devs 120px). Move dev cards into a compact grouped chip (icon + count) at the right of the same row. Tray height <= 70px. Files: src/components/Hand*.tsx (or GameView hand section), src/app/globals.css (`.hand`, `.handscroll`, `.devs`, `.dev`, `.badge-n`).
- **Screenshot:** `docs/board/shots/QA-colonist-hand-devcards.png`

## 2. [P1] Discard picker: tap-to-select rows instead of +/- steppers
- **Colonist:** Colonist: you tap cards in your own hand to mark them for discard (selected cards lift/dim) and confirm with a single check button; no stepper per resource.
- **Ours:** Modal "Rolled a 7 - discard 9 cards (0/9)" shows 5 columns, each with a big + button, counter and - button (3 stacked ~44px controls per resource, ~330px of modal) and a disabled-looking peach Discard button. Violates Ethan's no-stepper preference; at 360 the modal covers 60% of the screen and the hand it refers to is hidden.
- **Fix:** Replace steppers with tappable card tiles (tap = +1 up to owned count, tap again on a selected badge = -1, or long list of single-card tokens that toggle). Keep counter "n/9" in the title, show remaining count on each card, make the Discard button the same height as the card row and enable it only when n==required. Keep modal <= 40% of the viewport height. Files: Discard picker component under src/components (grep "discard 9 cards"/"Rolled a 7"), globals.css `.discard*`. Hidden-information rule: show nothing about other players' hands.
- **Screenshot:** `docs/board/shots/QA-colonist-discard-ours.png`

## 3. [P1] Prompt/hint pill collides with the dice+action cluster; robber shows two prompts
- **Colonist:** Colonist: no floating hint pill over the cluster; contextual prompt lives in a fixed spot and never overlaps controls.
- **Ours:** The hint pill ("Roll the dice", "Build, trade, or end your turn", "Roll the dice (you may also play a Knight first)") is drawn behind/under the top edge of the dice pill: text is clipped at 360/390/430 and at 360 it is sliced in half. During robber phase there are TWO prompts at once: pill "Tap a glowing hex" plus a dark strip "Move the robber - pick a hex" glued to the tray. Build popover also covers the pill.
- **Fix:** Give the hint pill a fixed `bottom: calc(cluster height + 8px)` and higher z-index than the dice pill (or move it to the strip above the tray, 1 line, ellipsis); show only one prompt per phase (drop the dark strip or the pill); shorten the Knight text to "Roll (or play a Knight)". Files: GameView hint markup (`[data-testid=next-hint]` / `.prompt`), globals.css hint/pill and `.actbar` z-index.
- **Screenshot:** `docs/board/shots/QA-colonist-roll-phone.png (+ QA-colonist-robber-steal.png)`

## 4. [P1] Incoming trade offer banner must not cover the player tiles
- **Colonist:** Colonist: opponent tiles stay visible at the top (with the proposer highlighted); the offer panel sits directly under the tiles as a thin row: give/get cards + small square accept/decline buttons (44-52px).
- **Ours:** Our banner is anchored at top:~52px, 8px below the HUD, and fully covers the three player tiles and the "Your Turn" indicator for the whole offer; it is ~120px tall with three wide Accept/Decline/Counter buttons and a collapse chevron. At 360 it also overlaps the first board row.
- **Fix:** Anchor `TradeBanner` below the tiles row (use the measured tile-strip bottom, CSS var `--tiles-bottom`), make it single row: proposer dot + give/get icon chips on the left, three 44x44 icon buttons (check/cross/counter) on the right, collapse still allowed. Files: src/components/TradeBanner.tsx, globals.css `.tbanner`. (Composer unification is separate, do not touch the composer.)
- **Screenshot:** `docs/board/shots/QA-colonist-incoming-offer.png`

## 5. [P2] Tap targets >= 44px in the top HUD and dismissable info popovers
- **Colonist:** Colonist: top buttons ~40-44px; popups close on outside tap.
- **Ours:** Measured at 390: hud-settings/hud-info 30x30, hud-build/hud-dev 36x30, open-log/open-chat 40x40 (build/trade/end-turn are 48). The hud-build / hud-dev dropdowns ("Build costs", "Development cards - You hold none") stay open when another panel opens (seen on top of the Trade sheet) and no outside-tap dismissal.
- **Fix:** In the last `@media (max-width: 820px)` block set `.hud` icon buttons to min 44x44 (use padding/pseudo-element hit area if the visual must stay small); close HUD popovers on pointerdown outside and whenever a sheet/modal opens. Files: src/components/Hud*.tsx, globals.css.
- **Screenshot:** `docs/board/shots/QA-colonist-build-popovers.png`

## 6. [P2] Robber move: visible hex highlight and no full-screen scrim for steal
- **Colonist:** Colonist: legal hexes are dimmed/ringed, after tapping the hex small victim chips appear next to it and the board stays bright.
- **Ours:** Prompt says "Tap a glowing hex" but in the screenshot none of the 18 hexes has a visible glow (low-contrast `.pulse`; verify at the pulse trough). Tapping a hex dims the whole board with a dark scrim and opens a bottom sheet "Steal from..." with two wide coloured buttons. Card counts ("2 cards") are shown, which is fine.
- **Fix:** Strengthen legal-hex highlight: 3px white stroke + inner glow at min opacity 0.6 (never fades to invisible). Replace the scrim sheet by a compact bottom chip row (player colour dot + name, 44px high) without darkening the board. Files: Board hex pulse styles in globals.css, robber-steal sheet component (grep "Steal from").
- **Screenshot:** `docs/board/shots/QA-colonist-robber-steal.png`

## 7. [P2] Build popover: resource icons not emoji, show what is missing, don't hide the hint
- **Colonist:** Colonist: tiny icon row; costs drawn with the same resource card art.
- **Ours:** Popover rows (Road/Settlement/City/Dev card) use emoji costs (🧱🌲🐑🌾⛰️) that do not match the card art in the hand; when unaffordable every row is greyed cream-on-cream with ~3:1 contrast; the popover is 300px tall and covers the bottom of the board plus the hint pill.
- **Fix:** Render costs with the same small resource chips used by the top bank bar, tint missing resources red, raise disabled contrast (opacity .55, text #5a4a3a), shrink rows to 40px and anchor the popover above the build button. Files: src/components/BuildMenu*.tsx, globals.css `.buildpop`.
- **Screenshot:** `docs/board/shots/QA-colonist-build-popovers.png`

## 8. [P2] Placement ghosts (road/settlement) are too faint
- **Colonist:** Colonist: legal spots are bold, player-coloured, pulse, easy to hit.
- **Ours:** After tapping Road the candidate edges are thin pale-red outlines around the red settlements, barely visible on the green/beige hexes; no on-screen cancel except tapping the build button again.
- **Fix:** Ghost edge: stroke 8px in player colour at 0.55 opacity with white 2px casing and the existing pulse; hit area 24px. Add a small "x" cancel chip in the prompt pill. Files: Board edge/vertex ghost styles (`g[data-testid^="edge-"] line.pulse`, `vertex-` `circle.pulse`).
- **Screenshot:** `docs/board/shots/QA-colonist-road-ghosts-ours.png`

## 9. [P2] Landscape and desktop: slim transparent tray instead of full-width ivory bar
- **Colonist:** Colonist (desktop ref): the hand/trade panels hug the bottom-left and the board gets the rest; mobile tray is a thin strip.
- **Ours:** 844x390: the ivory tray is full width and ~70px high though only 2 cards are in it, board ends up ~250px tall of 390; the hand is on the far left and the dice/action cluster far right with a dead gap. 1280x800: tray is a 95px full-width ivory band with tiny cards at the far left; the board is not enlarged to use the freed height.
- **Fix:** In `(orientation: landscape) and (max-height: 500px)` and `min-width: 1000px` make `.hand` a content-width floating strip (background transparent/dark glass, no full-width bar) at bottom-left; let the board container use that height. Files: globals.css hand/tray rules, GameView layout.
- **Screenshot:** `docs/board/shots/QA-colonist-landscape.png, QA-colonist-desktop.png`

## 10. [P3] Disabled state of action cluster and board vertical centring (390x844)
- **Colonist:** Colonist: disabled buttons are clearly dimmed icon squares (hourglass when waiting); board is vertically centred between tiles and cluster.
- **Ours:** Before rolling, build/trade/end-turn look like flat cream blocks (low contrast, indistinguishable from enabled trade). Board hugs the top: ~130px dead blue band sits between the board bottom (y~540) and the cluster (y~680) at 390x844, ~100px at 430x932.
- **Fix:** Disabled: opacity .5 + grayscale on icons, keep the 48px size. Centre the board svg in the remaining height (flex align-items:center on the board wrapper) so the dead space is split top/bottom. Files: globals.css `.actbar button:disabled`, board wrapper CSS.
- **Screenshot:** `docs/board/shots/QA-colonist-roll-phone.png`

## 11. [P3] Player tiles: clearer active-turn state and a legend for the 4 stat icons
- **Colonist:** Colonist: tile has VP badge, name, a strong highlighted active tile with timer bar, stats icons for cards / dev / knights / road.
- **Ours:** Our compact tile has VP badge + 4 unlabeled icons (cards, dev, knights, road). The active-turn cue is a small orange label tab ("Your Turn", "Discarding", "Moving Robber") that sticks out below the tile and overlaps the board top at 360; no timer bar when a turn timer is set.
- **Fix:** Move the status text inside the tile (replace the 2nd row when the tile is active or use 10px text under the name), add a 3px accent bar under the active tile that doubles as the timer progress, long-press/tap on a tile shows an icon legend tooltip. Files: PlayerPanel component, globals.css `.pp`.
- **Screenshot:** `docs/board/shots/QA-colonist-roll-phone.png`

## 12. [P3] Dev card faces and log sheet polish
- **Colonist:** Colonist: dev cards have dedicated card art; log is a compact feed.
- **Ours:** Dev cards are purple tiles with emoji (⚔️ 🛤️ 🎁 💰 🏆), not part of our art language; the VP card shows a trophy that reads like a badge. Game log sheet opens scrolled so the first line is clipped; chat has no unread dot on the chat button.
- **Fix:** Replace emoji with small SVG icons in the same line style as the resource icons (new original art), scroll log to bottom with padding-top, add an unread dot to `[data-testid=open-chat]`. Files: Hand dev section, LogSheet, chat button in GameView.
- **Screenshot:** `docs/board/shots/QA-colonist-hand-devcards.png, QA-colonist-log-chat.png`

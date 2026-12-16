# Base game rules (CN3081, 2025 edition) — as implemented by `src/engine/game.ts`

Citations: `[CN3081 p.N 'Heading']`. **Engine:** notes mark our choices/deviations. Each rule has a checklist ID in `CHECKLIST.md`
and a test in `tests/rules.test.ts` (title starts with the ID).

## 1. Objective & winning  (IDs B-WIN-*)
- First player to reach **10 VP on their own turn** wins [CN3081 p.2 'Objective'; p.10 'Winning the Game']. VP target is configurable (8/10/12 …) via `newGame(seed, names, {vpTarget})`.
- VP: settlement 1, city 2, Longest Route 2, Largest Army 2, VP card 1; roads 0 [p.8-9, p.10].
- VP cards may be revealed to win, **including one bought this turn** [p.9 'Victory Point'; p.10]. Hidden VP cards are not in `publicVP`, are in `totalVP`.
- **Engine:** `checkWin` runs after every VP-changing action of the *current* player. A player at/over the target on someone else's turn does **not** win then; they win as their turn starts (`endTurn` runs `checkWin` for the next player) — e.g. an opponent's settlement transfers them Longest Route.
- After the game is over every action is rejected.

## 2. Setup  (B-SETUP-*, B-BOARD-*)
- Board: 19 hexes (4 forest, 4 pasture, 4 field, 3 hill, 3 mountain, 1 desert), 18 number discs, 9 harbors (4×3:1, one 2:1 per resource) [p.3-4 'Components', 'Setup'].
- Supply: 19 of each resource; robber starts on the desert [p.4-5 'Setup 3,5'].
- Each player places 2 settlements + 2 roads, snake order (0..n-1, n-1..0); each road touches its settlement; distance rule applies [p.5 'Setup 5'; p.8].
- Second settlement pays 1 card per adjacent non-desert hex [p.5 'Setup 5'].
- 3–4 players only.
- **Engine:** by default player 0 goes first; `newGame(seed, names, {rollForFirst:true})` rolls 2 dice per player, highest total places first and takes the first turn (ties re-roll among the tied; B-SETUP-11), the snake rotates around from that player. Board is the official Variable Setup: hexes seeded-shuffled, then number tokens A..R (`SPIRAL_NUMBERS`) laid counterclockwise along `board.spiral` starting at a random outer corner (`spiralOrder(hexes, rot, false)`; outer ring, inner ring, centre; desert skipped; B-SETUP-12). `{spiral:true}` is accepted as a no-op for compatibility. Setup is checked by phase `setup`, not through `roll`.

## 3. Turn structure  (B-TURN-*)
- Turn = Production phase (optional dev card before roll, roll, collect) then Action phase; then pass left [p.6 'Turn overview'].
- Cannot build/trade/end turn before rolling; cannot roll twice.
- Engine phases: `roll → (discard → robber →)? main`; `roadBuilding` is a sub-phase.

## 4. Production  (B-PROD-*)
- Every hex whose number matches pays each adjacent building: settlement 1, city 2 [p.6 'Collect Resources'].
- Robber hex pays nothing; desert never pays.
- **Bank shortage** [p.6]: if the bank cannot pay everyone for a resource, **nobody** gets it — **unless only one player is owed it, who gets what remains**. (Engine: "one player" = all owed buildings belong to the same player.) Other resources are unaffected.

## 5. Rolling a 7  (B-SEVEN-*, B-ROB-*)
- No production [p.6 'Resolve a 7'].
- Players with **more than 7** cards discard **half rounded down** (7 → none, 8 → 4, 9 → 4). Dev cards don't count [p.6; p.9 'Development Cards'].
- Then the roller must move the robber to a **different** hex and steals 1 random resource card from a player with a building on that hex; with several candidates the roller chooses [p.6 'Activate the Robber'].
- **Engine:** discards are individual `discard` actions from each owing player (any order); the phase moves to `robber` when none owe. `afterRobber` returns to `main` (after a 7) or to the phase a Knight was played in.
- **Engine:** only players who actually hold ≥1 resource card are valid victims; naming anyone else is rejected; one valid victim is chosen automatically; no valid victim ⇒ no steal (and naming a victim is rejected). Dev cards can't be stolen. Malformed discards (unknown keys, negatives, fractions) are rejected.

## 6. Trading  (B-TRADE-*, B-BANK-*, B-PORT-*)
- Player trade: only with the player whose turn it is, during their Action phase; no gifts: both sides must give something and **no same-resource swaps** (3 ore for 1 ore) [p.7 'Trade'].
- Bank 4:1 any → any other; 3:1 with a building (settlement or city) on a generic port; 2:1 only for the port's resource [p.7]. A building must stand **on one of the two port-edge vertices**; opponents' buildings don't count. Best ratio applies.
- **Engine:** bank trade is rejected if the bank lacks the requested card. Bank/port/player trades only in `main`. Two interfaces for player trades: atomic `playerTrade` and the `proposeTrade/respondTrade(accept|reject|counter)/confirmTrade` flow; open offers close at `endTurn`.
- Dev cards cannot be traded (no action accepts them; unknown card keys are rejected).

## 7. Building  (B-ROAD-*, B-SETTLE-*, B-CITY-*)
- Costs [p.8-9]: road = 1 brick + 1 lumber; settlement = brick, lumber, wool, grain; city = 3 ore + 2 grain (replaces own settlement); dev card = ore + wool + grain.
- Road connects to your own road/building and may not start on the far side of an opponent building [p.8 'Roads'].
- Settlement: empty vertex, **distance rule** (no building on adjacent vertex, anyone's) and connected to your own road [p.8 'Settlements'].
- City only on your own settlement; returns the settlement piece [p.9 'Cities'].
- Piece limits: 15 roads, 5 settlements, 4 cities [p.8-9].

## 8. Longest Route  (B-LR-*)  [p.8]
- First to have ≥5 continuous roads gets the tile (2 VP); another player needs **strictly more** to take it.
- Building by an opponent (settlement) on your route splits it; the tile is recomputed immediately; if no single player qualifies it returns to the supply.
- **Engine choices:** holder who is still tied for the maximum (≥5) **keeps** the tile. If the holder falls below the max and several rivals tie at the max (≥5) ⇒ **unclaimed** until a single player leads. Recomputed after every road/settlement placement (including setup and Road Building).
- Length = longest simple path (edges never reused; vertices may repeat, so closed loops count fully: ring of 6 = 6, ring + spur = 7). Branches count only along one path. An opponent building ends a path at that vertex (the road *into* it still counts; you cannot pass through). Your own buildings never break your route. Opponent roads don't connect yours.

## 9. Development cards  (B-DEV-*, B-KNIGHT-*, B-ARMY-*, B-MONO-*, B-YOP-*, B-RB-*)  [p.9]
- Deck: 25 = 14 Knight, 5 VP, 2 Road Building, 2 Year of Plenty (Invention), 2 Monopoly. Never returns to the deck; empty deck ⇒ buying rejected.
- Play **one** card per turn, **not one bought this turn**, **before the roll or any time in the Action phase** [p.6 'Play a development card'; p.9]. (VP cards are never "played".)
- **Engine:** `s.devPlayedThisTurn`; bought cards sit in `newDev` until `endTurn`. Cannot play during `discard`/`robber`/`roadBuilding`/setup. A Knight played before the roll returns to the `roll` phase after the robber move; Road Building likewise returns to the phase it was played in.
- Knight: robber move + steal; counts toward **Largest Army** at 3 played; challenger needs **strictly more** than the holder (tie ⇒ holder keeps) [p.9]. A knight that completes the VP target wins immediately (before the robber moves).
- Monopoly: name one resource; **every other player** hands over all of it.
- Year of Plenty: take any 2 resources (same or different) from the bank. **Engine:** if the bank cannot supply the requested pair the play is **rejected** and the card is kept (the rulebook doesn't say; real play usually lets you take what exists — flagged).
- Road Building: 2 free roads (fewer if 15-road limit / no legal spot), no cost, full placement rules.

## 10. Deliberate engine/rulebook gaps
| Topic | Rulebook | Engine |
|---|---|---|
| First player | highest die roll | seat 0 |
| Variable setup | A-B-C spiral | seeded hex shuffle; discs A..R along the counterclockwise spiral from a random corner |
| Year of Plenty, short bank | unspecified | reject |
| Longest Route unresolved ties on loss | tile back in supply until single leader | same (unclaimed) |
| Win check | any time during own turn | after own VP-changing action, and at start of own turn |
| Dice-order after 7 with discards | players discard (simultaneous) | sequential `discard` actions, any order |

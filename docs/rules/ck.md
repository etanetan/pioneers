# Cities & Knights rules (CN3087, 2025 edition) — as implemented by the engine

Source: official rulebook text extracted from CN3087 (3 rules sheets + 4-page rules/almanac, `docs/rules/src/ck.txt`, pages cited below).
Citations: `[CN3087 p.N 'Heading']`. Each rule has a checklist ID in `CHECKLIST.md` (CK-001 … CK-052) and a named test in
`tests/ck.test.ts` + `tests/ck2.test.ts` (title starts with the ID). **Implemented in slice 1:** setup, turn structure, commodities/production,
event die, barbarian track/attack, 7 handling. **Slice 2a (§9):** knights, city improvements + metropolises, city walls, merchant piece,
Longest Route with knights. **Slice 2b (§10):** progress cards (25 cards, 3 decks of 18), UI, lobby. **§11:** Seafarers
combination. **5-6 players:** `docs/rules/p56.md` (own doc). **§12:** rules audit of CN3087 against the engine.

**2 players:** see [§13 Two-player Cities & Knights (house rule)](#13-two-player-cities--knights-house-rule) — CN3087 is written for 3-4 players, so this is our ruling, not the publisher's.

## How a C&K game is started

`newGame(seed, names, { ck: true })` (engine option `ck`; scenario stays `'base'` because the C&K board is the base 19-hex island
with the base spiral number setup). `GameState.ck` holds all C&K state (`CkState`), `null` for every other game. `Player.comm` holds
commodities (`paper`, `cloth`, `coin`); `Player.hand` still holds the 5 resources. Existing base/Seafarers code is untouched unless
`s.ck` is set.

## 12. Rules audit (2026-12-16) — CN3087 re-read against the engine

Re-read `docs/rules/src/ck.txt` page by page against `src/engine/ck*.ts` and `tests/ck*.test.ts`. Checked and matching: 13 VP on
your own turn; no dev cards / Largest Army; supply 12 per commodity and 18 in the 5-6 extension; city production chart; 7-discard
with walls; robber inactive until the first attack; trading rules (2:1 resource ports stay resource-only, 3:1/4:1 accept
commodities); draw range by track level (1→1-2, 2→1-3, 3→1-4, 4→1-5, 5→1-6, p.8 example "level 2 … 1, 2, or 3"); event die
resolved before production; barbarian strength = cities incl. metropolis cities, defenders = active knight strength; pillage
lowest tier(s) (example p.11 pillages both tied players), walls removed, metropolises immune, flipped city when out of
settlements; defender win: unique top gets 1 VP, tie → each draws a card in turn order; all knights inactive + ship reset after
an attack; knight limits 2/2/2, costs (recruit/promote 1 wool + 1 ore, activate 1 grain — printed as icons on the player aid),
recruit next to own road and no distance rule, once-per-turn promote, Fortress for mighty, activated-this-turn cannot act,
pass own pieces but not opponents', displace strictly stronger, victim re-places along own routes or is removed with status
unchanged; knights block sites/roads and break routes; metro at level 4, steal at 5, needs a free city, 4 VP; improvements need
a city, level n = n commodities (trade=cloth, politics=coin, science=paper); level-3 abilities; walls 2 brick, one per city, max
3, +2 hand limit; merchant +1 VP and 2:1 on its hex resource, not on gold; hand limit 4 progress cards, VP cards face up and
safe; 54 cards / 18 per deck with the counts of p.13-16; Alchemy only before the roll; played cards to the bottom; Taxation
needs an active robber; Sabotage rounds down and moves no robber; Wedding "as many as able"; Espionage cannot take VP cards.
Seafarers combo (p.12) re-read against §11: all bullets covered (ships = roads, pirate waits and enters after the first
attack, all islands at once, gold = resources only + no merchant, knight along road+ship routes and can end at sea, ship moves
keep knights connected, Taxation robber-only, Diplomacy road→road / ship→ship, +2 VP).

**Discrepancies found and fixed**

1. **Event die faces (p.6).** The engine rolled uniformly over the four outcomes (`EVENT_FACES`, 1/4 each). The physical die
   has **3 ship sides and one side per icon** → ship 1/2, each icon 1/6. Added `EVENT_DIE` (6 faces) in `types.ts`; `ckRoll`
   picks from it. `EVENT_FACES` stays as the list of outcomes. Test `CKAUD-EVENT` (composition + 1200 rolls: ship ≈ 50%, icons ≈ 16.7%).
   This also changes barbarian attack frequency: the ship now advances on half of all rolls, as on the table.
2. **Treason (p.16).** The engine always placed an **inactive** knight and only of the **exact** removed strength. The card says
   "one of your knights of the same strength **or lower** … Your knight's status is set to the same status as the removed
   knight (active or inactive)" and "if the other player removes a mighty knight, you may place a mighty knight, even if you
   have not built that level of city improvement". `CkPending.treasonPlace` now carries `active` and `ckRespond` accepts
   `level?: 1|2|3` (default: the strongest piece allowed that the player still has in supply; a mighty piece needs no
   Fortress). Tests `CKAUD-TREASON` + updated `CK-046`.
3. **Knight activated in the Special Building Phase (C&K 5-6 p.3).** `state.turn` advanced at `endTurn`, so the SBP and the
   following turn shared a counter value; a knight activated during the SBP by the player whose turn came next was blocked
   as "activated this turn" (and could not be promoted again, `promotedTurn`). In 5-6 games `turn` now advances when the SBP
   ends (`advanceSbp`); `endTurn` skips the increment for 5-6. Test `P56-CK-04` (tests/p56.test.ts).
4. **5-6 number tokens (base 5-6 p.2 illustration B).** See `docs/rules/p56.md` — was 2 ×2 / 12 ×2, official 2 ×1 / 12 ×3.

**Ambiguities settled (official/FAQ reading, no code change unless listed above)**

- **Metropolis and barbarian strength:** p.8 says "each metropolis on the board adds to the barbarians' strength"; p.11 says
  strength = number of cities "including ones with a metropolis". Kept the p.11 reading: a city with a metropolis counts
  **once** (p.11's own example: "The barbarians' total strength is 5 (5 cities)").
- **Treason placement:** "following the normal placement rules" = an empty intersection next to one of your roads (distance
  rule not required, as with recruiting); status copied; level same or lower.
- **Level 4 "temporary" / level 5 "permanent" metropolis control** → the steal rule in §9 (a level-5 holder keeps it).
- **Win target with Seafarers:** the 2025 rulebook's only statement is "+2 VP" (p.12); no 13 in that sentence. §11's
  scenario VP + 2 is kept.
- **Pillage tier:** every player in the lowest tier that can be pillaged loses one city (p.11 example); see §7.

## 1. Setup  (CK-001)

- Board: base island; use the CN3087 sea frame with the barbarian track and the base hex/number setup [p.4 Setup 1-2]. We use the
  normal base variable setup (spiral numbers); the printed "first game" layout is artwork and not reproduced.
- Supply: 5 resources (19 each) + **12 paper, 12 cloth, 12 coin** in the supply [p.3 Components, p.4 Setup 3]. `ck.supply` starts at 12 each.
- **Round 1** (forward from the first player): each player places 1 settlement + 1 road, as in base Catan. No starting resources yet.
- **Round 2** (reverse order, starting with the last player): each player places a **city** on an empty intersection (distance rule
  applies to all buildings) + a road next to it [p.5 Setup 6].
- **Starting resources**: immediately when the city is placed, the player takes **1 resource card per adjacent hex** (desert pays
  nothing) — "Each player takes 1 matching resource card from the supply for each hex adjacent to their city. During setup, only take
  1 card for each hex." [p.5 Setup 7]. **Engine decision / flag:** the task brief said "starting resources incl. commodity", but the
  rulebook says *resource card*, the city-production chart ("1 paper & 1 wood") is for production [p.7], and the long-standing
  official ruling is that setup pays resources only — so a forest hex pays 1 lumber (not paper), pasture 1 wool, mountain 1 ore.
  If the 2025 edition intended a choice, the example image on p.5 (not in the extracted text) would be needed; this is a one-line
  change in `placeSettlement` if so.
- The robber starts **next to the final space of the barbarian track**, off the board (`robber = -1`); it is not active yet [p.4 Setup 4, p.6].
- 13 VP target and no development cards / Largest Army tile [p.2 Objective, p.3 Components] — see §3.

## 2. Turn structure  (CK-002, CK-003)

A turn has three phases in order, then the dice pass left [p.6 'Turn Overview']:

1. **Roll Dice phase** — (optional Alchemy card, not yet implemented) roll all 3 dice (2 production dice + event die); resolve the
   **event die first**: move the barbarian ship / resolve the attack, then draws for progress cards; then play VP cards.
2. **Production phase** — collect resources/commodities, or resolve a 7.
3. **Action phase** — trade, build, knights, progress cards, any number in any order.

**Engine mapping:** phase `'roll'` is the Roll Dice phase. The `roll` action performs the Roll Dice phase and then the Production
phase (there is no player decision in between), and sets phase `'main'` = Action phase. `endTurn` passes left and returns to `'roll'`.
- Dice: `dice = [red, yellow]` (both 1-6) and `ck.eventDie` ∈ `ship | science | trade | politics`; `ck.redDie` is the red production
  die used for progress-card draws [p.6 'Roll the Dice'].
- The event die is resolved **before** the production dice [p.6]. Tested by a 7th ship that pillages a city and then the same roll's
  production pays the reduced settlement output.
- An icon face only draws progress cards for players whose cube on that track covers the red die's number; with no improvements yet
  (later slice) nothing is drawn.

## 3. Winning, removed components  (CK-004, CK-005)

- First player with **13 or more VP at any point during their own turn** wins [p.2 'Objective', p.10 'Winning the Game'].
  VP: settlement 1, city 2, Longest Route 2, Defender of Catan tokens 1 each, (later: metropolis 2, merchant 1, VP progress cards 1).
  `vpTarget` defaults to 13 when `ck` is set. Win is checked after the current player's roll (a Defender token can arrive on the roll)
  and after their VP-changing actions, plus at the start of their turn (so VPs gained on another player's turn win once it is theirs).
- **Not used:** development cards (deck is empty; `buyDev` / `playKnight` / … are rejected), the Largest Army tile
  (`sf.largestArmyInPlay = false`, no bonuses), the base sea frame 1-2, the pirate. Knights replace the dev-card knights [p.3].

## 4. Commodities & production  (CK-006, CK-007, CK-008)

- Commodities: **paper** (forest), **cloth** (pasture), **coin** (mountain); 12 of each in the supply [p.3].
- Settlements collect resources as normal: 1 resource for their hex [p.7 'Collect Resources']. Never a commodity.
- Cities collect [p.7 chart]:

  | hex | city collects |
  |---|---|
  | forest | 1 lumber + 1 paper |
  | pasture | 1 wool + 1 cloth |
  | mountain | 1 ore + 1 coin |
  | field | 2 grain |
  | hill | 2 brick |

- The robber's hex produces nothing [p.7]. Bank shortage works per card type exactly as in base Catan: if the bank/supply cannot
  pay everyone owed a card type, nobody gets it — unless only one player is owed it, who gets what remains. Each type (a resource or a
  commodity) is settled independently.

## 5. Rolling a 7  (CK-009, CK-013)

- No production [p.7 'Resolve a 7'].
- **Discard:** each player with **more than 7 cards in hand (resources + commodities)** returns half, rounded down [p.7]. Each city
  wall adds 2 to the limit (7 + 2 × walls; `ck.walls`, building is a later slice) [p.7-8]. The `discard` action accepts any mix of
  resource and commodity keys. Dev/progress cards do not count.
- **Robber inactive before the first barbarian attack:** until the first attack puts the robber on the desert, a 7 only discards —
  the robber does not move and no card is stolen [p.6, p.7]. Once active, a 7 moves the robber to a different hex and steals 1 random
  card (resource **or** commodity) from a player with a building there [p.7].

## 6. Trading  (CK-010, CK-011)

- Player trades may exchange any combination of resources and commodities (still no gifts / no same-card swaps) [p.7 'Trading Commodities'].
- Supply trades: 4:1 or 3:1 (via a port) may trade **commodities** for resources or other commodities; resources may also be traded
  for commodities [p.7]. The 2:1 resource-specific harbors stay resource-only (the rule says commodities use the 4:1 rate or a 3:1
  harbor, and the 2025 almanac's harbor wording ties 2:1 ports to "the resource"; `commodityTradeRatio`). Later: Trading House level 3
  gives 2:1 commodities.
- Progress cards may not be traded [p.7] (no progress cards exist yet; when they do, no action will accept them in a trade).

## 7. Event die & barbarians  (CK-012 … CK-019)

- **Ship face** (`ship`): move the barbarian ship one space toward the shore; when it reaches the **last space** (7th advance;
  `CK_BARBARIAN_TRACK = 7` — the track drawing is not in the extracted text, 7 is the standard track) the barbarians attack [p.6, p.11].
  Icon faces do not move the ship.
- **First attack:** the robber moves from beside the track to the desert and becomes active [p.6 'Move the Barbarian Ship'].
- **Strengths** [p.11 'Determine the strengths']:
  - barbarians = number of **cities** on the board, including cities with a metropolis. (A flipped city counts as a settlement, not a city.)
  - defenders = sum of the strength (level) of all **active** knights on the board (basic 1, strong 2, mighty 3). Inactive knights count 0.
- **Barbarians win (barbarians > defenders):** pillage cities [p.11]:
  - The lowest-contributing player(s) each have one city pillaged. Players with zero active knights are automatically in the lowest tier.
  - A pillaged city is replaced by a settlement; its city wall is removed (returned to the player's supply). Cities with a metropolis
    cannot be pillaged.
  - **The pillaged player CHOOSES which city falls** (X-029). With 2+ eligible (non-metropolis) cities the engine queues
    `{kind:'pillage', player}` on `ck.queue` (phase `respond`, same machinery as the tied-defender `draw`); the player answers with
    `ckRespond {vertex}` (own city, no metropolis, else rejected). Tied players choose in turn order from the current player. With
    exactly one eligible city nothing is asked and it is pillaged at once. The end-of-attack bookkeeping (ship reset, knights
    inactive, robber, pirate) runs immediately; only the city loss waits, and nothing else (roll, build, end turn) is allowed until
    every choice is made (after a 7 on the same roll: discard, robber, then the pending choice). Timeout / `autoMove` picks the city
    **without a wall**, else the first; bots pick the lowest-pip city, preferring one without a wall. UI: red-ringed cities, a
    shield badge on a walled one ("its wall is lost too"), a lock badge on protected metropolis cities.
  - If no player in the lowest tier can be pillaged, continue to the next-lowest strength tier; stop after the first tier that
    pillaged at least one city. **Decision:** the example on p.11 shows both tied next-lowest players (Blue and Red) losing a city,
    so every player in that tier with a pillageable city loses one — not just the first. Flagged in case the intended reading is
    "exactly one city per attack".
  - If the pillaging player has **no settlement piece left in the supply** (all 5 settlements on the board), the city piece is turned
    on its side: stored as `{ kind: 'settlement', flipped: true }`, worth 1 VP and producing like a settlement. It must be upgraded
    back to a city before any other settlement may be upgraded (`buildCity` rejects other vertices while a flipped settlement exists)
    [p.11].
- **Defenders win (defenders >= barbarians)** [p.11]:
  - A unique highest contributor receives a **Defender of Catan VP token** (1 VP each, `ck.defenderTokens`, included in `publicVP`).
  - If multiple players tie for highest, nobody receives a token; each tied player draws a progress card of their choice, starting
    with the current player. **Not ticked (CK-017) until the progress-card decks exist:** `ck.pendingDraws` records the tied players
    in draw order (current player first); the actual draws will be performed by the progress-card slice.
- **Barbarians return home:** the ship goes back to the starting space (0) and **all knights become inactive** (laid down) [p.11].
  A knight that was activated and not used stays active only until the next attack.

## 8. Engine choices / ambiguities to flag

| Topic | Rulebook | Engine / decision |
|---|---|---|
| Barbarian track length | drawing not in extracted text | 7 advances to the last space (`CK_BARBARIAN_TRACK = 7`) |
| Setup starting resources on forest/pasture/mountain | "1 matching resource card" [p.5] | 1 **resource** only (no commodity); flagged above |
| Pillage when several players tie at the lowest tier | "player(s) … has one of their cities pillaged"; example pillages two players | every player in that tier with a pillageable city loses one; next tier only if none could be pillaged |
| Defender tie at the top | each tied player draws a progress card of choice | `pendingDraws` recorded (turn order from the current player); cards arrive in the progress-card slice |
| Turn phases | three phases | engine `roll` = Roll Dice + Production (resolved together), `main` = Action phase |
| Robber | starts beside the track; active after the first attack | `robber = -1`, `ck.robberActive = false` until the first attack puts it on the desert |
| City flip on pillage | if no settlement piece left, turn the city on its side | `Building.flipped = true`; counts as a settlement and must be upgraded first |
| C&K + Seafarers | p.12 combination rules | implemented: §11 (`tests/ck-sf.test.ts`) |
| 5-6 players | not available when written | supported, `docs/rules/p56.md` |

## 9. Slice 2a — knights, city improvements, metropolises, city walls, merchant  (CK-020 … CK-033, CK-035 … CK-040, CK-048, CK-050)

Engine + tests only (`src/engine/ckactions.ts`, tests in `tests/ck2.test.ts`); C&K stays disabled in the lobby. New actions: `recruitKnight`,
`promoteKnight`, `activateKnight`, `moveKnight`, `displaceKnight`, `moveDisplaced`, `chaseRobber`, `improveCity`, `buildWall`, `placeMerchant`
(knights are addressed by their intersection). New phase `'displace'`.

**Knights** [p.9-10]
- Costs are not in the extracted text (icons): recruit **1 wool + 1 ore**, promote **1 wool + 1 ore**, activate **1 grain** (standard C&K; matches the
  player aid wording "Recruit / Promote / Activate"). 2 knights of each level per player; recruiting needs a free *basic* piece, otherwise promote first.
- Recruit: any empty land intersection next to one of your roads (no distance rule, may touch opponents' buildings); never in setup; starts inactive.
- Promote: replaces the piece with the next level, status unchanged, once per turn per knight (`promotedTurn`); mighty needs Politics level 3.
- Activate: pay 1 grain, `activatedTurn = turn`. A knight activated this turn cannot move/displace/chase (`activatedTurn === turn`); a knight that acted
  (now inactive) may be activated again but still cannot act again that turn. Activating an already active knight is rejected.
- Move: BFS along **your roads** only; pass through your own buildings and knights, never through opponents' buildings/knights; stop on an empty
  intersection. Knight becomes inactive.
- Displace: the target is an opponent's knight (active or inactive) reachable along your routes and strictly weaker than your active knight; your knight
  lies down. **Decision:** the victim chooses where to go, so the reducer enters phase `'displace'` and the victim sends `moveDisplaced` (actor = victim;
  bots/autoMove pick one). If no empty intersection is reachable along the victim's routes (start = the contested intersection) the knight is removed
  immediately. Status is unchanged. Opponent knights may also be displaced when inactive (the rules only restrict the attacker).
- Chase the robber: active knight on a corner of the robber's hex moves the robber to another land hex and steals 1 card like a 7; only after the first
  barbarian attack (robber active). Knight becomes inactive.
- Knights block like buildings on opponents' routes, but are **never a connection** for your own: no settlement on any knight's intersection, no road
  built **past** an opponent's knight, and a road/ship must attach to one of *your* settlements/cities or another of your roads/ships — your own knight
  standing alone at the far vertex does **not** make a road or ship legal (your own road may still run past your own knight). Knights end an opponent's
  route in `longestRoadLength` (like an opponent's building). Seafarers ships are not part of slice 2a (base board only).
- Longest Route tile = 2 VP, 5+ roads, recomputed after every knight action (recruit/move/displace). Largest Army never exists (`playKnight`/`buyDev` rejected).

**City improvements** [p.8]
- Level *n* of a track costs **n** commodities: trade = cloth, politics = coin, science = paper (level 1 = 1 … level 5 = 5; the per-level counts are on the
  board art, not in the extracted text). One level per action (no skipping), max 5, needs ≥ 1 *city* on the board (a flipped city is a settlement).
- Level 3 abilities implemented: **Trading House** — commodities trade 2:1 with the supply (`commodityTradeRatio`; best of 2 or the harbor rate);
  **Fortress** — promote strong → mighty; **Aqueduct** — a player with science ≥ 3 who received **no cards** in the Production phase (not on a 7) takes 1 resource
  of their choice. Reuses the gold-pick flow (phase `'gold'`, `chooseGold` with 1 card); skipped when the bank has no resource.
- Metropolis: the first player to reach **level 4** on a track takes that track's metropolis on one of their cities without a metropolis (`vertex` on the
  action, default the lowest-index free city); a player reaching **level 5** takes it from a holder who is only at level 4 (the holder is then at 4 with no
  metropolis), or takes it when nobody holds it. A holder at level 5 keeps it. If a metropolis would be taken and you have no free city, the level cannot
  be bought (p.8). The 2025 text calls level 4 "temporary" and level 5 "permanent" control — implemented as exactly this steal rule. A metropolis is `Building.metropolis`;
  control = 2 VP each (city 2 + metropolis 2 = 4 VP for that city).
- Losing your last city keeps your improvements and tracks; `improveCity` is rejected until you have a city again.
- **Flag (barbarian strength):** p.8 says "each metropolis adds to the barbarians' strength", p.11 says strength = cities "including ones with a metropolis".
  Slice 1 counts a metropolis city once; kept (the example on p.11 counts each city piece once). One-line change in `ckBarbarianStrength` if the stricter
  reading (+1 per metropolis) is intended. Metropolis cities can never be pillaged (immune; the tier moves on) — already in slice 1, now tested end to end.

**City walls** [p.8, p.11]
- 2 brick (standard C&K cost; icon not in text), under one of your own cities (`Building.wall`), one per city, max 3 at a time (`ck.walls[p]` mirrors the flags).
  Each wall adds 2 to the hand limit on a 7. When a city is pillaged its wall returns to the supply: the pillaged player chooses the city (X-029; on timeout the engine picks an unwalled, non-metropolis city first). Count-only legacy states (walls set without flags) still work.

**Merchant** [p.7, p.12, p.14]
- State: `ck.merchant = { hex, owner } | null`, `ck.merchantPlays[p]` = Merchant plays owed. `placeMerchant { hex }` consumes one play (the Merchant progress card
  that grants it comes in slice 2b; the action is unreachable in real games until then). Hex: land (desert allowed — no trade benefit), next to one of your
  buildings, never a gold field, not the hex you already control it on. Controller: +1 VP and 2:1 for the resource of that hex (`tradeRatio` min with 2;
  commodities unaffected). A new play by another player moves control.

**Hidden info / plumbing.** `viewFor`: knights, improvements, walls, metropolises, merchant, `displaced` are public; opponents' resources and commodities remain
counts only (`commCount`). `actorFor` routes `moveDisplaced` to the victim; `pendingActors` returns the victim in phase `'displace'`; `autoMove` handles
`displace` (random destination) and discards commodities. Bots: `legalActions` (C&K main phase: commodity trades, recruit/promote/activate/move/displace/chase,
improve, walls, merchant) and `src/bots/ck.ts` (`ckPreMain`: improve → build → chase → defend → walls → convert a big hand); robber victim selection counts
commodities. Seeded sims: 48 mixed games + random-legal fuzz: 0 illegal, 0 stalls, 0 fallbacks, resources 19×5 + commodities 12×3 conserved.

**Not in 2a (done in 2b, §10):** progress cards, Merchant card, CK-011/017/034/041-047, UI/lobby. Still out: CK-051/052 (Seafarers combination, knight reach over ships), 5-6 players.

## 10. Slice 2b — progress cards, UI, lobby

**State.** `ck.decks` (per track, 18 cards each, 54 total, seeded shuffle; hidden in views), `ck.hands[p]` (non-VP, max 4), `ck.vpCards[p]` (Printing /
Constitution, face up, +1 VP each, unstealable), `ck.queue` (pending decisions), plus per-turn effects `alchemy`, `fleet`, `discount` (`crane`/`engineering`), `sabotage`.
Deck lists (copies): Science alchemy 2, crane 2, engineering 1, invention 2, irrigation 2, medicine 2, mining 2, printing 1, roadBuilding 2, smithing 2;
Trade commercialHarbor 2, guildDues 2, merchant 6, merchantFleet 2, resourceMonopoly 4, tradeMonopoly 2; Politics diplomacy 2, espionage 3, encouragement 2, intrigue 2, taxation 2, treason 2, wedding 2, sabotage 2, constitution 1.

**Flow.** Event die science/trade/politics: each player whose track covers the red die draws one card from that deck, in turn order from the roller. Tied top
defenders (CK-017) each queue a `draw` decision (deck of choice), current player first. Phase `'respond'` holds the queue head's decision; `ckRespond` answers it
(only the named player may act); `ckSettle` runs after every `apply` and restores the phase. Over 4 cards: at end of turn the player gets a `discardCard` decision.
Played / discarded cards go to the **bottom** of their deck. Alchemy only in phase `roll`; every other card in `main` (playable the turn drawn, no per-turn limit);
Taxation (any robber-moving card) only after the first barbarian attack (`ck.robberActive`). A card with no possible effect is still spent.

**Readings where the extracted text is thin (flagged).**
- Alchemy: you name both production dice; the event die is still rolled. A 7 may be named.
- Crane: next improvement costs 1 commodity less. Engineering: one free wall. Medicine: settlement -> city for 1 grain + 2 ore.
- Invention: swap two number discs (not 2/6/8/12). Irrigation / Mining: 2 of the resource per matching hex next to your buildings.
- Smithing: up to 2 knights promoted free (once each per turn; mighty still needs Fortress). Road Building: 2 free roads. Diplomacy: remove an **open** road; if it is yours, build one free road.
- Commercial Harbor: you offer each other player 1 resource; they answer with a commodity of their choice (`harbor` decision); a player with none is skipped and keeps your card.
- Guild Dues: only against a player with more VP and cards; you see their hand (`peek`) and take any 2. Espionage: see their progress cards, take 1 (never a VP card) or none.
- Merchant: grants a placement (`merchantPlays`). Merchant Fleet: one named card kind trades 2:1 with the supply for the rest of the turn. Resource Monopoly: each other player gives 2 (or their only 1); Trade Monopoly: 1 commodity each.
- Encouragement: activate all your knights free. Intrigue: displace an opposing knight adjacent to your routes. Treason: target removes one knight (`treason`), you may place a free inactive knight of that strength (`treasonPlace`).
- Wedding: every player with more VP than you gives you 2 cards of their choice. Sabotage: every player with VP >= yours discards half (rounded down), no robber move.
- **Flag:** the extracted text is thin for Treason / Wedding / Sabotage / Taxation; the readings above follow the published C&K card list. Each is one function in `src/engine/ckprogress.ts`.

**Bots.** `legalActions` generates engine-validated plays (`ckProgressActions`) and `ckRespond` answers; `autoMove` answers every queue kind; `ckProgressPlay` in `src/bots/ck.ts` scores plays.

**UI / lobby.** Event die + barbarian track HUD, knights / city / cards sheet, board pieces (knights, walls, metropolis flags, merchant), pick flows for board-target
cards, `respond` modals. Lobby: Cities & Knights option on Home + Lobby (host only), disabled for 2 players and Seafarers scenarios, forces 13 VP; `Settings.ck` -> `newGame({ck:true})`.

## 11. Combining with Seafarers  (CK-051, CK-052; extras CKSF-*)

Source: CN3087 p.12 "Combining with Catan – Seafarers Expansion". `newGame(seed, names, { ck: true, scenario })` accepts `newShores`, `desert` (the two the
rulebook recommends; offered in the lobby) and `fourIslands` (engine only; the rulebook discourages it, lobby keeps it off). Fog Islands and the rest stay off.
Tests: `tests/ck-sf.test.ts`.

| Rule (p.12) | Engine |
|---|---|
| Ships obey the road rules wherever C&K mentions roads | `legalShip` / `legalRoad`: a ship/road connects only to your own settlement/city or another of your own ships/roads — your own knight is **not** a connection; an opponent's knight blocks; `knightReach` / `recruitSpots` / `ckRoadOpen` (Diplomacy) / `ckIntrigueTargets` count own ships like own roads; longest route unchanged (a foreign knight already ended a route of roads or ships) |
| Pirate on the last barbarian-track space; enters play after the FIRST attack at the scenario's own start hex | `newGame` clears `sf.pirate`/`pirateInPlay` and stores `ck.pirateStart`; `ckBarbarianAttack` (first attack) sets them and activates the robber on the scenario's robber hex (`ck.robberStart`, else the desert) |
| 7 before the first attack only discards | unchanged slice-1 rule (phase goes to `main`); `movePirate` is refused (`pirateInPlay` false) |
| Taxation moves the robber only | `taxation` only uses `robberHexes`/`s.robber`; test asserts the pirate is untouched |
| Barbarians attack all islands at once; cities and knights counted globally | `ckBarbarianStrength` / `ckDefenderStrength` already count the whole board (no per-island logic); test with cities on three islands |
| Gold fields: resources only, never commodities; no merchant on gold | `ckProduce`: settlement on gold = 1 pick, city = 2 picks of the player's choice via the existing `gold` phase (never commodities); setup city on gold = 1 pick; `merchantSpotError` already refuses gold |
| Move a Knight along continuous routes of roads and ships, may end on an empty sea intersection | `knightReach` walks roads AND ships; sea-only vertices are valid stops; like Seafarers' Longest Route, roads and ships join only at one of your **buildings** (a knight vertex does not let a route switch kind) |
| Move a Ship: knights must stay connected to a route of their colour | `shipMoveKeepsKnights` (see flag 3) |
| Diplomacy: road -> only a road, ship -> only a ship (rulebook p.12 + p.15) | `ck.freeOnly`, enforced in `placeRoad`/`placeShip` during `roadBuilding`; bots/auto respect it |
| Win target | scenario VP + 2 (`ckVpTarget`: newShores 16, desert 16); base-board C&K stays 13 |

**Which scenarios the lobby offers (decision, extras pass).** CN3087 p.12 names exactly two as working well (Heading for New Shores, Through the Desert), explicitly advises against Fog Islands (hidden hexes) and Four Islands (many small islands), and says nothing about the remaining scenarios. Forgotten Tribe, Cloth for Catan, Pirate Islands, Wonders of Catan and New World each add their own mechanics (tokens/villages, cloth, pirate lairs + warships replacing Largest Army/Longest Route, wonders, face-down ports) which the p.12 combination rules do not reconcile with knights, barbarians or the C&K win target. Enabling them would be inventing rules, so they stay off. Lobby list unchanged: `CK_LOBBY_SCENARIOS = ['newShores', 'desert']`. Ambiguity flagged: does the +2 VP rule (p.12) also apply to scenarios whose target comes from special tokens/wonders? Unanswered by the text.

**Flags / decisions.**
1. **Knights on sea intersections can chase the pirate**: new action `chasePirate {from, hex, victim?}`. Any active knight whose intersection touches the pirate's hex may do it (land knights on the coast too, mirroring `chaseRobber`). The pirate goes to any other sea hex (not the frame); steals 1 card from a ship owner there as `movePirate` does (commodities count as cards).
2. **Route transitions**: as in Seafarers, a route of roads and one of ships join only at an intersection with one of the owner's pieces (building or knight). A knight may therefore walk road -> city -> ship, but not hop from a road onto a ship across empty water.
3. **Ship / knight connection check (kept simple)**: a knight is "connected" when its intersection has the owner's building or touches one of the owner's roads/ships. A ship move is refused if it leaves any currently-connected own knight unconnected. Knights already orphaned (for example after Diplomacy removed their ship) do not freeze the fleet, and removals other than moving a ship (Diplomacy, pillage) are not restricted.
4. **Recruiting**: a basic knight may be recruited on a LAND intersection next to one of your roads **or ships**; recruiting directly onto a sea intersection is not allowed (knights reach the sea by moving).
5. **Robber start**: with the combo the robber also waits by the track and enters on the scenario's robber hex (`desert` for both recommended scenarios) after the first attack, together with the pirate.
6. **Aqueduct**: gold picks owed by the roll count as "received cards" (no extra Aqueduct pick). Gold picks are bank-limited like before.
7. **Longest route**: unchanged (Seafarers rule: roads and ships join at the owner's buildings; foreign buildings and now foreign knights end a route). Ships are not roads for `roadCount` limits.
8. **Win target** = scenario VP + 2, as requested (the C&K rulebook only says "use the C&K VP target"; the scenario's island bonuses make the base 13 too low).


## 13. Two-player Cities & Knights (house rule)

**Status: house rule.** CN3087 is written for 3-4 players (5-6 via the extension); there is no official 2-player C&K. Ethan asked for it, so the engine allows `newGame(seed, [a, b], { ck: true })` on the base board (Seafarers + 2 players: see section 14). Where the printed rules do not say, we chose the smallest change.

**Default ruleset: play the printed C&K rules with 2 players, and do NOT apply the 2-player *base* variant quirks.**

| Topic | 2-player base variant (`docs/rules/2p.md`) | 2-player C&K (this section) | Why |
|---|---|---|---|
| Victory points | 15 (default) | **13** (C&K target, fixed) | the rulebook's C&K target; no reason to differ |
| Hand limit on a 7 / barbarian-independent | 9 cards | **7, +2 per city wall** (as printed) | walls are the C&K answer to big hands; a 9-card limit would double-dip |
| Friendly Robber | on (opponent shielded at <= 2 public VP) | **off** | the C&K robber is inactive until the first barbarian attack, so early-game protection has nothing to protect; afterwards the knight/robber game is part of C&K |
| Barbarian strength | n/a | **number of cities (incl. metropolises) of both players**, as printed | the formula already counts every player |
| Progress-card decks, metropolises, merchant, walls, knights, commodities, event die | n/a | as printed | nothing refers to a minimum player count |
| Starting resources, setup order, Longest Road / Largest Army | as base | as printed (snake order; second settlement is a city that yields resources) | unchanged |

Implementation: `isTwoPlayer` quirks (`robberProtected`, `discardLimit`) apply only when `s.ck` is null (`twoPlayerBase` in `game.ts`); hub `cleanSettings` keeps `ck` for 2 players on the base board (scenario forced to `base`) and forces 13 VP; unticking C&K on a 2-player room returns the target to 15.

### Rules that mention other players, with exactly one opponent

| Rule / card | With 1 opponent |
|---|---|
| Barbarians win | the lowest contribution tier loses a city: if both have the same strength (e.g. 0/0) **both** lose one (as printed: "player(s) with the lowest contribution"); if one is lower only that player loses; a metropolis-only player is skipped and the next tier is hit |
| Barbarians lose | strictly higher contribution = Defender of Catan (+1 VP); a tie at the top = each tied player draws a progress card of their choice |
| Guild Dues (Master Merchant) | needs an opponent with **more public VP**; if the opponent is tied or behind there is no legal target, the card cannot be played (it stays in hand; it counts toward the 4-card limit and can be discarded when over it) |
| Wedding | opponent gives you 2 cards **only if** they have more public VP; tied/behind = the card is played with no effect |
| Sabotage | opponent discards half (rounded down) **only if** their public VP >= yours (printed: "equal or more"); fewer VP = no effect |
| Espionage (Spy) | target must be the opponent; if they hold no progress card the card is still spent with no effect |
| Treason (Deserter) | target the opponent; they need a knight |
| Intrigue | an opposing knight next to your roads; none = not playable |
| Resource / Trade Monopoly | each of the "other players" (the single opponent) gives up to 2 resources / 1 commodity |
| Commercial Harbor | one offer to the opponent; they swap a commodity if they have one |
| Taxation (Bishop) | robber must be active; steals from the opponent only (one card each from every player on the hex) |
| Constitution / Printing | VP cards, played at once; no interaction |
| Alchemist, Crane, Engineering, Invention, Irrigation, Medicine, Mining, Road Building, Smithing, Merchant, Merchant Fleet, Diplomacy, Encouragement | no reference to other players, unchanged |
| Event die / progress draws | every player whose cube covers the red die draws, turn order from the roller; unchanged |
| Metropolis | claimed at improvement level 4 and taken only by a strictly higher level; unchanged |

Tests: `tests/ck2p.test.ts` (creation, setup, every card above with one opponent, attack outcomes, hub rules, bot sweeps). Bot sweeps: `scripts/ck2p-sweep.ts`.

**Not sure about / flagged:** (1) the barbarian "both lose a city at 0/0" is harsh with 2 players (the first attack often hits both); we keep it as printed. (2) We did not add a Friendly-Robber-like safety for the opening; the robber only starts after the first attack. (3) 13 VP may be quicker/slower with 2 players than with 3-4; nobody has play-tested the balance beyond bot sweeps.

## 14. Two-player Seafarers + Cities & Knights (house rule)

**Status: house rule**, a combination of two house rules: 2-player C&K (section 13) and 2-player Seafarers (`docs/rules/seafarers.md` section 6). `newGame(seed, [a, b], { scenario, ck: true })` is allowed for the scenarios `CK_LOBBY_SCENARIOS` permits for 3-4 players (Heading for New Shores, The Four Islands, Through the Desert). Fog, Forgotten Tribe, Cloth, Pirate Islands, Wonders and New World stay unavailable with C&K (as at 3-4 players, section 11).

Ruleset = section 11 (combo as for 3-4 players: scenario VP + 2, robber and pirate wait on the barbarian track and enter after the first attack, no dev cards) + section 13 (hand limit 7, +2 per city wall; no Friendly Robber; barbarian strength = all cities of both players; every "other players" progress card as in the section 13 table). Map = the 3-player scenario map. `twoPlayerBase` (game.ts) is false whenever C&K is on or the scenario is not `base`, so the 9-card limit and Friendly Robber exist only in plain 2-player base games.

**Not sure about / flagged:** barbarian "both lose at 0/0" is as harsh as in section 13, and on the larger island maps (more cities spread across islands, ships needed to expand) the 13-16 VP targets are untested for balance beyond bot sweeps.

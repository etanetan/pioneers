# Cities & Knights rules (CN3087, 2025 edition) — as implemented by the engine

Source: official rulebook text extracted from CN3087 (3 rules sheets + 4-page rules/almanac, `docs/rules/src/ck.txt`, pages cited below).
Citations: `[CN3087 p.N 'Heading']`. Each rule has a checklist ID in `CHECKLIST.md` (CK-001 … CK-052) and a named test in
`tests/ck.test.ts` (title starts with the ID). **Implemented in slice 1:** setup, turn structure, commodities/production, event die,
barbarian track/attack, 7 handling; plus the state placeholders (knights, improvements, walls, defender tokens) the rest of the
expansion plugs into. **Not yet implemented:** knights (recruit/promote/activate/move/displace/chase), city improvements &
metropolises, city walls building, merchant, progress cards (decks, draws, all 19 cards), Longest Route with knights, Seafarers
combination, 5-6 players. Cities & Knights stays disabled in the lobby until it is playable end-to-end.

## How a C&K game is started

`newGame(seed, names, { ck: true })` (engine option `ck`; scenario stays `'base'` because the C&K board is the base 19-hex island
with the base spiral number setup). `GameState.ck` holds all C&K state (`CkState`), `null` for every other game. `Player.comm` holds
commodities (`paper`, `cloth`, `coin`); `Player.hand` still holds the 5 resources. Existing base/Seafarers code is untouched unless
`s.ck` is set.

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
| C&K + Seafarers | p.12 combination rules | not implemented (engine only allows `ck` with the base board); `GameOptions.ck` is not exposed in the lobby |
| 5-6 players | not supported yet | 3-4 players like the base engine |

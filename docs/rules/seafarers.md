# Seafarers rules (CN3083, v6.250401) — as implemented by `src/engine`

Citations: `[CN3083 p.N]` = page N of the booklet text in `docs/rules/src/sf.txt` (page N is line `4N+1`). **Engine:** marks our choices/deviations.
Checklist IDs are in `CHECKLIST.md` (section "Seafarers"); the core tests are `tests/seafarers-core.test.ts` (titles start with `SF-001` … `SF-034`),
map invariants are in `tests/seafarers-maps.test.ts`. Scenario-specific rules live in their own documents:

- Forgotten Tribe + Cloth for Catan → [`sf-tribe-cloth.md`](sf-tribe-cloth.md) (SF-035…SF-044)
- The Pirate Islands → [`sf-pirates.md`](sf-pirates.md) (SF-045…SF-052)
- The Wonders of Catan → [`sf-wonders.md`](sf-wonders.md) (SF-053…SF-056)
- New World variant → [`sf-newworld.md`](sf-newworld.md) (SF-057, SF-058)

The base game is documented in [`base.md`](base.md); everything not mentioned here (production, 7s, trading, development cards, Largest Army, distance rule)
works exactly as in the base game.

## 1. Rules common to all scenarios (p.1-3)

### Ships (SF-001 … SF-005)
- "Ships are placed on the empty edges of sea hexes. Ships and roads may not occupy the same coastal edge." [p.2 'Ships'] —
  **Engine:** a ship goes on an edge that borders water (`edgeSea`: a sea hex or the frame) and is empty of ships *and* roads; roads need an edge that borders land (`edgeLand`).
  A coastal edge (land | sea) can therefore take either a road or a ship, never both. A land|land edge never takes a ship; a sea|sea edge never a road. (SF-001)
- Ship cost **1 lumber + 1 wool**, 15 ships per player, 0 VP [p.1 'Ship … 0 VP']. The cost icons are *not* in the extracted text ("BUILDING COST:" on p.2 is followed by icons only);
  1 lumber + 1 wool is the standard Seafarers price and what the engine charges (`COSTS.ship`). Ships never score VP. (SF-002)
- "A new ship must connect to one of your existing ships or buildings (not roads)." [p.2] — **Engine:** `legalShip`: an endpoint of the edge holds your settlement/city, or an edge at that
  endpoint holds your ship. A road ending at the same vertex does *not* connect. (SF-003)
- "Like roads, you may not build a ship past an opponent's building. Also, you may not place any new ships on an edge of the hex occupied by the pirate." [p.2; p.1 'May not be placed adjacent to the pirate'] —
  **Engine:** an endpoint that holds an opponent's building cannot be used as the connection (a line may *end* at it); no ship on any of the 6 edges of the pirate's hex. (SF-004)
- "May not be moved on the turn they are built" [p.1]. **Engine:** `sf.shipsNew` lists ships built or moved this turn (also Road-Building ships); cleared by `endTurn` and when setup ends. (SF-005)

### Starting pieces on the coast (SF-006) [p.3 'Setup 3']
"If you place a starting settlement on the coast, you may place a ship on an adjacent empty sea edge instead of a road."
**Engine:** during setup `placeShip` is accepted instead of `placeRoad` when the edge touches the just-placed settlement and borders water (`edgeSea`: a
sea hex or the frame) and is not an edge of the pirate's hex (`legalSetupShip`). A starting ship counts for connection; it is
*not* "built this turn" for the first turn (bug fixed: `shipsNew` is now reset when setup completes).
- **Which scenarios allow a starting ship:** every scenario offers one on an open sea edge (newShores, fourIslands, fogIslands, desert, tribe, cloth,
  wonders, newWorld). Blocked edges and why:
  - **Fog Islands — fog/undiscovered space:** not an "empty sea edge" — the rule requires a sea edge, and an undiscovered hex space is not known to be
    sea (it may be land, and discovering it is triggered by building *adjacent* to it, CN3083 p.8). `edgeSea` treats fog as not water, so an edge whose
    only neighbour is a fog space (or the frame side of it) takes no starting ship. (Interpretation; the booklet does not spell out fog + setup.)
  - **The pirate's hex:** "you may not place any new ships on an edge of the hex occupied by the pirate" [p.2] — applies to a starting ship too.
  - **The Pirate Islands:** the booklet says "Place your two starting settlements with roads/ships on the main island" [p.16], so a starting ship IS
    allowed — but only where the scenario's ship-line rule accepts it (`piratesShipAllowed`): a *wing* edge (both ends on the main island) always, or as
    the first ship of the line toward the player's beachhead; any other sea edge is refused (the line may not branch or start off-route).
- **UI (X-035):** while free-placing (setup road/ship step, Road Building) with BOTH a road edge and a ship edge legal, the game shows both edge sets at
  once (amber ghosts = road edges, cyan ghosts = ship edges; a coastal edge legal for both follows the selected kind) and a prominent Road | Ship
  chooser above the hand strip ("Place a road or a ship — tap Road or Ship, then an edge"). Tapping a sea-only edge places that ship directly
  (`placeShip`); the small top toggle stays as a fallback. When only one kind is legal there is no chooser and that kind is auto-selected.

### Moving ships (SF-007 … SF-011) [p.2 'Move a Ship']
One ship per Action phase (`sf.shipMoved`), with these restrictions, all implemented in `canMoveShip` / `shipDestOk`:
1. not a ship built/moved this turn;
2. one of its two ends is **open** = not next to one of *your* ships or buildings (an opponent's building at the end does not close it) (SF-008);
3. not part of a continuous line of your ships connecting two of your buildings "even if another player's building is built on that line to interrupt it" — **Engine:** the whole connected set of
   your ships (connectivity ignores opponent buildings) is collected; if it touches ≥2 of your buildings no ship of it may move, even a branch with a free end (SF-009);
4. not from or to an edge of the pirate hex (SF-010);
5. the destination obeys every placement rule *with the old position vacated* (so an edge connected only via the old spot is illegal) (SF-011). Moving is free.

### The pirate (SF-012 … SF-014) [p.2 'Activate the Robber or the Pirate'; p.3 'Knight']
- On a 7 (after discards) or when a Knight is played, you move the robber **or** the pirate. The pirate goes to a different sea hex or to the frame (`movePirate{hex:null}`). It never goes onto land. (SF-012)
- Moving it onto a sea hex: choose a player with a **ship on an edge of that hex** and steal 1 random card; settlements next to the hex are irrelevant; players with empty hands are skipped; if two players qualify you must name one (`victim`). (SF-013)
- Knight: counts toward Largest Army as usual; then robber or pirate. (SF-014) Scenarios override this: Pirate Islands (warships) and Cloth (pirate needs a village route) — see their documents.
- **Engine:** the pirate starts on the sea hex nearest the map centre (the printed maps only show an icon); it is not in play in Wonders. A pirate on a hex blocks new/moved ships there but does not remove ships already on it.

### Gold fields (SF-015, SF-016) [p.2 'Gold Fields']
"Each player with a settlement on a gold field hex that produces this turn receives 1 resource card of their choice. Similarly, a player receives 2 resource cards in any combination for each of their cities on that hex."
- **Engine:** production owes picks (`sf.gold[player]`) and enters `phase 'gold'`; each owed player answers `chooseGold{player, cards}` (any order, not only the current player); then play resumes (`afterGold`). The robber blocks a gold hex like any other.
- Gold is also owed for a second starting settlement next to gold (setup payout) and for a *discovered* gold hex (Fog Islands, 1 pick).
- **Bank shortage (not covered by the booklet):** you pick exactly `min(owed, cards left in the bank)`; with an empty bank nothing is owed. When several players are owed and the bank cannot pay everybody, the **first one to choose takes the cards and the others' debts lapse** — the base rule "several players owed ⇒ nobody gets any" is *not* applied to gold. Ambiguity noted below.

### Longest Route (SF-021, SF-022) [p.2]
"5 continuous roads and/or ships … Roads and ships are only considered part of the same route if they connect to each other at one of your buildings." Example on p.2: building a settlement at the road/ship junction creates the 5-route.
**Engine:** `longestRoadLength` is the base DFS over roads *and* ships; the path may switch between roads and ships only at a vertex holding **your** settlement or city; an opponent's building ends a path. Holder keeps ties; 2 VP. Not used in Cloth for Catan and Pirate Islands (`sf.longestRouteInPlay`).

### Development cards (SF-019, SF-014) [p.3]
- **Road Building:** "2 roads, 2 ships, or 1 road and 1 ship at no cost." **Engine:** `phase 'roadBuilding'` with 2 free pieces of either kind (fewer if no legal spot or pieces remain); returns to the phase it was played in (before the roll or Action phase).

### Objective, setup (SF-018, SF-020) [p.2 'Objective'; p.3 'Setup 3']
- "Reach that goal during your turn to win the game." **Engine:** `checkWin` only looks at the *current* player after every VP-changing action; a player who reaches the goal on someone else's turn wins when their own turn begins (`endTurn` runs `checkWin` for the next player). (SF-020)
- "Place your starting pieces using the method described under 'Variable Setup' in CATAN" → snake order, distance rule, land only; plus the scenario's start-region rule (`sf.startRegions`). Setup placements never earn island bonuses but do record the player's *home* islands (`sf.regions[player]`). (SF-018)

### Ports / harbours (SF-017)
Frames/ports follow each scenario's map. **Engine:** `ScenarioDef.ports = [n2:1, n3:1]`; `placeHarbors` puts them on distinct coastal edges, spread around the coast, never two on the same corner; 2:1 types are distinct resources. Trading uses `tradeRatio` with the harbour's corners (same as base).

## 2. Scenarios 1-4 (basic rules)

Official component lists (hexes, discs, tokens) are in the booklet tables (p.4-11); the engine uses its own maps (see §4) so counts differ.

### 1 Heading for New Shores (p.4-5) — SF-023, SF-024, SF-025
- Setup [p.4]: "Your starting settlements with roads/ships must be placed on the main island" (areas outlined in dark blue are the small islands). → `startRegions: [0]`.
- Additional rule: "Each time you build your first settlement on a small island, you earn an additional 2 VPs … for each of the small islands — it does not matter if other players have already built settlements on that island." → `islandBonus 2`, tracked per player in `sf.regions`; only *settlements built in the Action phase* earn it (not cities, not starting settlements, not the main island). Tokens are modelled as `sf.bonus[player]`.
- Win: **14 VP** on your turn [p.4].
- Variable setup [p.5]: land hexes random, number discs random with "red number discs … not next to each other"; robber on the 12 (3 players) / desert (4 players). **Engine:** robber on the desert (the map has one); 6/8 never adjacent (rejection sampling + swap repair).

### 2 The Four Islands (p.6-7) — SF-026, SF-027, SF-028
- Setup [p.6]: starting settlements "on one island or two different islands. These location(s) are your home islands. The remaining islands are unexplored for you. Each player may have different home and unexplored islands." → no `startRegions`; home islands = regions of the setup settlements (`sf.regions`).
- +2 VP for the first settlement on each unexplored island, per player. Win: **13 VP**.
- Variable setup [p.7]: "Make sure forests and pastures do not get low value number discs (2, 3, 11, and 12)." **Engine:** enforced for lumber/wool on the generated map (together with no adjacent 6/8).
- **Engine:** nothing forces the two starting settlements onto different islands; both may share one (the rule allows "one island or two").

### 3 The Fog Islands (p.8-9) — SF-029, SF-030, SF-031
- Setup [p.8]: fixed map; facedown hexes and facedown number discs are shuffled into two stacks; starting settlements "on one island or two different islands". Win: **12 VP**.
- "When you place a ship or road adjacent to an intersection with an empty hex space, you discover a new location. Take the top hex from the facedown stack and place it face up in the empty space. If it is a land hex, take a random number disc from the facedown pile … Take 1 resource card of the type produced by that hex. If the new hex is a sea hex, do not place a number disc and do not take a resource." [p.8]
- **Engine:** `discover()` runs after every ship/road (also moved ships and Road-Building pieces): it reveals **every** fog hex touching either end of the new edge (see ambiguity A3), popping the hex stack and the number stack; land → disc + 1 card of that terrain from the bank (if the bank has it); gold → 1 gold pick; sea → nothing (region −1, no disc). The revealed land joins the nearest island's region (no island bonus in this scenario).
- Hidden information: `GameState.sf.fog` (stacks) never leaves the server; `viewFor` replaces it with empty stacks and `fogLeft`; undiscovered hexes show `terrain:'fog'`, no number.
- Variable setup [p.9] allows adjacent red numbers on the fog map; **Engine** keeps 6/8 non-adjacent on the *fixed* hexes anyway; discs revealed from the fog stack are not constrained (see A4).

### 4 Through the Desert (p.10-11) — SF-032, SF-033, SF-034
- Setup [p.10]: the desert splits the largest island into a small land strip and the main island; "Your starting settlements … must be placed on the main island. The small islands … and the small land strip are unexplored regions." → `startRegions: [0]`; strip = region 1, small islands = regions 2, 3.
- +2 VP for the first settlement in each unexplored region (per player, strip included). Win: **14 VP**.
- Variable setup [p.11]: 3 desert hexes fixed; "do not place red number discs on adjacent hexes. Do not place red number discs on gold fields." **Engine:** both enforced for every scenario that has gold (not only Desert).
- Number discs [p.10-11 component table: 22 discs for the 22 non-desert land hexes]: every producing hex of this scenario, **including the land strip beyond the desert**, carries a disc; deserts and sea none. (X-027: the strip was wrongly encoded as numberless `a` cells, so its pasture/gold/field hexes had no token. Fixed: strip cells are now `1` = numbered region 1; `tests/sf-tokens.test.ts`.) Our map is original (17+3 land, 4 deserts), so the disc pool is the engine's cycle over all producing hexes, not the official 22 multiset. Numberless `a-i` cells remain only for Forgotten Tribe ("settle only on hexes with a disc").
- **Engine:** desert hexes belong to region 0, but a vertex's region is that of its adjacent *non-desert* land (`vertexRegion`), so the strip (touching only deserts) is its own region and no settlement-region ambiguity arises.

### 5-8 and New World
Forgotten Tribe (p.12-13), Cloth for Catan (p.14-15), Pirate Islands (p.16-17), Wonders of Catan (p.18-19): see the linked documents. New World (p.20): see [`sf-newworld.md`](sf-newworld.md) (SF-057, SF-058).

## 3. Test map

| IDs | Topic | Test titles (tests/seafarers-core.test.ts) |
|---|---|---|
| SF-001…005 | ships: placement, cost/limit, connection, opponents/pirate, not on the turn built | `Ships: placing` |
| SF-006 | ship in setup | `Setup with ships` |
| SF-007…011 | move a ship | `Moving ships` |
| SF-012…014 | pirate, Knight | `The pirate` |
| SF-015, 016 | gold, bank shortage | `Gold fields` |
| SF-017…020 | ports, start regions, Road Building, goals on your turn | `Harbours, starting settlements, Road Building, goals` |
| SF-021, 022 | Longest Route with ships | `Longest Route with ships` |
| SF-023…025 | Heading for New Shores | `Scenario 1` |
| SF-026…028 | The Four Islands | `Scenario 2` |
| SF-029…031 | The Fog Islands | `Scenario 3` |
| SF-032…034 | Through the Desert | `Scenario 4` |

`tests/seafarers-maps.test.ts` additionally checks, for all 9 scenarios × 50 seeds: geometry consistency (Euler characteristic, edge↔vertex↔hex links, edges border 1 or 2 hexes), island regions (different regions never touch except through a desert; each region is connected), 6/8 non-adjacency and no red gold, harbour placement/counts, legal robber/pirate start, that every player can place all starting settlements, same layout for 3 and 4 players, and random fuzz playthroughs (`scripts/fuzzsf.ts`) with resource conservation.

## 4. Maps — IMPORTANT

**The official fixed maps are artwork (hex layouts, frame pieces, port positions, VP/pirate icons) and are *not* present in the extracted booklet text.** Only the component tables, setup prose and rule text survived extraction.
Therefore the **8 scenario maps in `src/engine/scenarios.ts` are ORIGINAL layouts**, designed to realise each scenario's prose (islands, regions, villages, fog spaces, strip beyond the desert …) with roughly comparable sizes.
They are *not* copies of the printed maps. Consequences:
- The **same map is used for 3 and 4 players** (the booklet has separate 3-/4-player maps and component lists).
- Terrain, number discs and ports are placed with each scenario's **Variable Setup** rules (random terrain mix from the scenario weights, random discs with the stated restrictions, ports on coastal edges spread around the coast), never as the printed Fixed Setup.
- Hex counts per terrain follow weights, not the official tables; the 2:1/3:1 counts are 5+4 (New Shores, Four Islands, Fog), 5+3 (Desert), 5+4 (cloth, wonders), 5+3 (pirates), 0 ports (Tribe: ports lie on sea edges as tokens).

### Deviations from the booklet (summary)
| # | Deviation | Why |
|---|---|---|
| D1 | Original map layouts, one map for 3 and 4 players | official maps are artwork |
| D2 | Port counts per scenario fixed to one number (e.g. 4×3:1 for 3 and 4 players) | single map; the booklet differs by player count |
| D3 | Fog: all adjacent fog hexes are revealed by one piece | rule text ambiguous (A3) |
| D4 | Gold with a short bank: first picker takes the rest, others' debts lapse | booklet silent (A1) |
| D5 | Forgotten Tribe port tokens that cannot be placed next to a coastal settlement are not "forgotten": the captured port stays in `sf.ports` and is usable as soon as the owner has a coastal building (see `sf-tribe-cloth.md`) | no board position to hold a taken-but-unplaced token |
| D6 | Island regions are computed per map (`Hex.region`): 0 = main island; deserts are region 0 | needed for "first settlement on each island" |
| D7 | Robber starts on the desert if the map has one, else on a 12 disc, else any land hex | printed start positions are artwork |
| D8 | Pirate starts on the sea hex nearest the centre | printed start positions are artwork |
| D9 | No adjacent 6/8 on the fixed hexes of the Fog map and no red gold anywhere (the booklet allows adjacent reds in the Fog variable setup) | consistency; stricter than the booklet |
| D10 | A starting settlement adjacent to gold pays a gold pick in the second setup round | consequence of the base payout rule |

### Ambiguities
- **A1 Gold shortage:** the booklet says nothing; the base rule for several players owed cannot be applied because picks are chosen sequentially. Chosen: min(owed, bank) and first come first served.
- **A2 Ship cost:** icons missing from the text; 1 lumber + 1 wool assumed.
- **A3 Fog discovery count:** "When you place a ship or road adjacent to an intersection with an empty hex space, you discover a new location" can mean one hex per placement or one per adjacent empty space. Engine: every empty (fog) space touching either end of the placed piece.
- **A4 Fog numbers/gold:** discs from the fog stack are drawn at random, so a revealed gold field may carry a 6/8 and revealed reds may touch (the official Fog setup allows adjacent reds; red gold is only forbidden for the Desert map).
- **A5 Open end:** an end next to an *opponent's* building counts as open (the booklet defines open as "not next to one of your ships or buildings").
- **A6 Home islands (Four Islands):** the booklet says "one island or two"; the engine does not enforce distinct islands.
- **A7 Island bonus on islands reached through a discovered/joined region:** regions of discovered fog land are assigned from adjacent land; no bonus exists in the Fog scenario anyway.
- **A8 New World layout:** "Gather the hexes listed and randomly place them face up within the frame. Players may take this opportunity to agree to shift the setup of the hexes" — the booklet expects the players to arrange the hexes by hand. Engine: the seed generates the random placement (3-5 islands of 3-9 hexes on the 42-space Seafarers frame, 23 land + 19 sea); players shifting hexes by hand is not modelled. See `sf-newworld.md`.
- **A9 New World ports "at least one edge away":** read as: a new port's two corners are neither a corner of another port nor adjacent to one (the same rule `placeHarbors` uses on the fixed maps). The looser reading (only "not the same edge / not sharing a corner") is not used.

## 5. Engine bugs found while testing (fixed)
- `finishSetupPiece` (game.ts): ships placed during setup stayed in `sf.shipsNew`, so the first player could not move their starting ship on turn 1 → cleared when setup completes.
- `buildScenarioBoard` (scenarios.ts): the number-disc loop gave up after 4000 random attempts and then *accepted adjacent 6/8* (≈15 % of Four Islands boards) and ignored village discs / red gold on Cloth villages (≈20-25 % of Cloth boards) → rejection sampling now stops after 1500 tries and a swap-repair pass fixes all violations (adjacent reds, red gold, low numbers on forest/pasture, village discs).

## 6. Two-player Seafarers (house rule)

**Status: house rule.** The Seafarers booklets (CN3083) print scenarios for 3-4 players (5-6 via the extension) and say nothing about 2 players. Ethan asked for it, so `newGame(seed, [a, b], { scenario })` is allowed for every implemented scenario. We chose the smallest change: **play each scenario exactly as printed for 3 players** and do not carry over the base-game 2-player quirks (`docs/rules/2p.md`).

| Topic | 2-player Seafarers |
|---|---|
| Map | the 3-player map, islands, harbours, number tokens and token pools (`scenarioDef(id, 2)` = the 3-4 player definition). Nothing in the engine is per-colour, so there are no "unused player" pieces |
| Setup | standard snake order (A, B, B, A; Cloth for Catan's third round A, B, B, A, A, B), start regions, resources for the last setup settlement, Pirate Islands pre-placed settlement + ship per player |
| Victory target | the scenario's printed target (New Shores 14, Four Islands 13, Fog Islands 12, Through the Desert 14, Forgotten Tribe 13, Cloth for Catan 14, Pirate Islands 12, Wonders 10, New World 12 - as in `SCENARIOS[id].vp`) |
| Hand limit on a 7 | **7 cards** (not the base-2p 9) |
| Friendly Robber | **off** (scenario games: robber/pirate as printed) |
| Pirate / robber / gold / fog / ships / island bonus | as printed |
| Pirate Islands dev deck | VP cards removed, as for 3 players (the 4-player replacement by Knights is not used) |
| Pirate Islands fortresses | 2 of the 4 pirate islands get a fortress (random), as 3 players leave one island empty |

Rules that mention other players, with exactly one opponent: pirate / robber steals (one victim, or none if no card/ship there); gold shortage (A1: first come first served); Cloth for Catan's village race and 5-empty-villages ending, Wonders (the first to build all 5 levels and "no opponent has a higher wonder level"), Forgotten Tribe tokens, the Pirate Islands fleet (hits whoever owns a building/ship on the stopped hex) all reference "any/each player" and work with one. Longest Route / Largest Army: unchanged (holder keeps ties).

Lobby: 2 seats + bots clamp to 1 bot; the scenario list is not restricted for 2 players; the VP target shown is the scenario's. Tests: `tests/two-player.test.ts` (2P-SF-*). Bot sweeps: `scripts/sf2p-sweep.ts [games] [scenario...]` (every scenario x smart/greedy/random/mixed, plus C&K where allowed).

**Not sure about / flagged:** (1) 2 players share the same board as 3, so each player has more room and fewer opponents to race for island bonuses - balance is untested beyond bot sweeps; (2) 14 VP in New Shores/Through the Desert may play long with 2 players; (3) Pirate Islands: with one opponent less, pirate raids hit only the two owners - fine, but the random fortress assignment leaves two islands unclaimed.

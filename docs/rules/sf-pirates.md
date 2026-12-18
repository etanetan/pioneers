# Seafarers — The Pirate Islands (`pirates`), CN3083 p.16-17

Code: `src/engine/sf/pirates.ts` (+ small hooks in `game.ts`). Tests: `tests/seafarers-pirates.test.ts` (SF-045..SF-052).
State: `s.sf.pirates = { track, pos, fortresses[], beachheads[], warships[], lastDice, lastAttack }`.

## Map (original design — the booklet artwork is not in the text)
8x7 map, odd-r (see `scenarios.ts`): main island = region 0 (4 columns, east); pirate islands = regions 1-4 (two hexes each, far west, rows 0/2/4/6).
Pirate-island hexes are numbered (the booklet has 6 number-less hexes; we have none — captured fortresses/beachheads must be able to produce).
* **Track**: closed loop of 14 sea hexes in columns 2-3 (rows 0..6 down column 3, back up column 2). `pos` indexes it; start `pos = 0`.
  It touches both the main island's west coast and the pirate islands' east coasts, so everybody can be raided.
* **Fortress** = top corner of the island's east hex; **beachhead** = its SE corner; they are 2 coast edges apart (bh – mid – fortress).
  The fortress is *not* in `s.buildings` until captured (no production, no VP, nobody may settle on it or next to it).
* Fortress colours are assigned to the 4 islands at random in `newGame` (3 players: the 4th island stays empty).
* **Pre-placed** per player (random player order, spread north→south on the west coast of the main island): 1 settlement + 1 ship. The ship is the first piece of the line (heads toward the player's beachhead). Then normal setup places 2 more settlements+roads (main island only, `startRegions=[0]`, resources for the 2nd round) → 3 settlements each.
* Dev deck: 3p remove Victory Point cards; 4p VP cards are replaced by Knights (19 Knights). No robber (`s.robber=-1`), no Longest Route / Largest Army, `pirateInPlay=false` (the Seafarers pirate piece is unused; `movePirate` is rejected).

## Rules as implemented
| Topic | Implementation |
|---|---|
| Fleet move (SF-047) | In `roll`, after the dice and BEFORE production / the 7: `pos += min(d1,d2)` (doubles: both dice equal, so "either die" = same). `lastDice` stores the roll. When all fortresses are captured the fleet is removed (`track = []`; later rolls skip all of this). |
| Attack (SF-048) | Every player with ≥1 building (settlement/city, incl. beachhead/captured fortress) on a vertex of the fleet's hex is attacked once, in turn order starting with the roller. Strength = the die used (`min`). Your strength = your warships. Pirate stronger: discard 1 random card + 1 per city **you own** (not just adjacent ones), capped by hand size, cards go to the bank. You stronger: you take 1 card of your choice → implemented with the existing **gold** mechanism (`phase='gold'`, `chooseGold{player,cards}`); skipped if the bank is empty. Tie: nothing. On a 7 the gold phase comes first, then discards/steal (`afterGold` = discard/robber). |
| 7 (SF-049) | Normal discards, then `moveRobber{hex:<any>, victim}` (hex is ignored): the roller steals 1 random card from `victim` (must have cards; optional only when nobody has cards, auto when exactly one candidate). |
| Ship line (SF-050) | See below. |
| Warships (SF-051) | `playKnight` (4p: former VP cards are Knights, so also `playKnight`) converts the non-warship ship of the line closest to the line's start into a warship (`pirates.warships`: edge ids); card is consumed (not returned to the deck, `knightsPlayed` unchanged). Warships cannot be moved (existing `canMoveShip`). Allowed before the roll or in the Action phase; **not limited to one dev card per turn** (parent decision; the text says "reveal"), and does not block playing another dev card. A Knight bought this turn cannot be played this turn. Error (card kept) when the line has no normal ship. |
| Fortress attack (SF-052) | In `endTurn`, if the player's line is complete (tip = own fortress vertex): roll 1 die (`randInt`), strength = die. warships > die: remove one lair (`lairs--`); < die: remove the 2 ships nearest the fortress (fewer if the line is shorter); = die: remove 1. Removed ships may be warships. Result in `pirates.lastAttack`. The attack is **compulsory** (not an action); the turn then ends anyway. At 0 lairs: `captured=true` and `buildings[fortress] = settlement of the attacker` (counts toward VP, produces, can be upgraded; the 5-settlement limit is not checked at capture). |
| Win (SF-045) | `checkWin`: ≥ vpTarget (10) VP **and** own fortress captured, checked after builds, at the start of your turn and right after a fortress capture. |

## Ship line (SF-050) — exact definition
* *Wing ships*: both ends touch the main island (region 0) — always legal ("other routes around the main island").
* All other ships of a player form **the line**. It must be a single simple path (no branching, no gap) that
  1. starts at a vertex touching the main island where the player has a building (or a wing ship),
  2. is a **shortest path** to the player's beachhead and then a shortest path from there to the fortress. Implemented as a potential: each new ship must lower the remaining length (via beachhead, then fortress) by exactly 1. Shortest paths are computed over free sea edges, avoiding foreign ships/buildings; the beachhead is approached avoiding the beachhead→fortress leg so the line is a simple path.
  3. only the line's tip can be extended; once the fortress is captured no further line ships may be built.
* Only the owner can settle the beachhead (and only once a ship of theirs touches it, i.e. the normal "needs a connection" rule); every other pirate-island vertex is closed to settling; the fortress and its neighbours are closed until captured (`piratesBlockedVertex`).
* `moveShip` also goes through these checks (moving the tip ship is fine, a warship is never movable).
* Ambiguities: the start of the line may be a wing-connected vertex rather than the building itself; blockers (opponent ships/buildings) change the shortest path dynamically — only the *next* ship is validated, so earlier ships are never retroactively illegal.

## Action API for bots (no new action types)
Setup: `placeSettlement{vertex}` + `placeRoad{edge}` or, on the coast, `placeShip{edge}` (the booklet allows "roads/ships"; the ship-line rule
`piratesShipAllowed` decides: wing edges always, a line start only toward the beachhead). Roll: `roll`. Then, as phases come up:
* `gold`: `chooseGold{player,cards}` (raid prize and normal gold; `goldDue`).
* `discard`: `discard{player,cards}`. `robber` (after a 7): `moveRobber{hex:0, victim}` — legal victims = other players with cards.
* `main`: `placeSettlement` (incl. own beachhead), `buildCity`, `placeRoad`, `placeShip{edge}` (legal iff `legalShip`), `moveShip`, `buyDev`, `playKnight`, trades, `endTurn`.
  `endTurn` additionally triggers the fortress attack when the line reaches the fortress — a bot that does not want to risk it should not extend the tip onto the fortress vertex yet.
Helpers exported from `sf/pirates.ts`: `piratesLine(s,p)` (ordered `{edges, verts}`, tip = last vert), `piratesWarshipCount(s,p)`.
Note a warship strength of `k` beats the fleet's die `< k` (so ≥ 7 is unbeatable... the die is ≤ 6, so 7 warships always win); 0 warships always lose at the fortress.

## Open points
* Exact booklet map/positions of fortresses, beachheads and the track are not in the text (designed here).
* "Remove the 2 ships closest to the fortress": removed ships could be warships; we do not protect them.
* Hand-size/robber-less 7 on the very first roll uses the standard discard rule.

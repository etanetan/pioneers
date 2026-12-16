# New World variant (CN3083 p.20) — SF-057, SF-058

Engine: `src/engine/scenarios.ts` (`newWorld`, `newWorldMap`), `src/engine/game.ts` (`legalPortEdges`, `portsPlayer`, phase `ports`, action `placePort`,
`SF_CFG.newWorld`, `NEW_WORLD_PORTS`). Tests: `tests/seafarers-newworld.test.ts` (+ the generic map invariants for the map id `newWorld` in
`tests/seafarers-maps.test.ts`). UI: port placement in `GameView`/`Board` (glowing ⚓ coastal edges, phase prompt, `hud-ports` chip).

## Rules text (extracted, p.20)

- **Setup 1:** "Gather the hexes listed and randomly place them face up within the frame. Players may take this opportunity to agree to shift the setup of the hexes if they would like to change the number or size of islands."
- **Setup 2:** "Gather the number discs listed and randomly place them on the land hexes. If 2 red number discs end up on adjacent hexes, swap one of them with an adjacent black number hex so that all the red number discs are separated."
- **Setup 3:** "Players then take turns placing a random port face up on the board. Place the port tokens on edges between a land and sea hex or between a land hex and a frame piece. Place the robber and pirate on the indicated locations. When placing a port token, stay at least one edge away from all other port tokens."
- **Home islands:** "Your starting settlements with roads/ships may be placed on one island or two different islands. These location(s) are your home islands. The remaining islands are unexplored for you. Each player may have different home and unexplored islands."
- **Additional rules:** "Each time you build your first settlement on an unexplored island, you earn 1 additional VP. Take 1 VP token and place it under the settlement when you build it. It is possible to receive 1 VP for each unexplored island—it does not matter if other players have already built settlements on that island."
- **Winning:** "If you have 12 or more VPs at any point during your turn, the game ends and you are the winner!"
- **Further setup options:** "You may freely change the number and type of hexes used to create the map. Gold fields should not receive red number discs."

## Engine decisions

- **Components:** the New World component table is not in the extracted text. The Seafarers box table on the same page (19 sea, 5 hills, 5 forests, 5 pastures, 4 fields,
  4 gold fields = 42 hexes; 23 number discs: 1×2, 3×3, 3×4, 3×5, 2×6, 2×8, 3×9, 3×10, 2×11, 1×12; 5× 2:1 + 5× 3:1 ports) is used, giving **23 land + 19 sea hexes**.
  There is no mountain and no desert hex in this pool (gold fields cover ore). (SF-057 test 2)
- **Random map:** `newWorldMap(rng)` builds a 7×6 frame (42 spaces) and grows **3-5 islands of 3-9 hexes** from random seeds, one hex at a time, so hexes of different
  islands never touch; regions 0..4 are the islands. The layout is random per seed (`MAP-SHAPE` in `seafarers-maps.test.ts` checks that). (SF-057 test 2)
- **Numbers:** the 23 discs are shuffled onto all 23 land hexes; adjacent 6/8 are swapped out by rejection sampling + swap repair; gold never carries a red disc. (SF-057 test 2)
- **Robber / pirate:** no desert, so the robber starts on the 12 disc (the booklet's start icons are artwork); the pirate starts on the sea hex nearest the centre. Both are in play.
- **Ports phase (`phase: 'ports'`):** before setup, the 10 port tiles (one 2:1 per resource + five 3:1) are shuffled (`sf.portPool`) and placed **one per turn in turn
  order starting with the first player** (`portsPlayer(s) = (first + portTurn) % players`), drawn from the front of the pool (`placePort { edge }`).
  Legal edges (`legalPortEdges`): coastal (land | sea or land | frame), no port already there, and the edge's corners are neither corners of nor adjacent to corners of an
  existing port ("at least one edge away", ambiguity A9). After the 10th port the game enters normal setup with the first player. (SF-058 tests 4, 5)
- **Home islands / bonus:** the existing `islandBonus` mechanism is reused: setup settlements record their regions in `sf.regions[p]` without VP; the first *later*
  settlement a player builds in a region not yet in `sf.regions[p]` gives **+1 VP** (`sf.bonus[p]`, `islandBonus: 1`). Per player, so another player's settlement on the
  same island does not block the bonus; a second settlement on the same island gives nothing. (SF-058 test 3)
- **Victory:** `SCENARIOS.newWorld.vp = 12` -> `vpTarget` 12; the normal win check (`totalVP >= vpTarget` on your turn, incl. at the start of your turn after others' VP gains) decides. (SF-057 test 1)
- **Bots:** `legalActions` exposes `placePort` during the ports phase; `choosePort` (bots/index.ts) picks the legal edge with the highest pip sum at either corner
  (random level picks at random). `autoMove` picks a random legal port edge (timer expiry / fuzz). (SF-057 test 6, 7)

## Deviations / ambiguities

| # | Point | Choice |
|---|---|---|
| A8 | Players may rearrange the hexes by hand before numbers/ports | not modelled: the seed decides the random layout |
| A9 | "at least one edge away from all other port tokens" | corners of a new port may not be a corner of, nor adjacent to a corner of, another port |
| — | Hex/disc/port pool (table not extracted) | Seafarers box table: 23 land (5/5/5/4/4 incl. gold), 19 sea, 23 discs, 5× 2:1 + 5× 3:1 ports |
| — | Robber start (no desert) | starts on the 12 disc |
| — | Who starts placing ports | the first player (dice-roll winner / host order), clockwise |
| — | "Further setup options" (free hex changes) | not exposed as an option; map is generated |

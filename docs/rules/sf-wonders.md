# Seafarers: The Wonders of Catan (CN3083 p.18-19) — implementation notes

Code: `src/engine/sf/wonders.ts` (hooks called from `game.ts`). Tests: `tests/seafarers-wonders.test.ts` (SF-053..056).

## Action API (for bots/UI)
- `{type:'claimWonder', wonder}` — main phase, current player. Takes the tile **for free** if the player owns no wonder, the tile is unowned and `wonderRequirement(s,p,w) === null`.
- `{type:'buildWonderLevel'}` — main phase. Pays `WONDER_COST[wonder]` (5 cards, to the bank) and raises the player's wonder level by 1 (max 4). May be repeated any number of times per turn. Calls `checkWin`.
- State: `s.sf.wonders.tiles[{id, owner, level}]`, markers `bridgeMarkers/wallMarkers/xMarkers` (vertex ids). Helpers exported from `sf/wonders.ts`: `wonderRequirement`, `wonderOf`, `wonderLevel`, `WONDER_COST`, `WONDER_LEVELS`.

## Rules implemented
- Requirements (checked at claim time only): bridge = own building (settlement or city) on a Great Bridge marker; wall = same for Great Wall; theater = 2 cities; castle = 1 city and total VP >= 6 (incl. hidden VP cards); monument = a city on a harbor vertex AND `longestRoadLength >= 5` (roads+ships).
- One wonder per player; a claimed tile is closed to everyone else.
- Win (checked after each action of the current player): own wonder level 4, or total VP >= vpTarget (10) with level >= 1 and strictly higher than every other player's level.
- Setup: markers (2 bridge, 2 wall, one X on a land vertex adjacent to each bridge marker) are on large-island (region 0) vertices, placed deterministically by the game rng, at distance >= 2 from each other. Start settlements are limited to region 0 and not on any marker/X vertex (`sf.noStartVertices`). Pirate not in play. First settlement on each small island = +1 VP (`islandBonus`; setup placements earn none, existing engine behaviour).

## Decisions / assumptions
- **Costs are an assumption** (icons are missing from the extracted text): every level costs 5 cards: bridge 2 brick+2 lumber+1 ore; wall 2 brick+2 ore+1 grain; theater 2 wool+2 grain+1 lumber; castle 2 ore+2 grain+1 wool; monument 1 of each. Change `WONDER_COST` to adjust.
- Claim and payment are two actions (claim free, pay per level) — the rules' "pay the cost to start" equals the level-1 payment.
- Requirement is only needed to claim; losing the requirement later (e.g. VP drop) does not revoke a claim. A claim is not undone and not forced to be built.
- Marker positions are an original design, not the printed map; X marker count is 1 per bridge marker (the text does not fix a number).
- A player needs the 10 VP win to be "during your turn"; VP changes on others' turns are resolved at the start of the player's turn (`endTurn` calls `checkWin`), consistent with other scenarios.

## Out of scope
- **SF-057 / SF-058 (New World variant)**: not required by the roadmap; would need a new ScenarioId, random island building and a lobby entry. Not implemented; rows stay unticked.

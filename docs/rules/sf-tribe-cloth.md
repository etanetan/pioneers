# Forgotten Tribe + Cloth for Catan — decisions & ambiguities

Rules source: CN3083 p.12-15 (`docs/rules/src/sf.txt`). Checklist rows SF-035 … SF-044. Tests: `tests/seafarers-tribe-cloth.test.ts`.
Code: `initTribe`/`takeToken` in `src/engine/game.ts`, everything cloth in `src/engine/sf/cloth.ts`.

## The Forgotten Tribe (SF-035..038)
- 18 tokens: 8 VP, 4 face-down dev cards (popped off `devDeck`, so the deck is 21 cards at start), 6 ports (5×2:1 + 1×3:1), each on its own sea edge next to a small island. Preference order: open-water edges that never share a corner; then any open-water edge; then the small islands' own coastal edges (only needed on cramped maps). Edges touching the starting pirate hex are never used (ships may not be built there). Placement is randomised, not the booklet artwork.
- First ship (built **or moved**, also setup ships) onto the edge takes the token. VP token = +1 `sf.bonus`; dev token goes to `newDev` ("as if bought this turn": playable next turn, a VP card counts for the win at once).
- Ports: **simplification** — the booklet places the taken port next to one of your coastal settlements with ≥1 edge between ports. We record `{player,type}` in `sf.ports`; it is usable whenever the player owns at least one coastal building (`tradeRatio`). No port-placement UI/edge spacing; "set it in front of you until valid" ≙ unusable until a coastal building exists.
- Settlements only on vertices touching a numbered hex; robber (7 or Knight) only onto numbered hexes (so never the desert). 13 VP wins during your turn.

## Cloth for Catan (SF-039..044)
- 8 village hexes (map letters W–Z, small-island regions 2–5), 5 cloth each + 10 supply = 50 tokens (invariant tested).
- **Route** = chain of the player's own roads/ships starting at one of their buildings; opponent buildings end a chain. A village is reached when the chain touches any vertex of the village hex. Establishing trade happens after every placement/ship move (`afterPiece`), including setup ships. Trade is remembered in `villages[i].traders` and never lost. If the village is already empty, trade is established but nothing is taken.
- Production: each trader gets 1 cloth from the village; if the village runs short, the missing ones come from the general supply (literal reading of p.15; tokens are given trader by trader in seat order of establishment, so a short village gives to the earliest traders first, then supply). Zero cloth at the village → no production and no supply draw.
- VP: `floor(held/2)`, included in `publicVP` (so it is public). 14 VP checked after every action, after production on your roll and after a cloth steal.
- **Closed routes** (`clothShipClosed`): a ship is immovable if it lies on a path between one of the owner's buildings and a village vertex (detected as: removing the edge leaves a building on one side and a village vertex on the other; edges on a cycle use the whole component). Branches that merely extend a route may still be moved; a branch whose far end also touches a village hex counts as a route itself (closed).
- Pirate: moving it needs a live village route (`clothPirateAllowed`). With `cloth:true` the thief takes a cloth token instead of a card from a victim who has a ship on the new hex and ≥1 cloth. A player without a route must use the robber on a 7 (Knight card still moves the robber only).
- No settlements on regions 2–5 (setup or later); robber never enters them. Longest Route is off (`longestRouteInPlay=false`); Largest Army remains.
- Setup: 3 rounds (forward, back, forward); only round 3 pays starting resources.
- End: at the **end of the turn** (inside `endTurn`, after dev cards ripen) if ≥5 villages have 0 cloth, most total VP (including hidden VP cards) wins; tie → most cloth; still tied → lowest seat (our choice; booklet is silent).
- Map note: on the designed cloth map the large islands are one sea hex from the villages, so shortest routes are a single ship.

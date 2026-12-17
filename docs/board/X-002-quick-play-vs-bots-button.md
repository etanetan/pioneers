# X-002 No one-tap "Play vs bots" path for a first-time player
- type: enhancement
- priority: P1
- area: lobby
- status: done (HASH)
## What's wrong / what to improve
Landing -> first move currently needs: type name, Continue, (page scrolls) pick Bots (default is 0 bots with 4 players, so a lone newcomer who just hits "Create game" lands in a lobby that can never start), pick bot level, Create game, scroll ~1300px, Start game, then setup. Counted on a phone: about 7 taps + 2 scrolls and a 4-5 screen form; well over 30 s for a newcomer. Defaults (4 players, 0 bots) are the worst possible default for someone alone.
## Steps to reproduce (or where to look)
1. Fresh browser, phone 390x844, open `/`, Play as guest, Continue.
2. Count interactions to reach the first "Place your settlement" prompt.
## Expected
A prominent `Play vs bots` button right under the name field / at the top of the New game card that creates a 4-player base game with 3 smart (or greedy) bots, auto-starts, and goes straight to the setup prompt. Optionally prefill a random guest name so typing is not required. Keep the full form below as "Custom game".
## Suggested fix (files/functions if you know them; small and specific)
`src/components/Home.tsx` (`create`, ~line 29 posts `/api/rooms`): add `quick()` that POSTs `{scenario:'base',maxPlayers:4,bots:3,botLevel:'smart',vpTarget:10}` then `send({t:'start'})` (or add an optional `autoStart` flag in room creation in `server/room-service.ts`) and `router.push('/room/CODE')`. At minimum change the default bots to 3 when the user has no friends invited.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (flow measured by hand; see X-001 for the lobby)

## Resolution
- `src/components/Home.tsx`: new `Play vs bots` button (`data-testid=play-vs-bots`) at the top of the New game card. `quick()` POSTs `/api/rooms` `{base, 4 players, 3 smart bots, 10 VP, no timer, private}`, then `{t:'start'}`, then routes to `/room/CODE` -> "Place your settlement". Full form kept below under "Custom game". Custom form default bots changed 0 -> 3 (4 players), so a plain Create game is startable alone.
- Verified in a real browser (phone 390x844, local dev, fresh guest): one tap on Play vs bots reached "Place your settlement"; no horizontal scroll at 390 and 1280. Shots: `shots/X-002-after-home-{390,320,1280}.png`, `X-002-after-room-390.png`.
- Not done: random guest name prefill. Pre-existing (not from this change): at 320 px the Players/Bots `.seg` rows overflow (scrollWidth 352); left for a separate item.

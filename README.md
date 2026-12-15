# Pioneers

Original multiplayer island-settling game (working name). Base-game rules, hot-seat for 3-4 players. No third-party game assets.

## Run
    npm install
    npm run dev        # http://localhost:3000
    npm test           # vitest engine tests
    npm run typecheck

## Layout
- `src/engine/` pure, seeded, deterministic engine. `apply(state, action) -> {ok,state} | {ok:false,error}`. Never mutates input. State is plain JSON.
- `src/components/` SVG board + hot-seat UI.
- `tests/` engine tests.

## Rules notes
- Trades with players are atomic in the engine (UI asks the other player to confirm). Real multiplayer will need propose/accept.
- Longest Road tie: holder keeps; if holder is overtaken by a tie of others, it goes unclaimed.

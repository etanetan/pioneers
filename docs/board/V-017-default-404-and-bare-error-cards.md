# V-017 Unbranded black 404 and bare error cards for missing/ended games
- type: visual
- priority: P3
- area: other
- status: todo
## What's wrong / what to improve
Unknown URLs (`/anything`, also on prod) show Next's default black page with white system-font text, unlike the rest of the cream/blue UI. `/room/BADCODE` shows a card pinned to the top with a small underlined 'Home' link (40px tall, no button style) and no logo; `/join/BAD`, `/replay/BAD` are similar.
## Steps to reproduce (or where to look)
Open `/zzz` and `/room/ZZZZZZ` at 320x568 (prod too).
## Expected
Branded not-found page with logo and an orange Home button; error cards centered like the home panel.
## Suggested fix (files/functions if you know them; small and specific)
Add `src/app/not-found.tsx` using the `.home .panel` styles; in room page/join/replay replace `<a>Home</a>` with the `.cta` button.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-017-default-404-320.png, V-017-room-gone-320.png.

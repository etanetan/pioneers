# V-007 Player names unreadable in the phone player strip (e.g. "Ada (…", "V…" in C&K)
- type: ux
- priority: P2
- area: mobile
- status: todo
## What's wrong / what to improve
With 4 players at 390px the names are cut to 'Ada (…' / 'Bram …' because every bot carries the ' (bot)' suffix in the same ellipsized label; in C&K the panel is only ~93px wide and the name column is 16px, so you see 'V…', 'A…', 'B…', 'C…' only. With similar names you cannot tell opponents apart when choosing a robber victim or trade partner.
## Steps to reproduce (or where to look)
390x844 base game with 3 smart bots; C&K room at 390.
## Expected
Distinct, readable names; bot-ness shown by a small icon, not by eating the name.
## Suggested fix (files/functions if you know them; small and specific)
Player panel render in GameView.tsx (`.pp .pn`) and the `(max-width: 480px)` block at the end of globals.css. Drop the ' (bot)' text on <=480px (show a 🤖 badge or tint), let the name use 2 lines / font-size 11px, and in C&K stop stacking the stats vertically so the name keeps the row width.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-007-ck-names-truncated-390.png (2x zoom).

# V-019 Log & chat: player names tinted with their colour have poor contrast on cream (orange 1.9:1)
- type: visual
- priority: P3
- area: other
- status: todo
## What's wrong / what to improve
In the Log & chat panel names are coloured with the player colour on the cream panel (#f7f1e1): orange Bram 1.90:1, green Cleo 2.69:1, blue Ada 3.01:1, red 3.75:1 (computed WCAG ratio). Main HUD text passes (no sub-4.5 text outside the log).
## Steps to reproduce (or where to look)
Open Log & chat (💬) in any game with 3+ players; run contrast on the coloured name spans.
## Expected
Names >= 4.5:1: darken the tint for text or use a coloured dot + dark name.
## Suggested fix (files/functions if you know them; small and specific)
Where the log renders `<b style={{color}}>` in GameView.tsx: render a 8px dot in the player colour and `#2a2216` text.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-019-log-name-contrast-360.png.

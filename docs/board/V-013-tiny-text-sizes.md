# V-013 Very small text: card labels 7px, stats 8-10px, action labels 10.5px
- type: visual
- priority: P2
- area: mobile
- status: todo
## What's wrong / what to improve
Computed font sizes on a 390px phone: resource card labels (BRICK/LUMBER/…) 7px, 'Progress' label 8px, player stat chips (🃏 📜 ⚔️ counts, C&K 🛡 0/0) 10px, action labels 10.5px. The 4-card counts in the player strip are the only way to see opponents' card totals and are hard to read; on a real phone 7px text is not legible.
## Steps to reproduce (or where to look)
Any game at 390x844: DOM audit for text with font-size < 11px.
## Expected
No text below ~11px; important numbers >= 12px.
## Suggested fix (files/functions if you know them; small and specific)
`.card-label` and `.pp .ps` rules in globals.css (hand `tiny` mode sets 7px); drop the card label text when the card is < 50px wide (the card art + colour already identify it) and enlarge the stat numbers to 12px bold.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
DOM audit output (tinyfont list) from the 390 base game; see V-007 zoom for the stat row.

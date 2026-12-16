# X-020 With a large hand the tray stacks overlap their neighbours and labels are cut off
- type: visual
- priority: P3
- area: hand/tray
- status: todo
## What's wrong / what to improve
With 15 cards (3-4 of each) on a 390px phone the five resource stacks overlap: the "LUMBER" label is cut to "U", and stacks partially cover each other (fan effect from `handfit`). Counts are still readable via the round badges, so this is cosmetic. Seen once (fixture hand 3/3/3/3/3). Related: nothing marks a hand over 7 cards as at risk.
## Steps to reproduce (or where to look)
1. Phone, fixture hand of 3 of each resource, main phase.
2. Screenshot the tray (`.hand`): overlapping stacks.
## Expected
Tray reduces card art (not counts) first: smaller cards, or two rows, so every label stays readable at 15+ cards; show an amber ring on the tray when hand >= 8 with "7 = discard".
## Suggested fix (files/functions if you know them; small and specific)
`src/lib/handfit.ts` and the `.hand`/`.stack` rules in `globals.css`.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (screenshot seen once in session; not saved)

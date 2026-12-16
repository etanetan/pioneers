# X-015 Bank trade opens with a resource you do not own pre-selected
- type: ux
- priority: P3
- area: trade
- status: todo
## What's wrong / what to improve
Opening Trade -> Bank & ports shows Brick pre-selected in "You give" with "You have 0" and a disabled `Trade 4:1` button with the error "You need 4 Brick to trade at 4:1 (you have 0)" (hand was 1 lumber + 2 wool). A beginner starts in an error state. Seen once. The rates row and port ratio display are otherwise clear, which is good.
## Steps to reproduce (or where to look)
1. Hand with no brick, tap Trade, Bank & ports.
2. "1 - You give" has Brick selected (`useState<CardKind>(preset ?? 'brick')`).
## Expected
Preselect the first resource the player can actually afford at its ratio (or none, with the instruction text), and the first resource they lack for "You get".
## Suggested fix (files/functions if you know them; small and specific)
`src/components/GameView.tsx` ~line 671 `useState<CardKind>(preset ?? 'brick')`: derive the default from `hand` + `tradeRatio`.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
none (observed on phone)

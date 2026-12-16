# V-005 Build bar labels ("Settlement", "Dev card") overflow their buttons on <= 390px
- type: visual
- priority: P2
- area: mobile
- status: todo
## What's wrong / what to improve
The bottom action buttons are 34-42px wide (6 buttons in Seafarers) / 39px at 320px, but the label `Settlement` is 51px wide at 10.5px: the text spills across the neighbouring button borders. `Dev card` wraps to two lines and makes that button look different. The buttons are also under 44px wide (<44 tap target).
## Steps to reproduce (or where to look)
320x568 base game, or 390x844 6p Seafarers: look at the bottom bar; `.al` scrollWidth 51 vs button width 34-39.
## Expected
Labels fit inside the buttons; buttons >= 44px wide or icon-only with an accessible name.
## Suggested fix (files/functions if you know them; small and specific)
`.act .al` rules at globals.css ~line 513 (`font-size:10.5px; letter-spacing:-.3px`). At <=400px hide the text label under the icon (keep cost glyphs), or shorten 'Settlement' -> 'Town'/'Settle', use `overflow:hidden; text-overflow:ellipsis` plus 2-row bar so each button is >= 44 wide.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
docs/board/shots/V-005-action-labels-overflow-320.png, V-005-action-labels-overflow-6p-390.png.

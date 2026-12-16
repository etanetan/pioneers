# V-012 Several phone controls are below 44px: sound/chat toggles, sheet ✕, replay transport, Seafarers action buttons
- type: ux
- priority: P2
- area: mobile
- status: todo
## What's wrong / what to improve
Measured on 320-430px touch viewports: `sound-toggle` 32x32, `feed-toggle` 36x32, modal/sheet close `✕` link 19x40 (monopoly picker, winner overlay), replay transport buttons 36x44 (`⏮ ◀ ▶ ▶| ⏭ 2×`), home invite-code input row 42 high, build buttons 34-39 wide, landscape buttons 36-40 high. The friend's 'mobile UI not fitting' report is consistent with small/clipped targets.
## Steps to reproduce (or where to look)
Run the QA audit (all `button,a,input` with getBoundingClientRect < 44) at 390x844 and 320x568.
## Expected
Every tap target >= 44x44 CSS px (or at least 40 with 8px spacing).
## Suggested fix (files/functions if you know them; small and specific)
Extend the existing `touch targets` block at the end of globals.css (`.zoomctl button` etc.) to `.sndtoggle, .mobonly, .mh .link, .rpb, .link`; use `min-width:44px; min-height:44px` and padding rather than larger icons.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
Measured with DOM audit (numbers above); see V-005, V-006 shots for examples.

# V-015 No left/right safe-area insets: HUD slides under the notch in phone landscape
- type: visual
- priority: P2
- area: mobile
- status: todo
## What's wrong / what to improve
The app sets `viewportFit: 'cover'` and applies `env(safe-area-inset-top/bottom)`, but grep finds zero uses of `safe-area-inset-left/right`. On a notched iPhone in landscape (844x390) the leftmost chips/zoom buttons and the right player column are drawn under the notch/rounded corners. Not testable in headless Chromium - found from the CSS; please verify on a device.
## Steps to reproduce (or where to look)
`grep -n safe-area-inset-left src/app/*.css` -> 0 hits; landscape rules at globals.css:173-195 use fixed 4px/6px side offsets.
## Expected
Side controls clear of the notch and home indicator in both landscape orientations.
## Suggested fix (files/functions if you know them; small and specific)
In the `(max-height: 500px) and (min-width: 600px)` block add `left: max(6px, env(safe-area-inset-left))` / `right: max(4px, env(safe-area-inset-right))` to `.topbar`, `.zoomctl`, `.players`, `.actions`, `.hand`, `.boardwrap`.
## Evidence (screenshot paths under docs/board/shots/ or log/test output)
CSS grep only (not device-tested).

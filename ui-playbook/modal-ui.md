# Modals, drawers, dropdowns and tooltips

Overlay design must preserve orientation and give control back quickly. Centralize stacking, focus and dismissal rather than letting each screen create arbitrary full-screen overlays.

## Modal

Use a dim backdrop and a bounded panel with title, concise body and actions. Open: backdrop fades, panel visual scales 0.96 → 1 and fades over 200–280 ms; panel layout and final anchor already established. Close: ~130–180 ms with smaller motion. Use CanvasGroup carefully for group opacity and measure rendering cost; avoid screen-wide expensive blur as default. On touch use full-width or bottom sheet when appropriate. Keep safe-area clearance.

A confirmation dialog clearly explains what will happen, cost/quantity and consequences; cancel is obvious. For irreversible actions, don't make destructive confirmation the default focused action. Robux purchases use official Roblox prompts, not imitation modal. Pending external actions cannot be silently canceled by dismissing a UI if underlying work continues.

## Dropdown / context menu

Compute placement relative to trigger and available safe area; flip or constrain if it would clip. Use a fixed anchor near trigger; animate inner visual height/scale and opacity rather than moving trigger or surrounding layout. Menu items maintain consistent hit height and selected marker. Support keyboard/gamepad navigation and dismiss on outside click/escape/back when appropriate. Do not let invisible closed overlays consume input.

## Tooltip

Only supplemental content; required labels and price remain visible. Show after a small hover/focus delay (~250–400 ms) to avoid accidental flicker. Anchor to control with viewport clamping. Dismiss on leave, focus change, scroll or action. Touch uses explicit info/details rather than impossible hover. Do not show a tooltip under the cursor if it would intercept the pointer.

## Focus and lifecycle

Maintain a modal stack. On open focus an appropriate safe control; prevent unintended background interactions; on close restore prior focus when valid. Support escape/back, close button and clear cancellation rules. Cancel outdated tweens and callbacks using a generation token; don't let close completion hide a newly opened panel. Restore world blur/input settings only if this overlay owns them. Multiple modals should be deliberate, not accidental duplicates. Reduced motion uses direct change or short fade.

## Test

Rapid open/close/reopen, nested confirmation, outside click, escape/back, resizing while open, gamepad focus, pending request, scroll and clipping. The panel must never move off-screen or leave a transparent hit-blocking layer behind.

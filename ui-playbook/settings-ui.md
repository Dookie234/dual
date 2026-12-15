# Settings UI — quiet, structured, accessible

Use grouped rows with short labels, supporting descriptions only when useful, and right-aligned controls on desktop. On narrow screens stack controls below descriptions. Prefer simple sections: Audio, Gameplay, Interface, Accessibility, Controls, and Account/data only when applicable. Avoid a large card for each toggle. Settings must reflect real options and persist appropriately.

## Controls

Toggle: fixed-size track and thumb; animate thumb within track over ~150 ms while keeping hitbox fixed. Show on/off meaning without relying on color. Slider: accurate numeric label, stable track, direct feedback while dragging; debounce expensive side effects but do not delay the visible thumb. Dropdown: anchor to trigger, show check for current option, support escape/back and outside click as appropriate. Keybind recorder: clear recording state, cancel, conflict detection, sensible defaults. Reset: explicitly scope which settings will reset and confirm if significant.

## Accessibility options

At minimum reduced motion when custom animations are extensive, independent music/effects volumes where game supports them, and readable UI at supported screen sizes. Consider UI scale, high-contrast variants, captions or remapping if supported. Read actual available system preferences only when platform exposes them; otherwise use explicit player settings. Reduced motion must propagate to all component controllers, stop decorative loops, and preserve feedback. Never quietly ignore a user's setting.

## Persistence and behavior

Use local session settings for device-specific presentation or server persistence for player preferences as appropriate; inspect existing system. Validate imported/loaded settings against a schema. Keep immediate effects reversible. Apply or Save only when necessary; make unsaved edits and errors clear. Avoid falsely showing a saved check before save success. If a preference changes while another panel is open, update the shared tokens/controllers without creating duplicates. Do not enable sounds, purchases or other unrelated changes through a settings toggle.

## Test

Mouse, touch, gamepad, keyboard, reset/cancel, failed persistence, new player defaults, reconnect, reduced motion across shop/rebirth/hatch, tiny screen and large font. Verify labels and actual behavior match.

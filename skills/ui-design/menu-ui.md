# Main menu, character selection and loading UI

The first screen communicates game identity and the path into play. Establish one primary action (`Play`, `Continue`, `Select`) and quiet secondary actions (settings, credits, back). Use a strong subject silhouette and original environment art; avoid a wall of equally prominent buttons.

## Layout and layered art

A hero composition may use a static landscape/scene with an independently framed character rig, subtle foreground accent, logo and navigation. Position text and controls where the artwork leaves negative space. Use responsive alignment so mobile does not crop essential buttons or labels. Do not bake button labels or prices into background art. If character art is a transparent sprite, hover/focus can lift its rig or scale it slightly; if 3D, animate the character model or pose with fixed camera and background. Background and menu buttons remain stationary. On character selection, crossfade or replace the subject in a fixed-size preview, update stats and eligibility; do not reflow the entire menu for each character.

## Transitions

Open menu with modest 200–300 ms reveal, optional 20–40 ms stagger on a few actions; make controls operable immediately. Selected button gets an independent indicator. Play button press compresses inner visual; if joining or loading, switch to a stable-size busy state. Do not create an invented loading percentage: use actual progress if reliable, otherwise an indeterminate indicator and meaningful state label. Show recovery actions when joining fails. Closing/Back should be predictable, and menu music or world blur must restore on close.

## Character selection

Use fixed cards with clear class/character name, core abilities and availability. Keep selection distinct from confirm; preview does not grant ownership. Present locked requirements truthfully. Character switching does not spawn duplicates or perform irreversible actions without an explicit confirmation where necessary. Server validates the chosen character and entitlement.

## Test

First-time and returning player, missing art, join failure, quick double click, selection/confirmation, restricted character, loading interruption, mobile landscape, gamepad focus and reduced motion. Never trap the player in a decorative intro or require watching an animation to access settings.

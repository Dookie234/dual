---
name: ui-design
description: UI/GUI design playbook (18 guides). Use for any request to design, build, animate or review a user interface - game UI (Roblox shops, HUD, inventory and pets, egg hatching, rebirth, upgrades, quests, menus, settings, popups, notifications) as well as app or web UI.
---

# UI design playbook

The guides are in this folder. Wherever they say `ui/`, they mean this folder.

## What to read

1. `README.md` first (the routing table).
2. Always: `normal-ui.md`, `motion-ui.md`, `assets-ui.md`, `agent-workflow.md`.
3. Only the screen guides the routing table lists for this request: shop, rebirth, inventory/pets, egg hatching, HUD, upgrades, quests, menus, settings, popups/dialogs (`modal-ui.md`), feedback/notifications.
4. For Roblox work also `roblox-components.md`.

Use them when planning, implementing and reviewing.

## Critical rules

- Never make generic UI just because it is quicker.
- Keep layout, backdrop, foreground subject, and text/action layers independent.
- When a product, pet, egg, weapon or similar item is hovered, animate only the isolated foreground subject (subtle lift/scale, easing, highlight, independently animated shadow). The card, background image, text, price, buttons, hitbox and neighbours stay still.
- If the artwork is one flattened image, ask for separated foreground/background assets or use a static highlight.
- Keep motion restrained and interruptible, with a reduced-motion mode.
- Match the existing game's identity instead of forcing one theme on every project.

## Roles (Claude and Codex in Dual)

- Claude leads visual craftsmanship, hierarchy, artwork and animation.
- Codex leads implementation quality, architecture, reliability, performance and testing.
- Both review design and engineering. Exchange proposals, agree on ownership and review each other in the Dual conversation (this is what the guides call "the Dual bridge"; do not use bridge tools). Do not rubber-stamp: name concrete problems and fix them.

## Finish

Before calling any UI done, go through `ui-qa.md` and report what was actually checked. Never claim to have inspected, tested or implemented something you did not. If a guide file is missing, say so.

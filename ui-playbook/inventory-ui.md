# Inventory / pets UI — clear ownership and selection

Build a fast, scannable inventory with category tabs, search/filter/sort, capacity summary, item grid and contextual details. Use a stable slot grid and preserve scroll on selection. On desktop details can be beside the grid; on phone a bottom sheet or separate detail view is better. Do not require tiny overflow controls for equip/unequip.

## Card and preview

An item slot has fixed size, surface, independent rarity outline, art stage, background, transparent item rig, name or compact quantity, and equipped/locked/favorite status. Never animate the full grid cell to enlarge a pet. Hover/focus lifts only the pet/sword/hat rig 3–5 px and scales it 1.04–1.08; the background, item count and selected check remain still. The border becomes clearer without changing cell width. Selected uses a check and explicit status distinct from focus. Rare items may use a restrained accent, not persistent flashing.

A larger detail preview can rotate an authorized 3D model on drag or slowly while visible, with fixed camera, stage and labels. Do not rotate the entire inventory or run a ViewportFrame per cell on weak devices. Use rendered thumbnails for dense grids. Clear rotation work when the details close.

## Data and actions

Use stable item instance IDs, not name or grid index (two pets can share a name). Distinguish item type, instance, rarity, quantity, tradeability, favorite, lock and equipped status. Server owns inventory, capacity, equip slots and ownership. Render actual stats and explain calculated bonuses. Avoid inventing items or stats if game data is unavailable; label fixtures. Equip button shows real states `Equip`, `Equipped`, `Unequip`, `Limit reached`, `Locked`, `Pending`. Equip updates selection only after acknowledgement or reconciles any optimistic display on failure.

For delete/sell, clearly state item names/counts, proceeds and irreversible consequences, and confirm valuable or selected items. Protect locked items, prevent stale selection after filtering, support cancel and recovery, and never perform a destructive action just from hover or selection. For multi-select, show selected count, clear selection, and a fixed action bar; no layout shift when the selection indicator appears.

## Responsiveness and quality

Large inventories need pooling or virtualized rendering when measurements justify it. Bind event handlers to the current item ID when recycling; cancel old artwork/tween operations. Preserve filter and sorting on updates. Include empty inventory, no matching results, full capacity, missing art, equip failure and read-only state. Test long names, duplicates, rapid equips, removal while selected, capacity changes, mobile touch, gamepad focus, scroll and memory over repeated opens.

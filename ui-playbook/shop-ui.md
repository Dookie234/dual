# Shop UI — layered products, clear purchase flow and premium hover

Read `normal-ui.md`, `motion-ui.md`, `assets-ui.md`, `feedback-ui.md`, and `modal-ui.md`. This is a screen specification for Roblox shops, including in-game currency upgrades and optional Robux items. Adapt the theme to the existing game.

## Screen composition

Use a centered bounded shop panel with a stable header (title, short contextual subtitle, currency balance, close), a compact category bar, and a scrolling body. The shop should have a clear featured area followed by a uniform grid or grouped lists. Desktop 3–4 columns when there is room; smaller desktop/tablet 2; phone 1–2 according to actual legibility. Set minimum card widths and image aspect ratios; do not merely scale down a desktop grid. Use horizontal tabs with scroll affordance where needed. Keep the close button and category state visible. Preserve category scroll position when practical.

Suggested example: 1120×700 reference panel, header 60–72, tab row 40–48, 16–24 inner padding, 12–16 grid gaps, product card 230–260 wide, 130–165 art stage, body 80–110. These are starting dimensions, not universal constraints. Reserve card title/price/action space so products with long names do not shift their neighbors.

## Card layers (mandatory)

```
ProductSlot [grid owns Size/Position]
  CardRoot [fixed interaction boundary]
    Surface + Stroke
    ArtStage [fixed clipping frame]
      Background [stationary environment]
      Shadow [optional]
      SubjectRig [separate transparent item, centered anchor]
        UIScale
        ItemImage / item model
      RarityFX [separate; optional]
    RarityLabel [stationary]
    Name + Description [stationary]
    PriceRow [stationary]
    PurchaseButton [fixed hitbox, animated inner visual]
```

### Exact hover sequence

- 0 ms: pointer enters stable CardRoot or gamepad focuses the product; update focus affordance immediately.
- 0–160 ms: shell surface brightens by a small amount and alpha border becomes more visible. Backdrop stays at identical Position, Size, Rotation and image crop.
- 0–200 ms: animate only SubjectRig upward ~6 px and UIScale 1 → 1.08. If there is a separate shadow, widen it subtly and lower opacity. Keep subject inside art stage and away from badge/labels.
- 0–180 ms: optional arrow or tiny highlight moves in its own wrapper. CTA, price, title and card slot remain stationary.
- On hover exit: reverse from current values in ~180 ms. No reset snap. Rapid crossing between cards cannot leave old art floating. Touch users get a short press feedback instead of a required hover.

Example: a coin bundle with a stationary vault scene behind a transparent pile of coins; only the coins lift. A potion on a static laboratory background: lift and slightly scale the bottle, not the table or laboratory. A sword on a stationary stone display: move its rig independently, optional small rotation. If the scene and item are a single JPEG, request separate layers or use border/brightness only. Never animate a flattened card and claim the item is independent.

### Featured card

Use a larger subject illustration and one strong headline. Include bundle contents and actual total price. Give it a different composition rather than simply a larger identical card. Optional cursor-following glare may sweep the foreground visual or a dedicated overlay only. No glows over text, no full-card floating, no automatic carousel that interferes with reading. Reserve decorative rarity emphasis for meaningful rarity.

## Data and states

Each product definition includes stable ID, category, display name, description, art keys, price, currency type, eligibility, ownership, quantity rules, and optional gamepass/product ID from trusted configuration. Use authoritative game data; do not invent prices or discounts for production. A displayed discount must be truthful. A price label explicitly identifies Coins/Gems/Robux; don't conflate currencies.

| State | Visible presentation | Behavior |
|---|---|---|
| Available | Price + action | Opens detail/confirmation or valid purchase flow |
| Unaffordable | Price + missing amount | Clear requirement; no pressure or automatic Robux offer |
| Locked | Lock + unlock condition | Explain requirement |
| Owned | Check + Owned | No duplicate purchase unless item is repeatable |
| Pending | Stable-size action with progress | Prevent duplicate submission |
| Success | Check, updated real balance and inventory | Only after authoritative result |
| Failed/canceled | Clear explanation; unchanged balance unless server says otherwise | Retry only when valid |
| Unavailable | Unavailable + reason if known | No misleading active buy button |

## Purchase sequence

Click an in-game currency product → show confirmation when cost/risk warrants it → display what is received and exact before/after balance → submit once → wait for authoritative result → reconcile balance/inventory → animate success or explain failure. Do not deduct or grant client-authoritatively. Use request IDs, reject stale replies, and handle duplicate requests on the server. For Robux use the official Roblox MarketplaceService prompt and server-verified entitlements or receipt handling as appropriate; never build a fake Roblox checkout. Closing the UI does not cancel an already submitted transaction. Show results safely if the player reopens.

Avoid fake scarcity, manipulative countdowns, hidden total prices, misleading discount comparisons, preselected add-ons, or repeated purchase prompts. Monetization must not obscure play or exploit players' impulsivity.

## Acceptance checks

- Compare idle and hovered screenshots: background, text, price, CTA, card bounds and other cards remain fixed; foreground moves visibly.
- Rapidly hover 20 cards, switch categories while a tween is active, and close/reopen the shop; no stuck states or extra connections.
- Long names, unknown prices, missing artwork, empty categories, owned items, insufficient balance, purchase canceled/failed/success and stale responses all work.
- On mobile and gamepad, every price is readable and every action reachable without hovering. Do not claim real purchases were tested unless the actual authorized test environment was used.

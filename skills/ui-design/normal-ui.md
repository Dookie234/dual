# Normal UI — universal visual rules

Applies to every screen, even small HUD widgets. Prioritize a memorable game identity, clear hierarchy and practical interaction over generic 'premium' decoration.

## 1. Start with the task

Identify what the player came to do, what they must understand before acting, and what they should see afterward. Sketch the information order in plain text before adding color. One dominant action per region; secondary actions are visually quieter. Keep permanent information separate from temporary feedback. Do not use cards around every individual sentence.

## 2. Establish the visual system

Use named tokens for backgrounds, raised surfaces, primary and secondary text, accent, borders, semantic success/warning/error, rarity, type, spacing, radius and motion. Derive them from the existing game's world, branding and assets. A cartoon simulator can use joyful chunky forms; a minimalist tech game can use neutral surfaces. Do not enforce monochrome on a colorful game or force a purple theme on everything.

| Role | Suggested logical starting value (adapt to device) |
|---|---|
| Micro gap | 4 px |
| Related gap | 8 px |
| Compact padding | 12 px |
| Standard padding | 16 px |
| Section separation | 24–32 px |
| Small / standard / panel radii | 6–8 / 12–16 / 20–24 px |
| Metadata / body / subheading / title | 12–13 / 14–16 / 18–22 / 26–32 px |
| Comfortable touch target | around 48 logical px, verify actual device |
| Icon stroke | consistent optical weight, typically 1.5–2 at a 24 px design size |

Treat values as reference-scale units. Use device-appropriate scaling and measure at actual target sizes. Use type constraints and selective wrapping, not indiscriminate TextScaled. Prefer tabular figures or reserved digit widths for changing counters. Important prices and requirements must never be too small to read.

## 3. Geometry, color and depth

Use concentric corners for inset rounded surfaces: inner radius ≈ max(0, outer radius − inset). A card radius of 24 and inset of 8 suggests an inner radius of 16. In Roblox use offset-based UICorner values at the chosen reference scale and apply consistent parent scaling; do not assume two identical UICorner settings create concentric shapes.

Prefer subtle alpha borders that blend with a surface, not thick outlines on every element. Use surface brightness to create dark-mode elevation. Shadows should be restrained and share a consistent light direction. Ensure important text remains legible over art; put it on a quiet surface or scrim if necessary. Use gradients to create volume or atmosphere, not as the default background for every label. When authoring palettes outside Roblox, OKLCH is a useful starting space for consistent perceived lightness; convert to sRGB/Color3 and check gamut and contrast in Studio. Roblox UIGradient does not implement CSS OKLCH interpolation or CSS blend modes.

## 4. Layer hierarchy

For composite components, separate `LayoutSlot` (layout and hit bounds), `VisualShell` (surface and border), `ArtStage` (clipping), `Backdrop` (stationary art), `SubjectRig` (moving foreground), `Content` (text), and `Actions` (buttons). A card can respond to hover without moving the card's layout box, title, price or CTA. Use one scale or transform owner per layer to avoid compounded effects.

Align every repeated title, price and action to consistent baselines. Reserve space for image stages and asynchronous content. A loading skeleton occupies the same final footprint. An empty section uses a compact explanatory state, not a giant blank grid.

## 5. Responsive and accessible behavior

Use Roblox layout containers and constraints (`UIListLayout`, `UIGridLayout`, `UIPadding`, `UISizeConstraint`, `UIAspectRatioConstraint`) instead of hardcoding every coordinate. Test at 1920×1080, 1366×768, 1024×768, 390×844, and landscape phone sizes as relevant. Reflow rather than scaling a dense desktop layout until it becomes illegible. Honor screen safe areas, input modality and gamepad selection. Text cannot rely solely on hue, badges or tiny icon-only indicators. Keep controls accessible when the pointer leaves; do not require hover to see price, instructions or an action.

## 6. Required states

Every interactive component has default, hover (mouse only), keyboard/gamepad focus, pressed, disabled, busy and error states as applicable. Disabled and locked are different: disabled may be temporary; locked needs a reason and a clear unlock requirement. Selected is distinct from focused. Do not show a fake loading spinner for an operation that is not running. Do not show success until the corresponding operation succeeds.

## 7. Anti-patterns

Do not add large glowing borders, permanent bounce, full-screen blur, gradients, shine, and particles all at once. Avoid misaligned text, giant empty panels, overlapping close controls, meaningless badges, generic stock art, random fonts and invented icons. A beautiful screenshot does not excuse a broken touch target or misleading purchase state. If in doubt, remove a decorative effect before removing useful information.

## Acceptance

At rest, the screen is understandable without animation. While interacting, the eye knows what changed and why. After settling, the layout is still aligned and all controls work. Review screenshots with realistic content and different aspect ratios.

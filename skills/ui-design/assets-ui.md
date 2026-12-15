# Assets UI — artwork, iconography and independently animated layers

A great interface needs great art direction. Do not try to compensate for generic art using effects. Inspect existing assets before generating new ones and reuse the project's style.

## Asset manifest

For every important card or hero specify: identifier, purpose, source/provenance, aspect ratio, intended display size, transparent subject asset, background asset, optional shadow, lighting direction, safe crop, and fallback. Keep asset IDs in a central manifest. Never invent Roblox asset IDs or imply an asset has been uploaded when it has not. Use available authorized assets or create clearly labeled original placeholders. Avoid protected third-party artwork unless permitted.

## Product art deliverable

For a typical shop tile, author at least these separate elements:

1. Background: stationary environment, floor, pattern or gradient; no text or product baked into it. Provide enough negative space for the subject.
2. Foreground: isolated product (pet, chest, sword, boost bottle, currency pile), transparent alpha, clean edges, centered optical mass, generous margin.
3. Shadow: separate contact shadow, optionally a soft transparent PNG. It may change size/opacity independently to indicate lift.
4. Optional highlight/particles: authored separate small accents that do not obscure the item or label.

Use consistent perspective and light direction across products. Keep product size comparable by optical weight, not raw bounding box. Keep raster export sharp at target scale; avoid unnecessary giant textures. Preview alpha edges against both light and dark surfaces. If art is flat, avoid fake subject motion. If using a 3D ViewportFrame, use a small controlled scene, fixed lighting and camera framing, and rotate or lift the product model only; stop update work while hidden.

## Icons

Use a coherent icon set with matching stroke, cap style and optical size. A settings icon, close icon, coin icon and equipped check should read at small sizes. Prefer original vector exports or existing authorized Roblox images; use text labels where an icon is ambiguous. Do not substitute random emoji for core interface actions. Ensure a selected state includes more than a hue change. Keep logo shapes distinctive without copying brand marks.

## Art direction by rarity

Common items can be understated; rare items may use richer backdrop color, one subtle animated accent and a stronger subject silhouette. Avoid turning every high-tier card into a noisy rainbow. Use rarity text or shape as well as color. Product art never misrepresents what the player receives.

## Fallback and loading

Use a stable placeholder with the same aspect ratio and a neutral silhouette, not broken-image icons or stretched substitutes. Show product name, cost and availability even if art is missing. Preload essential images in a bounded way; do not block the entire interface for optional decoration. Cancel pending updates when a recycled card now represents a different item.

## Brief to hand to an artist or image agent

For each product: describe theme, subject, silhouette, material, perspective, lighting, composition, target aspect ratio, separate background and transparent subject requirement, margins, and prohibited baked-in text or price. Ask for original cohesive artwork, not a screenshot of a complete interface. Keep source files and asset ownership clear.

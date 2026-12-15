# Motion UI — high-craft transitions and layering

Motion must be local, causal, interruptible and readable. Use the same family of curves and timings across related controls. These timings are suggested starting values, not measurements from the reference videos.

## 1. Motion tokens

| Event | Enter / response | Exit / settle | Suggested feel |
|---|---:|---:|---|
| Press | 70–100 ms | 120–180 ms | Immediate, small compression |
| Hover | 140–200 ms | 160–220 ms | Smooth ease-out |
| Icon/state swap | 140–200 ms | same sequence | Brief scale + fade; blur if available |
| Menu/popup | 180–260 ms | 120–170 ms | Anchored, decelerating |
| Panel | 230–320 ms | 150–220 ms | Fade and restrained scale |
| Card reveal stagger | 20–40 ms per visible item | — | Cap total delay at ~150 ms |
| Earned celebration | 450–900 ms | context dependent | Anticipate, resolve, settle |

Roblox starting curves: Quad.Out for fast feedback, Quart.Out for panels, Sine.InOut for gentle loops; small Back.Out only for noncritical foreground art. A spring should settle, not wobble indefinitely. For web/native, an emphasized reference curve from the research is `cubic-bezier(0.333, 0, 0, 1)`; Roblox TweenInfo easing enums are approximations, not exact cubic-bezier support. Do not combine Back.Out and a custom spring on the same property.

## 2. The exact layered hover effect

The product art should feel like an object placed inside a stationary scene. Picture a chest on a forest background. On hover, the chest rises a few pixels and grows slightly; the forest does not rise with it. An optional shadow below the chest becomes wider and softer in appearance (use authored shadow art). The card's outside rectangle, labels, price, purchase button and neighbors do not move.

```
Slot (fixed size, managed by grid)
  CardRoot (stationary hit region)
    Shell (stationary surface, border can brighten)
    ArtStage (fixed size, optionally clips children)
      Backdrop (fixed position and size)
      GroundShadow (optional opacity/size only)
      SubjectRig (center anchored, independent transform)
        UIScale (art-only zoom)
        SubjectImage (transparent PNG or rendered subject)
        OptionalAccent (attached to subject)
      OverlayFX (optional separate glare, does not intercept input)
    Content (fixed title/description/price)
    Actions (fixed button hitbox; only button art compresses on press)
```

Idle: subject scale 1.00, offset 0, rotation 0°. Hover: subject scale ~1.06–1.10, Y offset −4 to −8 reference px, rotation 0° by default (up to ±2° only if appropriate). Keep sufficient clear space above the subject. Mouse leave/focus loss returns to baseline from the **current** state. Do not reset to idle first; that causes snapping. When pressed, animate the CTA's internal visual wrapper to 0.96–0.98 rather than changing the whole card's grid footprint. Optional card-shell highlight is a color/alpha change, not a position change.

If the source image is flattened (background and object baked into one image), you cannot genuinely lift only the object with UIScale. Request a transparent foreground, separate authored render, or use a static art-stage hover highlight instead. Do not pretend that panning the complete JPEG is independent subject motion. For a ViewportFrame, animate the displayed model/pivot or independent rig, not the environment behind it; use a fixed camera and art frame unless an intentional camera transition is specified.

## 3. Other transition recipes

| Technique | Implementation direction |
|---|---|
| Cursor tilt / glare | For a featured visual only, map local pointer position to a small bounded visual tilt/glare offset. Roblox 2D GuiObject Rotation is planar; real 3D perspective requires a ViewportFrame or authored effect. Do not tilt text and hitboxes. |
| Number pop | Reserve width; animate changed value or digits, batch rapid updates. |
| Text state swap | Fade old label out and new label in, with tiny vertical displacement if useful. Keep label container height. |
| Confetti | Small pooled burst only on confirmed meaningful achievement; never block input. |
| Gooey menu | Morph reveal with layered authored shapes; optional, not worth complexity for ordinary actions. |
| Icon swap | Scale/fade old icon down and new one in; Roblox has no generic per-GuiObject CSS filter blur. Use authored blurred variants only where worth it. |
| Success check | Reveal an authored check sequence or mask, then hold final readable check. |
| Avatar hover | Lift only chosen portrait and gently nudge its immediate visual neighbors, never the outer list. |
| Stack spread | Animate inner stacked art around fixed slot with brief overshoot. |
| Error shake | Shake field visual only: offsets −5,+4,−3,+2,0; text explains the error. |
| Input clear | Fade text or placeholder transition without changing field width. |
| Skeleton | Same size as final content, modest shimmer, crossfade after real load. |
| Text reveal | Small stagger between related heading lines; do not delay important labels. |
| Shimmer text | Move restrained highlight on short decorative text; not on prices or paragraphs. |
| Organic shimmer | Optional rare-item edge accent; no perpetual rainbow borders everywhere. |
| Dropdown morph | Grow from trigger, preserve anchor and placement; close quickly. |
| Toast | Short entrance, readable hold, faster exit. |
| Like/favorite | Tiny icon pop and optional sparse particles; real state must update. |
| Arrow hover | Slide arrow a few px without shifting label. |
| Checkbox | Reveal checkmark inside a fixed box; support keyboard/gamepad. |

## 4. Interruption and lifecycle

Cancel superseded tweens per object/property or use a single controller per component. Start new tweens from current values. Track hover and focus separately; leaving the mouse while gamepad selection remains should not reset the focused visuals. A screen closed mid-open cannot become visible again from an old completion callback. Use generation IDs for asynchronous transitions and disconnect events when components are destroyed or recycled. Disable decorative animations offscreen or while a panel is closed. Limit pointer tracking to one hovered featured card; never spawn a per-frame loop for every card.

Reduced motion: keep direct state updates, borders, focus and explicit success/errors; disable tilt, shake, particles, float loops, stagger and nonessential translation. Use immediate change or short fade. Touch: pressed feedback and explicit details, no dependency on hover. Avoid fast flashes.

## 5. Verification

Record slow-motion or inspect frame-by-frame during a hover, rapid enter/leave, modal interruption and repeated selection. The layout and background should stay still, subject motion should be distinct, no stale state should finish late, and all actions should remain available. Measure in Studio on representative devices rather than claiming 60 FPS without evidence.

# Roblox UI components — implementation reference

Use existing project components when they meet the requirements. This document contains Luau starting examples, not a drop-in full project. Verify the hierarchy, input behavior and API use in the actual Studio project. Keep business logic outside the visual layer.

## Layout contract

The layout owns the slot, the animation controller owns the inner transforms, and the data controller owns text and states. Never allow two systems to write the same property. Use a fixed `Frame` slot with `UIGridLayout` and stable aspect ratio; put a visual shell inside. Use `UIListLayout`/`UIPadding` to align text and actions. Put a separate `ImageLabel` backdrop inside `ArtStage` and a transparent subject inside a centered `SubjectRig`. Keep the background and hit target separate. Do not parent `UIScale` to the grid slot to create subject hover.

### Example hierarchy

```
ScreenGui
  ShopPanel
    ScrollingFrame
      UIGridLayout
      ProductSlot (Frame)
        CardRoot (Frame, stable bounds)
          UIStroke
          ArtStage (Frame, ClipsDescendants=true)
            Backdrop (ImageLabel, fills stage)
            SubjectRig (Frame, AnchorPoint 0.5,0.5)
              UIScale
              SubjectImage (ImageLabel, transparent subject)
          ProductName (TextLabel)
          Price (TextLabel)
          BuyButton (TextButton)
            ButtonVisual (Frame)
```

Backdrop and SubjectImage must be genuinely separate images. Set subject image aspect ratio to fit rather than stretching. Give the subject enough clearance for the lifted pose. Select an actual selectable button for gamepad focus; a plain Frame is not automatically a gamepad selection target. Ensure the visual layers don't intercept the CTA. Use the root hover and CTA selection as separate inputs to the same controller. Do not make the entire card purchase on hover or nest a clickable purchase button inside another purchase button.

## Example A — isolated subject hover module

The following illustrative ModuleScript keeps the card, background, price and action stationary. It combines pointer hover and gamepad selection and cancels superseded tweens. The subject rig must already be centered and have a UIScale. Integrate `setReducedMotion` with shared settings and call `destroy` on recycle/teardown.

```lua
--!strict
local TweenService = game:GetService("TweenService")
local Hover = {}

function Hover.bind(root: GuiObject, focusButton: GuiButton,
    rig: GuiObject, scale: UIScale, reducedMotion: boolean)
    local basePosition = rig.Position
    local baseScale = scale.Scale
    local hovered, focused, disposed = false, false, false
    local reduced = reducedMotion
    local active: boolean? = nil
    local tweens: {Tween} = {}
    local connections: {RBXScriptConnection} = {}

    local function cancelTweens()
        for _, tween in tweens do
            tween:Cancel()
            tween:Destroy()
        end
        table.clear(tweens)
    end

    local function refresh(force: boolean?)
        if disposed then return end
        local nextActive = hovered or focused
        if not force and active == nextActive then return end
        active = nextActive
        cancelTweens()
        local lift = if nextActive and not reduced then -6 else 0
        local zoom = if nextActive and not reduced then 1.08 else 1
        local targetPosition = basePosition + UDim2.fromOffset(0, lift)
        local targetScale = baseScale * zoom
        if reduced then
            rig.Position = targetPosition
            scale.Scale = targetScale
            return
        end
        local info = TweenInfo.new(if nextActive then 0.18 else 0.20,
            Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
        local move = TweenService:Create(rig, info, {Position = targetPosition})
        local grow = TweenService:Create(scale, info, {Scale = targetScale})
        tweens = {move, grow}
        move:Play()
        grow:Play()
    end

    table.insert(connections, root.MouseEnter:Connect(function()
        hovered = true; refresh()
    end))
    table.insert(connections, root.MouseLeave:Connect(function()
        hovered = false; refresh()
    end))
    table.insert(connections, focusButton.SelectionGained:Connect(function()
        focused = true; refresh()
    end))
    table.insert(connections, focusButton.SelectionLost:Connect(function()
        focused = false; refresh()
    end))

    local function reset()
        hovered, focused = false, false
        refresh(true)
    end
    local function setReducedMotion(value: boolean)
        reduced = value; refresh(true)
    end
    local function destroy()
        if disposed then return end
        disposed = true
        cancelTweens()
        for _, connection in connections do connection:Disconnect() end
        table.clear(connections)
        -- Call before recycling/destroying the UI objects.
        rig.Position = basePosition
        scale.Scale = baseScale
    end
    refresh(true)
    return {reset = reset, setReducedMotion = setReducedMotion, destroy = destroy}
end
return Hover
```

Bind only after layout is established. Use `reset()` when hiding a panel because leave/focus events may not fire as expected; reestablish actual focus when showing again. If pointer detection on a nested control differs in the existing UI, resolve it with the real input routing rather than enlarging the hitbox. Keep a visible independent selection/focus outline even when reduced motion disables subject movement. When a component is pooled, dispose old binding before rebinding to a new rig or updating its baseline. For touch, use the button's pressed state on a separate visual wrapper and `Activated` for actions; don't require hover. This module intentionally does not handle shell color, CTA pressing, or transactions.

## Example B — progress bar without moving the label

Create a fixed `Track` frame with a clipped child `Fill`, anchored left, and a label outside the fill. Clamp a valid ratio. The bar's width changes; the track and label never move.

```lua
local TweenService = game:GetService("TweenService")
local activeTween: Tween? = nil
local function setProgress(fill: Frame, current: number, target: number, reduced: boolean)
    local ratio = if target > 0 then math.clamp(current / target, 0, 1) else 0
    if activeTween then activeTween:Cancel(); activeTween:Destroy(); activeTween = nil end
    local size = UDim2.fromScale(ratio, 1)
    if reduced then fill.Size = size; return end
    activeTween = TweenService:Create(fill,
        TweenInfo.new(0.18, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
        {Size = size})
    activeTween:Play()
end
```

This snippet is for one progress bar; encapsulate the tween per instance and cancel it on teardown. Define target-zero semantics with game rules, rather than blindly treating an empty requirement as incomplete.

## Example C — transaction UI state contract

The following is conceptual pseudocode; use the game's existing request/response transport and authoritative server transaction service.

```text
onActivate(productId):
  if pending[productId] or not available: return
  capture requestId, screenGeneration and productId
  show pending; submit productId and requestId (not a client-chosen price)
  onResult(authoritativeResult):
    reconcile shared balances and ownership from versioned server state
    clear matching pending request; ignore stale view updates
    if current screen still represents productId and requestId:
      render real outcome; play success animation only on success
  onTimeout:
    mark unknown; reconcile with server before retrying
```

Server: validate ID, price, player eligibility, ownership, balance and request replay; atomically apply changes and return authoritative result. Robux flows must use official Roblox purchase APIs and verified entitlements/receipts. Client-side debounce is not a security guarantee.

## Reusable components

Build a theme module, motion tokens, button visual + fixed hitbox, layered art stage, card shell, segmented control, counter, progress bar, skeleton, toast manager, modal manager and focus manager. Each component documents inputs, visual ownership, state transitions and cleanup. Use UIStroke transparency for alpha outlines, not CSS; use native equivalents or authored assets for unavailable CSS blur/masking/blending. Use a real asset manifest and keep decorative layers independent. Measure rendering costs in Studio, especially ViewportFrames, CanvasGroups and large scrolling lists.

# HUD UI — readable while playing

The HUD is not a shop. It must remain compact, glanceable and away from important gameplay. Inspect camera, core mechanic, mobile thumb controls and existing Roblox interface before placing anything. Use safe-area-aware anchors and keep critical information from overlapping chat, top bar or touch controls.

## Hierarchy

Primary resource near a consistent corner; secondary currency beside/below; objective/progress near a relevant edge; navigation icons grouped in a quiet rail; central reticle or gameplay space remains open. Use semantic icons with readable labels or tooltips. Do not place giant panels in the center while the player is moving. Consider a compact HUD preference if the game benefits.

Currency counters use reserved width or tabular figures. Format large numbers consistently (`1.25M`), but expose exact values in details/confirmation when precision matters. Different currencies have distinct labels/icons; never rely only on color. The balance is authoritative. When currency changes, smoothly count from the last displayed number to latest balance over ~150–250 ms, coalescing rapid events; the displayed value must eventually match exactly. A `+amount` indicator may briefly rise in its own fixed overlay slot. Do not create a new animation thread or label for every coin in a high-rate simulator. Do not use misleading numbers that run ahead of real balances.

## Navigation button behavior

The layout button and hitbox remain fixed. On hover, lift only the inner icon 2–3 px or scale 1.05; shell may brighten. On press, compress the inner visual to ~0.97; on release settle. Badge counts use a fixed-size or reserved pill; a new badge can pop once. Tooltip follows a fixed anchor, not every tiny cursor movement. Touch opens the panel directly; gamepad focus is visibly distinct.

## Progress and cooldowns

Progress fill grows from one fixed edge, with rounded ends clipped inside track. Labels show actual progress and target. Cooldowns use authoritative timing where necessary; visually interpolate remaining time without changing the underlying eligibility. A completed progress bar stays full until the next real objective, rather than resetting randomly. For fast gameplay health/energy, prioritize immediate accurate update over animation; any trailing loss bar is supplementary. Communicate damage or low health without aggressive flashing.

## Test

Verify safe areas and controller navigation, narrow/wide displays, huge balances, rapid income, zero/maximum values, reconnect, hidden HUD, panel overlap, localization, touch thumb reach and reduced motion. Check that the player's actual movement/actions remain unobstructed. Do not animate decorative HUD items forever.

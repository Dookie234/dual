# Eggs, crates and hatch / item reveal UI

Use for earned rewards or clearly disclosed randomized item systems. Follow applicable Roblox policies and regional restrictions; do not assume a paid random item is allowed. Avoid manipulative near-misses, gambling-like reels, false probabilities or purchase pressure. Keep a direct, skippable reveal.

## Before hatch

Show a stable art stage with static habitat/environment and independent egg/chest subject. Display actual cost, currency, quantity, available inventory capacity, eligible outcomes and real odds where relevant. Odds come from authoritative configuration and must reflect applicable modifiers; label unavailable information rather than inventing it. Explain what happens if inventory is full. Offer supported quantity selection only; no preselected expensive option. Official Robux prompts are required for applicable transactions.

## Layered animation

```
Stage [fixed]
  Background [fixed]
  GroundShadow
  EggRig [independent UIScale/Rotation]
  CrackOverlay [authored image sequence or separate shape]
  ResultRig [separate item art, starts hidden]
  RingFX [bounded]
Text / rarity / actions [stable positions outside art]
```

On hover, egg alone lifts ~5 px and scales to ~1.06; background stays still. On activation, validate cost/capacity server-side, await confirmed result, then animate the **actual** outcome. Do not choose or reroll outcomes in the client. If the request fails, return to idle with an explanation, no fake hatch.

| Time after confirmed reward | Cue |
|---|---|
| 0–150 ms | Egg compresses slightly, shadow changes |
| 150–330 ms | Two decreasing gentle rotation offsets, crack overlay appears |
| 330–450 ms | Egg fades out; result subject appears in same stage |
| 450–650 ms | Result subject grows to 1.08 and settles, rarity label reveals |
| 650–800 ms | Hold final result, actions immediately available |

Show multiple results in a fixed grid with small stagger, bounded total time. All results are readable and immediately available via Skip. No full-screen flashing, false near-wins, endlessly spinning wheels, or presentation that obscures odds. Reduced motion uses direct result + fade. If a player closes, skips, disconnects or reconnects after reward grant, preserve actual results in inventory; no duplicate grant or cost. Test common/rare outcomes, failed request, full inventory, repeated taps, skip, close, and animation recovery.

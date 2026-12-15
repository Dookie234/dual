# Rebirth / prestige UI — meaningful reset, stable scene

Rebirth is a consequential progression action. Make the tradeoff clear before celebrating it. Never assume every simulator resets the same things; derive reset/preserve rules and multipliers from the game's actual data.

## Composition

Use a bounded panel with a bold title and one focused hero scene. Suggested desktop: left illustration stage ~40%, right requirements and outcome ~60%; mobile stacks the stage above details. Keep important information above the primary action, not buried in tiny tooltips.

Show current rebirth count → next rebirth count, actual required currency or level, progress toward requirement, exact current and next multiplier (if applicable), what resets, and what remains. Example only: `12 → 13 rebirths`, `2.2× → 2.4× earnings`, `75,000 / 100,000 coins`, reset coins/upgrades, keep pets. Never hardcode this example into a different game's mechanics. Label temporary versus permanent benefits. Use a simple two-column before/after summary with aligned numbers and explicit text.

## Art layers and motion

```
HeroStage (fixed)
  Environment (static temple, lab, portal room)
  PortalBack (stationary, optional subtle opacity change)
  HeroSubjectRig (independent orb/emblem/character)
  Halo (own scale/opacity)
  GroundShadow (independent)
  ForegroundParticles (pooled, only on confirmed success)
Progress / Requirements / CTA (outside stage, fixed)
```

At idle use static art by default; an optional very slow low-amplitude subject float may run only while visible, reduced motion off. Do not float the entire panel, background, or requirement labels. Hover/focus on the CTA brightens the CTA and can lift the subject 4–6 px; press compresses button visual only. Progress fills from a fixed left anchor. On crossing eligibility, reveal a small checkmark and update label; avoid re-celebrating on every UI refresh.

## Action states

Locked: progress and missing requirement, explicit reason. Eligible: clear Rebirth button. Confirming: show reset/preserve and expected gain again. Pending: disabled duplicate action, fixed-size busy indicator. Success: update authoritative balance, multiplier and count first; then play celebration. Failure: no invented gain; clear explanation and retry. Server validates eligibility and applies the reset/benefits atomically; client never decides final result. Avoid duplicate execution and stale state. Closing a panel mid-request is not a cancellation unless explicitly supported.

## Confirmed celebration cue sheet

| Time after actual success | Visual behavior |
|---|---|
| 0–100 ms | Lock in confirmed values; CTA changes to completed/check state |
| 100–230 ms | Subject draws inward slightly (scale ~0.94), halo brightens |
| 230–420 ms | Subject expands to ~1.10; limited ring/particles originate at subject |
| 420–650 ms | Subject settles back toward 1.00; particles fade; new multiplier becomes prominent |
| 650–850 ms | All art returns to stable rest; new totals remain readable |

The background and panel bounds remain stable throughout, just like holding a scene steady while loose objects animate. Use an optional Skip/Close; the reward is already applied and is not contingent on waiting for animation. Reduced motion uses a short fade/check and updated summary, no flash. Do not use full-screen white strobe, camera shake, or a forced multi-second delay for an ordinary rebirth.

## Test

Check insufficient/exact/excess currency, changed eligibility while modal is open, rapid duplicate requests, server rejection, successful reset, preserved items, new multiplier, mobile text wrapping, panel interruption, reduced motion and reconnect. Verify the values against the real game economy, not demo numbers.

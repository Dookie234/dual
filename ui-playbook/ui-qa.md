# UI QA — definition of done

Use as a review checklist. Not every test applies to every screen; explicitly mark not applicable or untested, never silently assume success. Screenshots alone cannot verify motion or transactions.

## Visual checks

- [ ] Clear primary action, readable hierarchy and coherent existing game style.
- [ ] Consistent margins, gaps, corner radii, icon weight, typography and alignment.
- [ ] Text/price/action visible over real artwork, no clipped long labels.
- [ ] Stationary backdrop and hitbox on item hover; only foreground rig moves.
- [ ] No sibling motion, grid reflow or scroll jump caused by hover.
- [ ] Missing assets have stable, honest fallbacks; no invented IDs.
- [ ] Rarity and state remain clear without color alone.

## Motion checks

- [ ] Compare idle, mid-hover, settled hover, and exit frames.
- [ ] Rapid enter/leave and crossing between cards return cleanly to rest.
- [ ] Repeated press, focus changes, panel close/reopen mid-animation work.
- [ ] Touch never needs hover; controller focus visible and actionable.
- [ ] Reduced motion disables translation, shake, decorative particles and loops while retaining functional feedback.
- [ ] Background artwork, price, CTA and layout are unchanged when subject hover is meant to be local.
- [ ] Hidden screens stop decorative animations; no stale callbacks reopen panels.

## Layout and accessibility

- [ ] Test 1920×1080, 1366×768, 1024×768, 390×844 and landscape phone when supported; also actual Roblox device emulator / devices where possible.
- [ ] Safe areas, top bar, gameplay controls, keyboard and scrolling coexist.
- [ ] Reasonable readable text and touch targets; focus order and back/close predictable.
- [ ] Long labels, large currency amounts, empty and dense lists work.
- [ ] Modals do not trap input or leave invisible blockers behind.

## Real behavior

- [ ] All buttons connect to intended actions or are explicitly unavailable with a reason.
- [ ] Pending, failure, canceled, success, empty and locked states work.
- [ ] Server verifies price, eligibility, ownership, rewards, balances and replays.
- [ ] Rapid activation does not duplicate purchases, grants, rebirths or claims.
- [ ] Timeouts, late responses, close/reopen and reconnect reconcile authoritative state.
- [ ] Robux uses official prompt; no fake scarcity, purchase pressure or misleading values.

## Performance and lifecycle

- [ ] Check repeated screen open/close for leaked events, timers and UI instances.
- [ ] Cancel stale tweens and callbacks on recycle; no per-frame loop for every card.
- [ ] Profile real device or Studio representative workload, including scrolling dense inventory and multiple images. Report observed performance, not fabricated FPS.
- [ ] Test art-stage clipping, layering, scaling and fixed input hit targets.

## Report template

```
Screen / commit:
Devices and environment:
Actual tests run:
Visual evidence (paths):
Observed issues and fixes:
Untested / blocked:
Claude review:
Codex review:
```

A screen is ready when the intended user can complete the task reliably and its design feels deliberate at rest and in motion. If native Studio or a second agent is unavailable, state that explicitly instead of inventing validation.

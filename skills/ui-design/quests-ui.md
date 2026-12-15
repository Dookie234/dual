# Quests, achievements and reward UI

Use a clear list with optional tabs for daily, weekly, story and completed if the game actually has them. Quest rows have stable icon/illustration stage, title, short objective, progress text and bar, reward and action. Sort by useful player intent without reordering while the player is pressing a button. Do not use fictional timers or urgency.

## Visual states

Not started, in progress, complete/claimable, claiming, claimed, expired (if real), and error. Completed is not synonymous with claimed. Always show exact requirement and progress. For multiple objectives, show individual checks; do not mark quest done prematurely. Rewards list actual amounts and types. A clear claim action appears when eligible; do not auto-open another purchase prompt.

## Motion and layout

Hover/focus can lift the quest icon only 3–4 px; the background and row stay fixed. Progress track and text keep consistent width. When objective changes, animate progress from last value to real value. On confirmed claim, animate a check or tiny reward icon flight within a separate overlay (do not duplicate displayed currency grant); the row remains the same height while label changes from Claim to Claimed. If sorting moves a row, do so after action settles or on explicit refresh, preserving focus. A complete reward summary uses a small stagger if helpful, reduced-motion alternative and immediate dismissal.

## Real state

Use server-confirmed objective progress, eligibility and reward grants, idempotent claim operations, and authoritative reset/expiry timestamps where relevant. A claim request that fails preserves the claimable state. Claim All validates the actual eligible set server-side and reports partial results honestly. Do not display fake daily countdowns, streak threats, hidden prerequisites, or pressure language. Keep a quiet empty state and explain when quests actually reset.

## Test

Check zero/full/over-target progress, two objectives, repeated claim, stale update, claim failure, multiple results, expired quest, missing asset, no quests, long description, mobile scroll and controller focus. Verify balances and rewards once, not twice.

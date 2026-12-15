# Feedback UI — honest state changes

Use one reusable feedback system for loading, success, failure and transient notices. Feedback should be proportionate: a routine equip needs a small check; a major confirmed achievement may deserve a short celebration. Never use decoration to conceal a failure or delay an action.

## State contract

- Idle/ready: normal action.
- Pending: explicit label/spinner in stable-size container; block duplicates, not all unrelated UI.
- Success: actual confirmed result and meaningful updated data; optionally animate icon or highlight.
- Failed: plain-language reason, safe retry where appropriate, preserve valid previous state.
- Canceled: distinguish user cancellation from failure; no shame, pressure or fake purchase.
- Unknown/interrupted: reconcile server state before retrying potentially completed transactions.

Use request IDs and screen generation IDs; old callbacks cannot mutate a new card/session. Server owns grants, costs and progression. If optimistic UI is used for reversible actions, reconcile with actual result and explain failure; don't optimistically grant money or irreversible rewards.

## Toasts

Use a small stable-width stack near a safe screen edge, avoiding important gameplay HUD. Enter 180–220 ms (small translate/fade), hold long enough to read (typically 2.5–4 seconds, longer for important content), exit 120–160 ms. Limit simultaneous toasts, merge repetitive events and cap queue length. Persistent failures or important transaction results also appear in the relevant screen; do not rely on a disappearing toast alone. Icons and text communicate semantic state, color is secondary. Allow dismissal, pause/extend where needed. No toast should consume gameplay input outside its own controls.

## Skeletons and loading

Reserve final geometry; use low-contrast placeholder shapes and subtle bounded shimmer while an actual request runs. Crossfade loaded content without jumping layout. A short request need not show a spinner that flashes briefly. For long work, provide accurate status, actual progress only if measured, retry/cancel where meaningful. Stop hidden animation and handle timeouts. Never fake progress with a timer.

## Success, errors and numbers

Checkmark: fixed icon box, short reveal, readable text. Error: optional decaying shake of relevant field visual (not entire screen) and explicit message. No red-only meaning. Currency or counter: authoritative value updates, display interpolation bounded and coalesced, reserved width. For a major success, keep scene background still, animate isolated subject or reward, and settle promptly; allow skip. Reduced motion removes particles, shake and unnecessary translation; keeps labels and state.

## Test

Simulate slow response, duplicate click, error, partial result, stale response, canceled purchase, reconnect, multiple toasts, hidden UI and reduced motion. Verify no fake completion, duplicate grant, permanent busy state, or lost critical message.

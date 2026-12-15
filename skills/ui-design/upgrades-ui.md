# Upgrades and skill-tree UI

The player should understand what an upgrade changes, what it costs, whether it is available, and what comes next. Use data-driven requirements, formulas and levels rather than invented progression mechanics.

## Layout

For simple upgrades, use consistent rows or cards with icon/subject, upgrade name, current level/max level, current effect → next effect, cost, and action. For skill trees, use a stable canvas with actual dependency lines, nodes and a detail panel. Pan/zoom only the tree canvas, not the surrounding HUD or action panel. On touch provide predictable gestures and accessible alternatives to tiny nodes. Do not fill the screen with unrelated gradients.

## Motion

Each icon/subject sits in a stationary stage; hover scales only the icon/subject to 1.06 and lifts ~3 px. Keep cost, button, level, dependency links and siblings stable. When selecting a skill, move an outline or detail panel indicator; do not relocate the node. On confirmed upgrade, interpolate the effect display, animate the level pip or small check, and fill the affected segment from its anchor. Animate dependency lines only when an actual prerequisite unlocks. A max-level state uses clear `Maxed` text and no fake purchase button. Reduced motion simply changes the state.

## Actions and state

Support Available, Insufficient currency, Locked prerequisite, Pending, Maxed, Failed. Provide actual missing amounts or prerequisite names. Confirm expensive/irreversible changes when appropriate. For Buy Max, preview actual quantity and total cost, including increasing prices and caps; compute or verify on the server. Do not send a burst of separate client requests as a substitute for a validated bulk action. Server handles currency and upgrade application atomically, rejects duplicates, and returns real resulting levels/effects. Client reconciles after failures or concurrent changes.

## Testing

Test exact funds, scaling prices, max level, impossible prerequisites, data refresh, multiple clicks, concurrent upgrades, failure, bulk result, touch navigation, tree focus and zoom. At every moment cost and effect remain readable and truthfully represent the current authoritative state.

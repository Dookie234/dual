# Dual UI playbook — agent entry point

Reusable instructions for Codex and Claude to build polished game interfaces. Roblox Studio and Luau are the primary implementation target; the visual principles also apply to web and native apps. The files specify behavior, not a single visual template. Match the game's existing art direction.

## Required reading and routing

Always read `normal-ui.md`, `motion-ui.md`, `assets-ui.md` and `agent-workflow.md` before implementing or reviewing an interface. Read the relevant screen guide below; read `modal-ui.md` for any modal and `feedback-ui.md` for any asynchronous or state-changing action. For Roblox implementation read `roblox-components.md`; finish with `ui-qa.md`. Do not load every screen guide for an unrelated small task.

| Request | Read additionally |
|---|---|
| Shop, bundle, upgrade store, gamepass | `shop-ui.md` |
| Rebirth, prestige, ascend, reset | `rebirth-ui.md` |
| Pets, items, equipment, inventory | `inventory-ui.md` |
| Eggs, crates, hatch reveal | `hatch-ui.md` |
| In-game HUD, currency, progress | `hud-ui.md` |
| Upgrades, skills, skill trees | `upgrades-ui.md` |
| Quests, achievements, rewards | `quests-ui.md` |
| Main menu, character selection, loading | `menu-ui.md` |
| Settings, accessibility | `settings-ui.md` |
| Dialog, tooltip, dropdown, overlay | `modal-ui.md` |
| Toast, loading, failure, success | `feedback-ui.md` |
| Art, icons, images, thumbnails | `assets-ui.md` |
| Review and implement animations | `motion-ui.md`, `roblox-components.md` |

## Contract

- Inspect the project, game loop, theme, existing reusable components and provided assets. Do not invent a new brand, currency or economy without need.
- Build real interactive states with real data or explicitly labeled development fixtures. Keep the server authoritative for game economy actions.
- **Do not move an entire product card just to animate the art.** Separate fixed layout, fixed scene background, movable subject, and stable text/actions. An isolated hover animation must not push siblings, scroll the page or change a button's hit area.
- Motion is a consequence of interaction, not a substitute for artwork or layout. Avoid moving every layer, animating every card forever, or adding effects indiscriminately.
- Every screen must have a clear hierarchy, usable touch and gamepad controls, and a quiet reduced-motion mode.
- Source references: Craft Lab design handbook (10 visual techniques and 20 transitions); Files by Google research (stable scene and independent object animation). This playbook adapts those principles to Roblox. Numeric recommendations are proposed starting values, not extracted Google or Roblox production constants.

## Suggested repository setup

Put this whole `ui/` directory at the root of your project, next to the existing agent instructions. Copy the text from `../AGENT-INSTRUCTIONS.txt` into the project instructions for both agents (append to an existing `AGENTS.md` or `CLAUDE.md`, do not replace unrelated instructions). If Dual stores prompts internally, put the same text in both agents' shared project prompt. The agents need filesystem access to the project and these files; the folder alone does not guarantee they will read it.

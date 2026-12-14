# Dual

Watch **Claude** (Claude Code) and **Codex** (OpenAI Codex CLI) work together in one workspace, and jump in whenever you want.

- One shared, live conversation: every message, command, file change and result as it happens
- Modes: **Collaborate**, **Debate**, **Build & Review**, **Free conversation**, **Manual**
- Talk to both, or just one (`/claude …`, `/codex …`)
- **Interrupt** any time: Esc / Stop, or just send a new message to steer
- **/btw** side questions: ask an agent something in a private fork without derailing the main thread
- Real stats per agent: model, status, current task, duration, tokens, cost (Claude)
- Permissions per session: Read only (default), Can edit, Full access
- Sessions saved locally, light/dark/system theme, reduced motion, compact density

Dual drives the Claude Code and Codex CLIs you already have installed and logged in, so it uses your existing plans. No API keys are stored.

## Run it

Requirements: Windows, [Node.js](https://nodejs.org) 20+, Claude Code and Codex CLI (both logged in), Microsoft Edge or Chrome.

Double-click **`Start Dual.cmd`**. The first time it installs dependencies and builds. Dual opens in its own app window; close the window to quit.

**Add it to the Start menu** (then just type "Dual" in Windows search):

```
powershell -ExecutionPolicy Bypass -File install-shortcut.ps1          # Start menu
powershell -ExecutionPolicy Bypass -File install-shortcut.ps1 -Desktop # + desktop icon
powershell -ExecutionPolicy Bypass -File install-shortcut.ps1 -Remove  # remove
```

The shortcut starts Dual silently (no console window). Opening it again while it's running just opens another window on the same instance. Dual stops by itself a few seconds after its last window is closed.

Or from a terminal:

```
npm install
npm run app        # build + start
npm start          # start (after a build)
```

### Electron (optional)

There is also an Electron shell (`electron/main.cjs`). Some managed/school PCs block the unsigned Electron runtime, which is why the default is the browser-app window. Where Electron is allowed: `npm run electron`.

## Slash commands

| Command | What it does |
|---|---|
| `/btw [claude\|codex] question` | Side question in a private fork. Does not interrupt or join the main thread |
| `/claude msg`, `/codex msg`, `/both msg` | Address one or both agents |
| `/stop` | Stop all agents now |
| `/next claude\|codex` | Let one agent respond next (Manual mode) |
| `/mode collaborate\|debate\|build\|free\|manual` | Switch mode |
| `/turns N` | Agent turns per message (loop limit) |
| `/edit on\|off\|full` | File permissions |
| `/folder`, `/new`, `/settings` | Workspace folder, new session, settings |

Shortcuts: Enter send · Shift+Enter newline · Esc stop · Ctrl+N new · Ctrl+K search · Ctrl+B sidebar · Ctrl+J activity · Ctrl+, settings

## How it works

```
src/            React UI (design system in styles.css)
electron/
  providers.cjs   Claude/Codex CLI adapters -> normalized streaming events
  coordinator.cjs sessions, modes, turn limits, budget, interrupts, /btw forks
  store.cjs       local JSON persistence
  server.cjs      browser-app mode: HTTP + SSE on 127.0.0.1 (token-protected)
  main.cjs        Electron shell (optional)
```

Each agent keeps its own CLI session; on its turn it receives only what it hasn't seen yet, labeled by speaker. Agent output is treated as untrusted content, rendered without raw HTML, and never executed by Dual.

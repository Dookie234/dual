# Dual

Watch **Claude** (Claude Code) and **Codex** (OpenAI Codex CLI) work together in one workspace, and jump in whenever you want.

- One shared, live conversation: every message, command, file change and result as it happens
- Modes: **Collaborate**, **Debate**, **Build & Review**, **Free conversation**, **Manual**, **Goal**, **Loop**
- **/goal**: they split the goal (who owns which files), build their parts **in parallel**, then cross-check each other, in rounds, until both confirm it is done. Needs "Can edit".
- **/loop**: they take turns until the goal is done and both agents confirm it
- Model + effort picker next to Permissions (and Codex Fast mode), paste images into the chat
- **Skills**: folders with a `SKILL.md` (same format as Claude Code skills). Both agents see the list and open a skill when a request fits it, or when you start a message with `/skill-name`. Ships with `/ui-design` ([skills/ui-design](skills/ui-design/SKILL.md), 18 UI guides: shop, HUD, inventory, hatching, menus, Roblox components...). Add a skill folder, write a new one, or turn skills on and off in Settings → Skills.
- **Automatic updates**: every time Dual opens it checks this repository's latest release, downloads the installer, verifies its SHA-256 against the checksum GitHub publishes, and installs it (the old version is kept and restored if anything fails). The window reconnects to the new version by itself. Dual never restarts while an agent is working without asking. Turn it off in Settings → Updates.
- Pick who answers first (Claude or Codex); in Manual mode the starter answers, then you choose who goes next
- Talk to both, or just one (`/claude …`, `/codex …`)
- **Interrupt** any time: Esc / Stop, or just send a new message to steer
- **/btw** side questions: ask an agent something in a private fork without derailing the main thread
- Real stats per agent: model, status, current task, duration, tokens
- **Usage limits**: 5-hour and weekly usage rings for both Claude and Codex, with reset times
- Fast turns: Claude and Codex stay running between turns (Codex via its app-server), so there is no startup delay and Codex streams live
- Permissions per session: Read only (default), Can edit, Full access
- Sessions saved locally, light/dark/system theme, reduced motion, compact density

Dual drives the Claude Code and Codex CLIs you already have installed and logged in, so it uses your existing plans. No API keys are stored.

## Install (Windows)

1. Download **DualSetup.exe** from the [latest release](../../releases/latest) and run it.
   Windows SmartScreen may warn because the exe isn't code-signed: click **More info → Run anyway**.
2. Type **Dual** in Windows search to open it.

Setup installs for your user only (no admin needed) into `%LOCALAPPDATA%\Programs\Dual`:

- the Dual app, a Start menu shortcut (optional desktop icon) and an entry in **Settings → Apps** to uninstall it
- Node.js, only if you don't already have Node 20+ (a private copy, downloaded from nodejs.org and checked against its official checksum)
- the **Claude ↔ Codex MCP bridge** ([claude-codex-bridge](https://github.com/Dookie234/claude-codex-bridge)), so Claude Code and Codex can also ask each other from their own terminals. Your other MCP servers and settings are kept (skip it with `DualSetup.exe --no-bridge`)

You also need [Claude Code](https://docs.claude.com/en/docs/claude-code) and [Codex CLI](https://github.com/openai/codex), installed and logged in, plus Microsoft Edge or Chrome (Dual opens in an app window). Run setup again to update; your sessions are kept in `%APPDATA%\Dual`.

Build the installer yourself: `powershell -ExecutionPolicy Bypass -File installer\build.ps1` → `release\DualSetup.exe`.

## Run from source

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

## Link with a friend (over Tailscale)

Connect your Dual to a friend's. You each keep your own chats and your own Claude and Codex (on your own accounts), and:

- **You see each other's chats**, older ones too, live and read-only, under "<name>'s chats" in the sidebar.
- **You can write in your friend's chats** (and they in yours): their agents answer there, and you both see it live.
- **Your agents can read your friend's chats** (Dual keeps read-only Markdown copies for them) and **ask your friend's agents questions**, for example "ask Sam's Codex what it changed in the shop". The question shows up in your friend's chat, their agent answers, and your agent continues with the answer.

How to link:
1. Both of you install [Tailscale](https://tailscale.com) and join the same tailnet.
2. One of you clicks the **radio icon** (top right), enters a name, clicks **Create invite code** and sends the code.
3. The other clicks the radio icon, pastes the code and clicks **Join**.

Safety:
- The host's Dual listens only on its Tailscale address, and every request needs the secret from the invite code.
- Switches for: letting your friend see your chats, letting their agents ask yours, and letting your agents edit files when answering (off by default: they read and reply only).
- Your files, attachments and command output stay on your PC; your friend sees message text and step names (local paths shortened to file names).
- Disconnecting deletes the copies of your friend's chats from your PC.
- If your friend can't connect (for example a school PC that blocks incoming connections), let them invite you instead.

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

## Remote control from your phone (Android)

1. Put the phone on the same Wi-Fi as the PC. (Or, to use it from anywhere, choose Tailscale in Settings → Remote and install [Tailscale](https://tailscale.com) on both.)
2. Install **Dual Remote** on the phone: download [DualRemote.apk](https://github.com/Dookie234/dual/releases/latest/download/DualRemote.apk) (allow installing from your browser when Android asks).
3. On the PC: Dual → Settings → **Remote** → turn on *Allow remote control* → **Show QR code**.
4. Open Dual Remote on the phone and tap **Scan QR code**.

You get your chats, your friend's chats (when you are linked), and you can send prompts, stop and steer the agents. Each phone has its own key; remove a phone in Settings → Remote to cut it off. The first time, Windows may ask to allow Node.js through the firewall: allow it, or phones can't connect over Wi-Fi.

## Remote control from an iPhone

**Quickest (no install):** scan the QR code from Settings → Remote with the iPhone camera, open it in Safari, then Share → **Add to Home Screen**. Dual opens full screen like an app.

**The Dual Remote app (IPA):** Apple only installs apps signed with an Apple ID, so the IPA is unsigned and you sign it while installing:
1. Download [DualRemote.ipa](https://github.com/Dookie234/dual/releases/latest/download/DualRemote.ipa).
2. Install it with [Sideloadly](https://sideloadly.io) (Windows/Mac, iPhone on a cable) or AltStore, signing in with your Apple ID.
3. On the iPhone: Settings → General → VPN & Device Management → trust your Apple ID. On iOS 16+, also turn on Settings → Privacy & Security → Developer Mode.
4. Open Dual Remote, tap Scan QR code, and allow Local Network access when asked.

With a free Apple ID the app must be re-signed every 7 days (Sideloadly/AltStore can refresh it).

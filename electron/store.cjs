// Local persistence: one JSON file per session + settings.json, in the app's userData folder.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SETTINGS = {
  appName: 'Dual',
  theme: 'system',            // light | dark | system
  reducedMotion: false,
  density: 'comfortable',     // comfortable | compact
  models: { claude: '', codex: '' },           // '' = CLI default
  efforts: { claude: '', codex: '' },          // '' = model default
  tiers: { codex: '' },                        // Codex speed: 'priority' = Fast, 'default' = standard, '' = Codex config
  instructions: { claude: '', codex: '' },      // extra per-agent instructions
  mode: 'collaborate',        // collaborate | debate | build-review | free | manual
  target: 'both',             // both | claude | codex
  startAgent: 'claude',
  builder: 'codex',
  maxTurns: 4,                // agent turns per user message (automatic modes)
  goalMaxTurns: 30,           // safety limit for /goal loops
  stopOnFinal: true,
  permission: 'read',         // read | edit | full
  maxCostUsd: 0,              // 0 = no limit (Claude reports cost; Codex does not)
  contextChars: 12000,        // max characters of other messages passed per turn
  workspaceRoot: '',          // default parent folder for new session workspaces
  autoUpdate: true,           // download and install updates from GitHub automatically
  skillsOff: [],              // names of skills the user turned off
  displayName: '',            // your name in shared chats ('' = Windows user name)
  sharePort: 47821,           // port for hosting shared chats (Tailscale address only)
};

class Store {
  constructor(dir) {
    this.dir = dir;
    this.sessionsDir = path.join(dir, 'sessions');
    fs.mkdirSync(this.sessionsDir, { recursive: true });
    this.settingsFile = path.join(dir, 'settings.json');
    this.timers = new Map();
  }

  loadSettings() {
    try {
      const s = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8'));
      return { ...DEFAULT_SETTINGS, ...s, models: { ...DEFAULT_SETTINGS.models, ...s.models }, efforts: { ...DEFAULT_SETTINGS.efforts, ...s.efforts }, tiers: { ...DEFAULT_SETTINGS.tiers, ...s.tiers }, instructions: { ...DEFAULT_SETTINGS.instructions, ...s.instructions } };
    } catch { return { ...DEFAULT_SETTINGS }; }
  }

  saveSettings(s) { this.atomicWrite(this.settingsFile, JSON.stringify(s, null, 2)); }

  loadLimits() { try { return JSON.parse(fs.readFileSync(path.join(this.dir, 'limits.json'), 'utf8')); } catch { return {}; } }
  saveLimits(l) { try { this.atomicWrite(path.join(this.dir, 'limits.json'), JSON.stringify(l)); } catch {} }

  loadSessions() {
    const out = [];
    for (const f of fs.readdirSync(this.sessionsDir)) {
      if (!f.endsWith('.json')) continue;
      try { out.push(JSON.parse(fs.readFileSync(path.join(this.sessionsDir, f), 'utf8'))); } catch {}
    }
    return out;
  }

  saveSession(session, immediate = false) {
    const write = () => {
      this.timers.delete(session.id);
      this.atomicWrite(path.join(this.sessionsDir, session.id + '.json'), JSON.stringify(session));
    };
    clearTimeout(this.timers.get(session.id));
    if (immediate) write(); else this.timers.set(session.id, setTimeout(write, 400));
  }

  deleteSession(id) {
    clearTimeout(this.timers.get(id));
    try { fs.unlinkSync(path.join(this.sessionsDir, id + '.json')); } catch {}
  }

  atomicWrite(file, data) {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, data, 'utf8');
    fs.renameSync(tmp, file);
  }
}

module.exports = { Store, DEFAULT_SETTINGS };

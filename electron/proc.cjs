// Process helpers: find CLIs, spawn them with a clean env, kill whole trees on Windows.
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const isWin = process.platform === 'win32';

function findExe(name, fallbacks = []) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const exts = isWin ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const d of dirs) {
    for (const e of exts) {
      const p = path.join(d, name + e);
      try { if (fs.statSync(p).isFile()) return p; } catch {}
    }
  }
  for (const f of fallbacks) { try { if (fs.statSync(f).isFile()) return f; } catch {} }
  return null;
}

const home = os.homedir();
const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
const roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');

function claudePath() {
  return findExe('claude', [path.join(home, '.local', 'bin', isWin ? 'claude.exe' : 'claude'), path.join(roaming, 'npm', 'claude.cmd')]);
}
function codexPath() {
  return findExe('codex', [path.join(local, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'), path.join(roaming, 'npm', 'codex.cmd')]);
}

function agentEnv() {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  delete env.ELECTRON_RUN_AS_NODE;
  // Agents inside Dual already talk to each other: make the claude-codex-bridge MCP refuse nested calls.
  env.CC_BRIDGE_DEPTH = '99';
  return env;
}

/**
 * npm installs CLIs as .cmd shims that run "node <package>\cli.js". Running those through cmd.exe
 * breaks long arguments (8 KB limit) and arguments with line breaks, so start node directly.
 */
const shimCache = new Map();
function resolveShim(exe) {
  if (shimCache.has(exe)) return shimCache.get(exe);
  let out = null;
  try {
    const text = fs.readFileSync(exe, 'utf8');
    const m = /"%(?:~?dp0%?|dp0%)\\?([^"%]+\.(?:c?js|mjs))"/i.exec(text);
    if (m) {
      const dir = path.dirname(exe);
      const script = path.join(dir, m[1]);
      const localNode = path.join(dir, 'node.exe');
      const node = fs.existsSync(localNode) ? localNode : (findExe('node') || process.execPath);
      if (fs.existsSync(script)) out = { node, script };
    }
  } catch {}
  shimCache.set(exe, out);
  return out;
}

/** Spawn a CLI. Real .exe files run directly; npm .cmd shims run their node script directly when possible. */
function spawnCli(exe, args, { cwd } = {}) {
  if (isWin && /\.cmd$/i.test(exe)) {
    const r = resolveShim(exe);
    if (r) return spawn(r.node, [r.script, ...args], { cwd, env: agentEnv(), windowsHide: true });
  }
  const shim = isWin && /\.(cmd|bat)$/i.test(exe);
  const quote = (a) => (/[\s"&|<>^]/.test(a) ? '"' + a.replace(/"/g, '""') + '"' : a);
  const child = shim
    ? spawn(`"${exe}" ${args.map(quote).join(' ')}`, { cwd, env: agentEnv(), shell: true, windowsHide: true })
    : spawn(exe, args, { cwd, env: agentEnv(), windowsHide: true });
  return child;
}

function killTree(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  if (isWin) {
    try { execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {}); } catch {}
  } else {
    try { child.kill('SIGTERM'); } catch {}
  }
}

/** Split a stream into lines, calling onLine for each complete one. */
function lineReader(onLine) {
  let buf = '';
  return {
    push(chunk) {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        if (line.trim()) onLine(line);
      }
    },
    flush() { if (buf.trim()) onLine(buf); buf = ''; },
  };
}

function runSimple(exe, args, timeoutMs = 20000) {
  return new Promise((resolve) => {
    if (!exe) return resolve({ ok: false, out: 'not found' });
    let out = '';
    const c = spawnCli(exe, args);
    const t = setTimeout(() => killTree(c), timeoutMs);
    c.stdout.on('data', (d) => (out += d));
    c.stderr.on('data', (d) => (out += d));
    c.on('error', (e) => { clearTimeout(t); resolve({ ok: false, out: e.message }); });
    c.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, out: out.trim() }); });
    c.stdin.end();
  });
}

module.exports = { claudePath, codexPath, spawnCli, killTree, lineReader, runSimple, isWin };

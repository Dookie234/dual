// Browser-app mode: runs Dual's backend with plain Node and opens the UI in a frameless
// Edge/Chrome app window. No Electron needed.
//   node electron/server.cjs            start + open window
//   node electron/server.cjs --no-open  start only (prints the URL)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { Store } = require('./store.cjs');
const { Coordinator } = require('./coordinator.cjs');
const { Updater } = require('./updater.cjs');
const { createApi } = require('./api.cjs');
const { Link } = require('./link.cjs');
const { Remote } = require('./remote.cjs');
const { shutdownAll } = require('./providers.cjs');

const ROOT = path.join(__dirname, '..', 'dist');
const DATA = process.env.DUAL_DATA_DIR || path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'Dual');
// After an automatic update the new server takes over the old port and token, so the open window
// simply reconnects (and reloads into the new version) instead of a second window opening.
const HANDOFF = (() => {
  if (process.env.DUAL_PORT || process.env.DUAL_TOKEN) return null;
  try {
    const f = path.join(process.env.DUAL_DATA_DIR || path.join(process.env.APPDATA || require('node:os').homedir(), 'Dual'), 'update-handoff.json');
    const h = JSON.parse(fs.readFileSync(f, 'utf8'));
    fs.unlinkSync(f);
    if (Date.now() - h.at < 10 * 60 * 1000 && /^[0-9a-f]{48}$/.test(h.token) && Number.isInteger(h.port)) return h;
  } catch {}
  return null;
})();
const TOKEN = process.env.DUAL_TOKEN || (HANDOFF && HANDOFF.token) || crypto.randomBytes(24).toString('hex');
const MIME = { '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.json': 'application/json', '.ico': 'image/x-icon' };

const clients = new Set();
function emit(ev) { const data = `data: ${JSON.stringify(ev)}\n\n`; for (const res of clients) res.write(data); }

// ------------------------------------------------------------ native dialogs via PowerShell (Windows)
function ps(script) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { windowsHide: true, maxBuffer: 1 << 20 }, (err, out) => resolve(err ? '' : String(out).trim()));
  });
}
const FORMS = 'Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true; ShowInTaskbar=$false; WindowState="Minimized"};';
const host = {
  version: require('../package.json').version,
  emit,
  pickFiles: async () => {
    if (process.platform !== 'win32') return [];
    const out = await ps(`${FORMS} $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Multiselect = $true; if ($d.ShowDialog($f) -eq 'OK') { $d.FileNames -join "\`n" }`);
    return out ? out.split(/\r?\n/).filter(Boolean) : [];
  },
  pickFolder: async () => {
    if (process.platform !== 'win32') return null;
    const out = await ps(`${FORMS} $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.ShowNewFolderButton = $true; if ($d.ShowDialog($f) -eq 'OK') { $d.SelectedPath }`);
    return out || null;
  },
  openPath: async (p) => { spawn(process.platform === 'win32' ? 'explorer.exe' : 'xdg-open', [p], { detached: true, stdio: 'ignore' }).unref(); return ''; },
  theme: (mode) => mode === 'dark' ? true : mode === 'light' ? false : null, // null = let the page use prefers-color-scheme
};

let coord = null;
let api = null;
let updater = null;
let link = null;
let remote = null;
// What a paired phone may not do: these open windows or dialogs on the PC, or manage phone pairing.
const REMOTE_BLOCKED = new Set(['pickFiles', 'pickFolder', 'openPath', 'openFile', 'addSkillFolder', 'remoteSet', 'remoteAdd', 'remoteRemove']);

/** Before an update: hand the port and token to the next server, stop the agents cleanly and save everything. */
async function prepareForUpdate() {
  coord.blocked = 'Dual is restarting to install an update.'; // no new agent turns from here on
  fs.writeFileSync(path.join(DATA, 'update-handoff.json'), JSON.stringify({ port: server.address().port, token: TOKEN, at: Date.now() }));
  const waits = [...coord.runs.keys()].map((id) => coord.stopAndWait(id));
  await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 5000))]);
  coord.saveAll();
}

// ------------------------------------------------------------ HTTP
function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = ''; req.setEncoding('utf8');
    req.on('data', (c) => { b += c; if (b.length > 40e6) req.destroy(); });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : []); } catch (e) { reject(e); } });
  });
}

/** dev: a paired phone (remote control over Tailscale), or undefined for this PC's own window. */
async function handle(req, res, dev) {
  const url = new URL(req.url, 'http://localhost');
  // DNS-rebinding guard: the PC's window only uses our own loopback host. (Phones are checked by key.)
  if (!dev && !/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || '')) { res.writeHead(403); return res.end(); }

  if (url.pathname.startsWith('/api/')) {
    if (!api) { res.writeHead(503); return res.end(); }
    const tok = req.headers['x-dual-token'] || url.searchParams.get('t');
    if (!dev && tok !== TOKEN) { res.writeHead(401); return res.end(); }
    if (url.pathname === '/api/bye') { if (!dev) lastBye = Date.now(); res.writeHead(204); return res.end(); } // window is really closing
    if (url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': ok\n\n');
      clients.add(res);
      if (dev) remote.track(res, dev);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }
    const name = url.pathname.slice(5);
    if (req.method !== 'POST' || !Object.prototype.hasOwnProperty.call(api, name)) { res.writeHead(404); return res.end(); }
    if (dev && REMOTE_BLOCKED.has(name)) { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'That only works on the PC.' })); }
    try {
      const args = await readBody(req);
      const result = await api[name](...(Array.isArray(args) ? args : []));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(result === undefined ? null : result));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: e.message }));
    }
  }

  // files agents link to in chats, shown inside Dual (token required). Never rendered as a page:
  // sandboxed, no sniffing, and HTML/SVG/scripts come back as plain text.
  if (url.pathname === '/files') {
    if (!dev && url.searchParams.get('t') !== TOKEN) { res.writeHead(401); return res.end(); }
    let f;
    try { f = coord.resolveFile(url.searchParams.get('s'), url.searchParams.get('p'), !!dev); }
    catch (e) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(e.message); }
    const ext = path.extname(f).toLowerCase();
    const IMG = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp' };
    const type = IMG[ext] || (url.searchParams.get('as') === 'text' ? 'text/plain; charset=utf-8' : 'application/octet-stream');
    const size = fs.statSync(f).size;
    res.writeHead(200, {
      'Content-Type': type, 'Content-Length': size, 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self'", 'Cache-Control': 'private, no-store',
      'Content-Disposition': (IMG[ext] || type.startsWith('text/') ? 'inline' : 'attachment') + '; filename="' + path.basename(f).replace(/[^\w. -]/g, '_') + '"',
    });
    return fs.createReadStream(f).pipe(res);
  }

  // pasted images, for thumbnails (token required; only files inside DATA/attachments)
  if (url.pathname.startsWith('/attachments/')) {
    if (!dev && url.searchParams.get('t') !== TOKEN) { res.writeHead(401); return res.end(); }
    const dir = path.join(DATA, 'attachments');
    const f = path.join(dir, path.basename(decodeURIComponent(url.pathname.slice(13))));
    if (!/\.(png|jpe?g|gif|webp)$/i.test(f) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()], 'Cache-Control': 'private, max-age=86400' });
    return fs.createReadStream(f).pipe(res);
  }

  // static files from dist/
  let p = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
  if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (url.pathname === '/' || !fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream', 'Cache-Control': p.endsWith('index.html') ? 'no-cache' : 'max-age=31536000, immutable' });
  fs.createReadStream(p).pipe(res);
}
const server = http.createServer((req, res) => { handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} }); });

// ------------------------------------------------------------ app window
function findBrowser() {
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  return candidates.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } });
}

function shutdown() {
  if (coord) for (const id of coord.runs.keys()) coord.stop(id);
  try { coord && coord.saveAll(); } catch {}
  try { updater && updater.stop(); } catch {}
  try { link && link.stopAll(); } catch {}
  try { remote && remote.stop(); } catch {}
  try { shutdownAll(); } catch {}
  try { const i = JSON.parse(fs.readFileSync(INSTANCE, 'utf8')); if (i.pid === process.pid) fs.unlinkSync(INSTANCE); } catch {}
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

const INSTANCE = path.join(DATA, 'instance.json');
const NO_OPEN = process.argv.includes('--no-open');

function openWindow(appUrl) {
  const browser = findBrowser();
  if (!browser) { spawn('cmd.exe', ['/c', 'start', '', appUrl], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); return; }
  const profile = path.join(DATA, 'window-profile');
  spawn(browser, [`--app=${appUrl}`, `--user-data-dir=${profile}`, '--window-size=1440,900', '--no-first-run', '--no-default-browser-check'], { detached: true, stdio: 'ignore' }).unref();
  startIconHelper();
}

// Edge gives --app windows a blurry 16 px taskbar icon; DualIcon.exe swaps in the sharp one from dual.ico.
let iconHelper = null;
function startIconHelper() {
  if (process.platform !== 'win32' || iconHelper) return;
  const exe = path.join(__dirname, '..', 'build', 'DualIcon.exe'), ico = path.join(__dirname, '..', 'build', 'dual.ico');
  if (!fs.existsSync(exe) || !fs.existsSync(ico)) return;
  let title = 'Dual'; try { title = (coord && coord.settings.appName) || 'Dual'; } catch {}
  try { iconHelper = spawn(exe, [ico, title, String(process.pid)], { detached: true, stdio: 'ignore', windowsHide: true }); iconHelper.unref(); iconHelper.on('exit', () => { iconHelper = null; }); } catch { iconHelper = null; }
}

/** If Dual is already running, open a window on it and return true. */
async function reuseRunning() {
  try {
    const i = JSON.parse(fs.readFileSync(INSTANCE, 'utf8'));
    process.kill(i.pid, 0); // throws if not alive
    const r = await fetch(`http://127.0.0.1:${i.port}/api/init`, { method: 'POST', headers: { 'X-Dual-Token': i.token, 'Content-Type': 'application/json' }, body: '[]', signal: AbortSignal.timeout(2000) });
    if (!r.ok) return false;
    if (!NO_OPEN) openWindow(`http://127.0.0.1:${i.port}/#t=${i.token}`);
    console.log(`Dual is already running on port ${i.port}`);
    return true;
  } catch { return false; }
}

// Quit when every Dual window has been closed (no live event streams for a while).
let everConnected = false;
let idleTimer = null;
let lastBye = 0;
const CLOSED_GRACE = 8000;             // window closed on purpose: stop soon
const LOST_GRACE = 30 * 60 * 1000;     // connection just dropped (sleep, network, frozen window): wait for it to come back
function watchLifetime() {
  if (NO_OPEN && !process.env.DUAL_WATCH) return; // DUAL_WATCH=1: test the lifetime rules without opening a window
  let lastTick = Date.now();
  let goneSince = 0;
  setInterval(() => {
    const now = Date.now();
    const slept = now - lastTick > 15000; // the PC was asleep: timers were frozen, don't count that time
    lastTick = now;
    if (clients.size > 0) { everConnected = true; goneSince = 0; return; }
    if (!goneSince || slept) goneSince = now;
    const closedOnPurpose = lastBye && lastBye >= goneSince - 10000; // goodbye arrives just before the connection closes
    const grace = !everConnected ? 90000 : closedOnPurpose ? CLOSED_GRACE : LOST_GRACE;
    if (now - goneSince > grace && !(coord && coord.runs.size && !closedOnPurpose)) { console.log('All windows closed, stopping Dual.'); shutdown(); }
  }, 1000);
}

(async () => {
  fs.mkdirSync(DATA, { recursive: true });
  if (!process.env.DUAL_PORT && await reuseRunning()) return process.exit(0);
  coord = new Coordinator(new Store(DATA), emit);
  updater = new Updater({
    dataDir: DATA, version: host.version, emit,
    isBusy: () => coord.runs.size > 0,
    settings: () => coord.settings,
    prepareRestart: prepareForUpdate,
    unblock: () => { coord.blocked = null; },
    exit: shutdown,
  });
  link = new Link(coord, DATA);
  coord.link = link;
  link.start();
  remote = new Remote(DATA, (req, res, dev) => { handle(req, res, dev).catch(() => { try { res.writeHead(500); res.end(); } catch {} }); }, emit);
  remote.start();
  api = createApi(coord, host, updater, link, remote);
  const started = () => {
    const port = server.address().port;
    const appUrl = `http://127.0.0.1:${port}/#t=${TOKEN}`;
    if (!process.env.DUAL_PORT) fs.writeFileSync(INSTANCE, JSON.stringify({ pid: process.pid, port, token: TOKEN }));
    console.log(`Dual is running at ${appUrl}`);
    if (!NO_OPEN) {
      if (HANDOFF && port === HANDOFF.port) {
        // the window from before the update reconnects by itself; open one only if it doesn't
        startIconHelper(); // it waits for the window by itself
        setTimeout(() => { if (clients.size === 0) openWindow(appUrl); }, 15000);
      } else openWindow(appUrl);
    }
    watchLifetime();
    if (!process.env.DUAL_NO_UPDATE) updater.start();
  };
  server.once('listening', started);
  // After an update the old server may still be letting go of the port: keep trying it for a while,
  // because the open window only knows that port. Only then fall back to a new port (and a new window).
  let tries = 0;
  const onError = (e) => {
    if (HANDOFF && e.code === 'EADDRINUSE') {
      if (++tries <= 40) { setTimeout(() => { server.once('error', onError); server.listen(HANDOFF.port, '127.0.0.1'); }, 500); return; }
      return server.listen(0, '127.0.0.1');
    }
    throw e;
  };
  server.once('error', onError);
  server.listen(Number(process.env.DUAL_PORT) || (HANDOFF && HANDOFF.port) || 0, '127.0.0.1');
})();

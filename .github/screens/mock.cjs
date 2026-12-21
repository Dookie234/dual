// A stand-in for Dual on the PC, with sample chats: serves the built web app and the API the phone apps use.
// Used by the screenshot workflows to compare the classic view and the native view on the same data.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_SETTINGS } = require('../../electron/store.cjs');

const DIST = path.join(__dirname, '../../dist');
const now = Date.now();
const settings = { ...DEFAULT_SETTINGS, theme: process.env.THEME || 'dark', permission: 'edit', maxTurns: 6 };
const stats = (n) => ({ messages: n, durationMs: 42000, lastDurationMs: 18400, inputTokens: 18234 * n, outputTokens: 2210 * n, costUsd: 0.0412 * n });
const sess = (id, title, extra = {}) => ({
  id, title, titleAuto: false, pinned: false, createdAt: now - 3600e3, updatedAt: now, cwd: 'C:\\Users\\you\\Dual\\' + id,
  mode: 'collaborate', target: 'both', permission: 'edit', starter: 'claude', goal: '', loopTurn: 0,
  models: { claude: 'opus', codex: '' }, efforts: { claude: '', codex: '' }, tiers: { codex: '' },
  agents: { claude: { sessionId: 'a', model: 'opus', stats: stats(2) }, codex: { sessionId: 'b', model: 'gpt-5.5', stats: stats(1) } },
  agentState: { claude: { state: 'idle', task: '' }, codex: { state: 'idle', task: '' } }, messages: [], ...extra,
});
const sessions = [
  sess('todo', 'To-do app in one HTML file', { messages: [
    { id: 'm1', role: 'user', text: 'Build a small, polished to-do app in a single HTML file. Claude, propose the structure; Codex, implement it.', status: 'done', createdAt: now - 600e3, target: 'both', attachments: ['C:\\Users\\you\\AppData\\Roaming\\Dual\\attachments\\sketch.png'] },
    { id: 'm2', role: 'claude', model: 'opus', status: 'done', createdAt: now - 590e3, meta: { durationMs: 18400, inputTokens: 18234, outputTokens: 2210, costUsd: 0.0412 },
      text: "## Plan\n\nHere's a simple structure for **one file**:\n\n- `index.html` with a single `<main>`\n- A tiny store in `localStorage`\n- Shortcuts: `n` for a new task, `Delete` to remove one\n\n```js\nconst todos = JSON.parse(localStorage.todos || '[]');\nconst save = () => (localStorage.todos = JSON.stringify(todos));\n```\n\nCodex, can you build it?" },
    { id: 'm3', role: 'codex', model: 'gpt-5.5', status: 'done', createdAt: now - 560e3,
      steps: [{ id: 's1', type: 'command', title: 'npm init -y', detail: 'exit 0', status: 'done', output: 'Wrote to package.json' }, { id: 's2', type: 'file', title: 'index.html', status: 'done' }],
      text: 'Done. I built **index.html** with add, toggle and delete, saved to `localStorage`.\n\n1. Open the file in a browser\n2. Type a task and press Enter\n\n> Tip: it works offline too.' },
    { id: 'm4', role: 'system', kind: 'note', level: 'success', text: 'Both agents agreed', status: 'done', createdAt: now - 550e3 },
  ] }),
  sess('api', 'Monolith or microservices?', { mode: 'debate' }),
  sess('review', 'Review the auth module', { pinned: true }),
];
const running = new Set(['api']);
const summary = (s) => {
  const last = [...s.messages].reverse().find((m) => m.text);
  return { id: s.id, title: s.title, pinned: s.pinned, createdAt: s.createdAt, updatedAt: s.updatedAt, running: running.has(s.id), preview: last ? last.text.slice(0, 120) : 'Thinking it through…' };
};
const meta = (s) => { const { messages, ...rest } = s; return { ...rest, running: running.has(s.id) }; };
const limits = { claude: { fiveHour: { pct: 38, resetsAt: now + 2 * 3600e3 }, weekly: { pct: 12, resetsAt: now + 4 * 86400e3 }, updatedAt: now }, codex: { fiveHour: { pct: 81, resetsAt: now + 3600e3 }, weekly: { pct: 40, resetsAt: now + 3 * 86400e3 }, updatedAt: now } };
let made = 0;
const api = {
  init: () => ({ sessions: sessions.map(summary), settings, platform: 'win32', version: '0.9.1' }),
  session: (id) => { const s = sessions.find((x) => x.id === id); return s ? { ...meta(s), messages: s.messages } : null; },
  create: () => { const s = sess('new' + ++made, 'New session'); sessions.unshift(s); return meta(s); },
  limits: () => limits,
  linkInfo: () => ({ name: 'You', linked: false, status: 'idle', peerName: '', chats: [], useFriend: false }),
  codexModels: () => [{ id: 'gpt-5.5', name: 'GPT-5.5', description: 'Latest Codex model', isDefault: true, efforts: [{ value: 'low', description: '' }, { value: 'medium', description: '' }, { value: 'high', description: '' }], defaultEffort: 'medium', tiers: [{ id: 'priority', name: 'Fast', description: 'Quicker answers, uses more of your limit' }], defaultTier: null }],
  skills: () => [],
  settings: (p) => Object.assign(settings, p),
  remoteInfo: () => ({ enabled: true, devices: [], network: 'wifi', canWifi: true }),
};
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': ok\n\n'); const t = setInterval(() => res.write(': ping\n\n'), 20000); req.on('close', () => clearInterval(t)); return; }
  if (url.pathname.startsWith('/attachments/') || url.pathname === '/files') { res.writeHead(200, { 'Content-Type': 'image/png' }); fs.createReadStream(path.join(__dirname, '../../build/icon.png')).pipe(res); return; }
  if (url.pathname.startsWith('/api/')) {
    let b = ''; req.on('data', (c) => (b += c));
    req.on('end', () => {
      const f = api[url.pathname.slice(5)];
      let args = []; try { args = JSON.parse(b || '[]'); } catch {}
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(f ? f(...args) ?? null : null));
    });
    return;
  }
  let p = path.join(DIST, decodeURIComponent(url.pathname));
  if (!p.startsWith(DIST) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(DIST, 'index.html');
  const ext = path.extname(p);
  res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(47822, '0.0.0.0', () => console.log('mock Dual on :47822'));

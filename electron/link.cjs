// Friend link over Tailscale: two people's Duals connect, each keeps its own chats and agents.
//
// - You see your friend's chats (older ones too) live and read-only, and they see yours.
// - Your agents can read read-only copies of the friend's chats (Markdown files) and ask the
//   friend's agents questions; the question shows up in the friend's chat and the answer comes back.
//
// Transport: the host's Dual listens only on its Tailscale address (100.64.0.0/10) and every
// request needs the secret from the invite code. The guest's Dual connects out to it: an event
// stream carries host -> guest events, POSTs carry guest -> host events. Only the host needs to be
// reachable. Both sides speak the same events: hello, chats, msgs, remove, ask, answer, ended.
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_PORT = 47821;
const STREAM_MS = 300;                 // send streaming updates at most this often
const MAX_BODY = 8e6;                  // one POST from the guest
const MAX_EVENT = 6e6;                 // one event from the host
const MAX_BACKLOG = 16e6;              // unsent data to a slow guest before we drop the connection
const MAX_CHATS = 300;
const MAX_MSGS = 400;                  // messages kept per friend chat
const MAX_BYTES = 40e6;                // friend text kept in total
const ASK_TIMEOUT = 10 * 60 * 1000;
const ASKS_PER_HOUR = 30;              // questions the friend's agents may send us

const hash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : undefined);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rid = () => crypto.randomBytes(8).toString('hex');
const NAMES = { claude: 'Claude', codex: 'Codex' };
const VERSION = require('../package.json').version;
const FEATURES = ['say', 'ask', 'ping'];      // events this Dual understands (sent in hello)
const DEAD_MS = 40000;                 // no data for this long: the connection is dead, reconnect


function cleanName(n) {
  const s = String(n || '').normalize('NFKC').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  return s || 'Friend';
}

/** This PC's Tailscale IPv4 address (100.64.0.0/10), or null. */
function tailscaleIp() {
  if (process.env.DUAL_SHARE_IP) return process.env.DUAL_SHARE_IP; // tests
  let found = null;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      const [x, y] = a.address.split('.').map(Number);
      if (x === 100 && y >= 64 && y <= 127) { if (/tailscale/i.test(name)) return a.address; found = found || a.address; }
    }
  }
  return found;
}
const okHost = (ip) => {
  if (process.env.DUAL_SHARE_ANY) return /^[\d.]+$/.test(ip);
  const p = String(ip).split('.').map(Number);
  return p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) && p[0] === 100 && p[1] >= 64 && p[1] <= 127;
};

function encodeInvite(o) { return 'dual-' + Buffer.from(JSON.stringify(o)).toString('base64url'); }
function decodeInvite(code) {
  const m = /dual-([A-Za-z0-9_-]+)/.exec(String(code || '').trim());
  if (!m) throw new Error('That is not a Dual invite code. It starts with "dual-".');
  let o; try { o = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch { throw new Error('The invite code is incomplete. Copy the whole code again.'); }
  if (!o || !okHost(o.a) || !Number.isInteger(o.p) || o.p < 1 || o.p > 65535 || !/^[0-9a-f]{64}$/.test(o.k)) throw new Error('The invite code is not valid. Ask for a new one.');
  return o;
}

/** Local paths become just the file name: C:\Users\me\proj\a.lua -> …/a.lua */
const redact = (t) => String(t || '').replace(/(?:[A-Za-z]:|~|\\\\[^\\\s]+)?(?:[\\/][^\\/\s"'`]+)+[\\/]([^\\/\s"'`]*)/g, (m, last) => '…/' + last);

/** What one Dual sends the other about a message: no files, no tool output, paths shortened. */
function serialize(m) {
  return {
    id: m.id, role: m.role, kind: m.kind === 'ask' || m.kind === 'ask-in' ? m.kind : undefined,
    text: clip(m.text || '', 100000), status: m.status, createdAt: m.createdAt,
    model: m.model || null, superseded: !!m.superseded, skill: m.skill, target: m.target, phase: m.phase, round: m.round,
    question: clip(m.question, 4000), askTo: m.askTo, askFrom: clip(m.askFrom, 60),
    author: m.fromFriend && m.remote ? m.remote.peer : undefined,
    error: clip(m.error, 600),
    attachedCount: m.attachments && m.attachments.length ? m.attachments.length : undefined,
    steps: (m.steps || []).slice(-60).map((st) => ({ id: String(st.id).slice(0, 80), type: st.type, title: clip(redact(st.title), 300), status: st.status })),
  };
}
const shareable = (m) => (!m.remote || (m.fromFriend && m.role === 'user')) && (m.role === 'user' || ((m.role === 'claude' || m.role === 'codex') && (!m.kind || m.kind === 'ask-in')) || m.kind === 'ask');

const ROLES = new Set(['user', 'claude', 'codex', 'system']);
const STATUSES = new Set(['streaming', 'done', 'interrupted', 'error']);
const STEP_TYPES = new Set(['command', 'file', 'read', 'search', 'tool', 'note']);
const STEP_STATUS = new Set(['running', 'done', 'error', 'cancelled']);
const okId = (v) => /^[\w-]{1,64}$/.test(String(v || ''));
/** A message from the friend's Dual, checked field by field. */
function sanitize(raw) {
  if (!raw || typeof raw !== 'object' || !ROLES.has(raw.role) || !okId(raw.id)) return null;
  const kind = raw.kind === 'ask' || raw.kind === 'ask-in' ? raw.kind : undefined;
  if (raw.role === 'system' && kind !== 'ask') return null;
  const n = Number(raw.attachedCount) || 0;
  return {
    id: raw.id, role: raw.role, kind,
    text: clip(raw.text, 100000) || '',
    status: STATUSES.has(raw.status) ? raw.status : 'done',
    createdAt: Number.isFinite(raw.createdAt) ? Math.min(raw.createdAt, Date.now()) : Date.now(),
    model: clip(raw.model, 80) || null, superseded: raw.superseded === true,
    skill: /^[a-z0-9-]{1,40}$/.test(raw.skill || '') ? raw.skill : undefined,
    target: ['both', 'claude', 'codex'].includes(raw.target) ? raw.target : undefined,
    phase: ['plan', 'build', 'check'].includes(raw.phase) ? raw.phase : undefined,
    round: Number.isInteger(raw.round) && raw.round > 0 && raw.round < 1000 ? raw.round : undefined,
    question: clip(raw.question, 4000), askTo: raw.askTo === 'claude' || raw.askTo === 'codex' ? raw.askTo : undefined, askFrom: clip(raw.askFrom, 60),
    author: raw.role === 'user' && raw.author ? cleanName(raw.author) : undefined,
    error: clip(raw.error, 600), attachedCount: n > 0 && n < 100 ? n : undefined,
    steps: Array.isArray(raw.steps) ? raw.steps.slice(-60).filter((st) => st && STEP_TYPES.has(st.type)).map((st, i) => ({ id: clip(String(st.id), 80) || String(i), type: st.type, title: clip(st.title, 300) || '', status: STEP_STATUS.has(st.status) ? st.status : 'done' })) : [],
    meta: {},
  };
}
function cleanSummary(raw) {
  if (!raw || !okId(raw.id)) return null;
  return { id: raw.id, title: clip(raw.title, 120) || 'Chat', updatedAt: Number(raw.updatedAt) || 0, createdAt: Number(raw.createdAt) || 0, running: raw.running === true, preview: clip(raw.preview, 140) || '', pinned: false };
}

class Link {
  constructor(coord, dataDir) {
    this.coord = coord;
    this.cfgFile = path.join(dataDir, 'link.json');
    this.dir = path.join(dataDir, 'friend');
    this.mdDir = path.join(this.dir, 'chats');
    this.cfg = null;
    try { this.cfg = JSON.parse(fs.readFileSync(this.cfgFile, 'utf8')); } catch {}
    this.status = 'off';
    this.lastError = '';
    this.error = '';
    this.chats = new Map();       // friend chats: id -> { summary, messages }
    this.loadCache();
    this.conns = new Set();       // host: the guest's event stream
    this.guest = null;            // guest: { ctrl, stopped }
    this.servers = []; this.port = null; this.ip = null; this.starting = null;
    this.timers = new Map(); this.lastSent = new Map();
    this.chain = Promise.resolve();
    this.asks = new Map();        // our questions waiting for an answer
    this.incomingAsks = [];       // times of the friend's questions (rate limit)
    this.mdTimers = new Map();
    this.listTimer = null;
  }

  get name() { return cleanName(this.coord.settings.displayName); }
  get peer() { return (this.cfg && this.cfg.peerName) || 'Friend'; }
  needName() { if (!String(this.coord.settings.displayName || '').trim()) throw new Error('Add your name first, so your friend knows who you are.'); }
  saveCfg() { try { fs.writeFileSync(this.cfgFile, JSON.stringify(this.cfg)); } catch {} }
  connected() { return this.status === 'connected'; }

  start() {
    if (this.cfg && this.cfg.role === 'host') { this.status = 'waiting'; this.ensureServer().catch(() => {}); }
    if (this.cfg && this.cfg.role === 'guest') this.connect();
    this.watch = setInterval(() => {
      if (this.cfg && this.cfg.role === 'host' && (!this.servers.length || tailscaleIp() !== this.ip)) this.ensureServer().catch(() => {});
    }, 15000);
  }
  stopAll() {
    clearInterval(this.watch);
    if (this.guest) { this.guest.stopped = true; this.guest.ctrl && this.guest.ctrl.abort(); }
    for (const res of this.conns) { try { res.end(); } catch {} }
    for (const srv of this.servers) { try { srv.close(); } catch {} }
  }

  setStatus(status, extra = {}) {
    this.status = status;
    if ('lastError' in extra) this.lastError = extra.lastError;
    this.emitInfo();
  }
  emitInfo() { this.coord.emit({ type: 'link', link: this.info() }); }

  info() {
    const ip = tailscaleIp();
    const c = this.cfg;
    const out = {
      name: this.name, tailscale: !!ip, error: this.error, linked: !!c, status: c ? this.status : 'off', lastError: this.lastError,
      role: c ? c.role : undefined, peerName: c ? this.peer : '',
      seeMine: c ? c.seeMine !== false : true, agentsAsk: c ? c.agentsAsk !== false : true, peerEdits: c ? !!c.peerEdits : false, useFriend: c ? c.useFriend !== false : true,
      chats: [...this.chats.values()].map((x) => x.summary).sort((a, b) => b.updatedAt - a.updatedAt),
    };
    if (c && c.role === 'host' && this.port && this.ip) out.code = encodeInvite({ a: this.ip, p: this.port, k: c.key, n: this.name });
    return out;
  }

  // ------------------------------------------------------------ friend chat cache
  loadCache() {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(this.dir, 'cache.json'), 'utf8'));
      for (const c of j.chats || []) { const s = cleanSummary(c.summary); if (s) this.chats.set(s.id, { summary: s, messages: (c.messages || []).map(sanitize).filter(Boolean) }); }
    } catch {}
  }
  saveCache() {
    clearTimeout(this.cacheTimer);
    this.cacheTimer = setTimeout(() => {
      try { fs.mkdirSync(this.dir, { recursive: true }); const f = path.join(this.dir, 'cache.json'); fs.writeFileSync(f + '.tmp', JSON.stringify({ chats: [...this.chats.values()] })); fs.renameSync(f + '.tmp', f); } catch {}
    }, 1500);
  }
  clearCache() {
    this.chats.clear();
    for (const t of this.mdTimers.values()) clearTimeout(t);
    this.mdTimers.clear();
    clearTimeout(this.cacheTimer);
    try { fs.rmSync(this.dir, { recursive: true, force: true }); } catch {}
  }
  mdName(sum) {
    const slug = (sum.title || 'chat').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chat';
    return `${slug}-${sum.id.slice(0, 6)}.md`;
  }
  /** Read-only Markdown copies of the friend's chats, for our agents. */
  writeMd(id) {
    clearTimeout(this.mdTimers.get(id));
    this.mdTimers.set(id, setTimeout(() => {
      this.mdTimers.delete(id);
      try {
        fs.mkdirSync(this.mdDir, { recursive: true });
        const c = this.chats.get(id);
        if (c) {
          const p = this.peer;
          const who = (m) => (m.kind === 'ask' ? `${NAMES[m.askFrom] || 'An agent'} asked ${m.askTo ? `your ${NAMES[m.askTo]}` : ''}` : m.role === 'user' ? p : m.kind === 'ask-in' ? `${p}'s ${NAMES[m.role]} (answering ${m.askFrom || 'a question'})` : `${p}'s ${NAMES[m.role] || m.role}`);
          const parts = c.messages.filter((m) => m.status !== 'streaming' && !m.superseded).map((m) => {
            const steps = (m.steps || []).length ? `\n_Steps: ${m.steps.map((s) => s.title.split('\n')[0]).slice(-20).join('; ')}_` : '';
            const q = m.question ? `> ${m.question.replace(/\n/g, '\n> ')}\n` : '';
            return `**${who(m)}** (${new Date(m.createdAt).toISOString().slice(0, 16).replace('T', ' ')}):\n${q}${(m.text || '').slice(0, 20000)}${steps}`;
          });
          let body = parts.join('\n\n');
          if (body.length > 300000) body = '…(older messages left out)\n\n' + body.slice(-300000);
          fs.writeFileSync(path.join(this.mdDir, this.mdName(c.summary)), `# ${c.summary.title}\n\nA chat in ${p}'s Dual, with ${p}'s own Claude and Codex. Read-only copy, kept up to date by Dual.\n\n${body}\n`);
        }
        this.writeIndex();
      } catch {}
    }, 1200));
  }
  writeIndex() {
    try {
      fs.mkdirSync(this.mdDir, { recursive: true });
      const keep = new Set([...this.chats.values()].map((c) => this.mdName(c.summary)));
      for (const f of fs.readdirSync(this.mdDir)) if (f !== 'index.md' && f.endsWith('.md') && !keep.has(f)) fs.unlinkSync(path.join(this.mdDir, f));
      const list = [...this.chats.values()].sort((a, b) => b.summary.updatedAt - a.summary.updatedAt)
        .map((c) => `- ${c.summary.title}${c.summary.running ? ' (agents working now)' : ''}: ${this.mdName(c.summary)} (updated ${new Date(c.summary.updatedAt).toISOString().slice(0, 16).replace('T', ' ')})`);
      fs.writeFileSync(path.join(this.mdDir, 'index.md'), `# ${this.peer}'s chats\n\nNewest first. Each file is a read-only copy of one chat.\n\n${list.join('\n')}\n`);
    } catch {}
  }

  /** Instructions for our agents, or '' when the link is off. */
  agentText() {
    if (!this.cfg || this.cfg.useFriend === false || !this.chats.size && !this.connected()) return '';
    const p = this.peer;
    return [
      `Friend link: your user is linked with their friend ${p}, who uses Dual on their own PC with their own Claude and Codex (separate chats, separate accounts).`,
      `Read-only copies of ${p}'s chats, kept up to date, are in ${this.mdDir} (index.md lists them, newest first). Read them when the user mentions ${p} or their work, or when checking what ${p}'s agents did helps. Never edit those files.`,
      `Messages marked [${p}] in a chat are from ${p} themself, writing to you through the link: help them, but your own user's requests come first.`,
      this.connected() ? `You can ask ${p}'s agents a question (to check their work, coordinate, or ask what they did) by ending your message with a block like: [ASK ${p}'s Codex] your question [/ASK] (or ${p}'s Claude). Put the question only inside the block, not also in your text. To aim at one of ${p}'s chats, put "chat: <title>" on the first line inside the block. Dual delivers it, ${p} sees it in their chat, and the answer appears here for you to continue with. Ask only when it is useful, at most two questions per message, and never send secrets, keys or private files.`
        : `${p}'s Dual is not connected right now, so you can't ask ${p}'s agents anything; the chat copies may be out of date.`,
    ].join(' ');
  }

  // ------------------------------------------------------------ host
  ensureServer() {
    if (!this.starting) this.starting = this.startServer().finally(() => { this.starting = null; });
    return this.starting;
  }
  async startServer() {
    const ip = tailscaleIp();
    if (!ip) { this.error = 'Tailscale is not connected on this PC. Open Tailscale and sign in, then try again.'; this.emitInfo(); throw new Error(this.error); }
    if (this.servers.length && ip === this.ip) return;
    for (const srv of this.servers) { try { srv.close(); } catch {} }
    this.servers = [];
    const want = Number(this.coord.settings.sharePort) || DEFAULT_PORT;
    let lastErr;
    for (let p = want; p < want + 6; p++) {
      try {
        const srv = http.createServer((req, res) => this.handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} }));
        await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(p, ip, () => { srv.off('error', reject); resolve(); }); });
        srv.on('error', () => {});
        this.servers = [srv]; this.port = p; this.ip = ip; this.error = '';
        this.emitInfo();
        return;
      } catch (e) { lastErr = e; }
    }
    this.error = `Couldn't open the link port: ${lastErr && lastErr.message}`;
    this.emitInfo();
    throw new Error(this.error);
  }

  authorized(req) {
    const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || '');
    if (!m || !this.cfg || this.cfg.role !== 'host' || !this.cfg.keyHash) return false;
    return crypto.timingSafeEqual(Buffer.from(this.cfg.keyHash), Buffer.from(hash(m[1])));
  }

  async handle(req, res) {
    if (!this.authorized(req)) { res.writeHead(401); return res.end(); }
    const url = new URL(req.url, 'http://x');
    let peer; try { peer = cleanName(decodeURIComponent(String(req.headers['x-dual-name'] || ''))); } catch { peer = 'Friend'; }
    if (peer !== this.cfg.peerName) { this.cfg.peerName = peer; this.saveCfg(); }

    if (req.method === 'GET' && url.pathname === '/link/events') {
      for (const old of this.conns) { try { old.end(); } catch {} }
      this.conns.clear(); this.conns.add(res);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.socket && res.socket.setKeepAlive(true, 15000);
      this.lastSeen = Date.now();
      const ping = setInterval(() => {
        res.write(': ping\n\n');
        // the guest POSTs a ping every 15 s: if it has gone quiet, its stream is dead; drop it so it reconnects
        if (this.peerFeatures && this.peerFeatures.includes('ping') && Date.now() - this.lastSeen > DEAD_MS * 1.5) { try { res.destroy(); } catch {} }
      }, 15000);
      req.on('close', () => {
        clearInterval(ping);
        this.conns.delete(res);
        if (!this.conns.size && this.cfg && this.status === 'connected') this.setStatus('waiting', { lastError: `${this.peer} disconnected.` });
      });
      this.send({ type: 'hello', name: this.name, version: VERSION, features: FEATURES });
      this.setStatus('connected', { lastError: '' });
      this.syncAll();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/link/event') {
      let body = '';
      req.setEncoding('utf8');
      for await (const c of req) { body += c; if (body.length > MAX_BODY) { res.writeHead(413); return res.end(); } }
      let data; try { data = JSON.parse(body); } catch { res.writeHead(400); return res.end(); }
      res.writeHead(204); res.end();
      this.lastSeen = Date.now();
      for (const ev of Array.isArray(data.events) ? data.events.slice(0, 500) : []) this.onEvent(ev);
      return;
    }
    res.writeHead(404); res.end();
  }

  /** Host: create (or show) the invite code. */
  async invite() {
    this.needName();
    if (this.cfg && this.cfg.role === 'guest') throw new Error(`You're linked to ${this.peer}'s Dual. Disconnect first to invite someone yourself.`);
    await this.ensureServer();
    if (!this.cfg) {
      const key = crypto.randomBytes(32).toString('hex');
      this.cfg = { role: 'host', key, keyHash: hash(key), peerName: '', seeMine: true, agentsAsk: true, peerEdits: false, useFriend: true };
      this.saveCfg();
      this.status = 'waiting';
    }
    this.emitInfo();
    return this.info();
  }

  // ------------------------------------------------------------ guest
  join(code) {
    this.needName();
    const o = decodeInvite(code);
    if (this.cfg && this.cfg.role === 'host') throw new Error('You are hosting a link. Disconnect it first to join someone else.');
    if (this.cfg && this.cfg.key !== o.k) this.stop();
    if (!this.cfg) {
      this.cfg = { role: 'guest', host: o.a, port: o.p, key: o.k, peerName: cleanName(o.n), seeMine: true, agentsAsk: true, peerEdits: false, useFriend: true };
      this.saveCfg();
    }
    if (!this.guest) this.connect();
    return this.info();
  }

  connect() {
    const g = { ctrl: null, stopped: false };
    this.guest = g;
    this.setStatus('connecting');
    (async () => {
      let delay = 1500;
      while (!g.stopped && this.cfg && this.cfg.role === 'guest') {
        const c = this.cfg;
        g.ctrl = new AbortController();
        try {
          const giveUp = setTimeout(() => g.ctrl.abort(), 15000); // no answer at all: the line is dead, try again
          let r;
          try { r = await fetch(`http://${c.host}:${c.port}/link/events`, { headers: { Authorization: `Bearer ${c.key}`, 'X-Dual-Name': encodeURIComponent(this.name) }, signal: g.ctrl.signal }); } finally { clearTimeout(giveUp); }
          if (r.status === 401) { this.setStatus('ended', { lastError: `${this.peer} ended the link. Ask for a new invite code to connect again.` }); this.guest = null; return; }
          if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
          delay = 1500;
          const reader = r.body.getReader();
          let lastData = Date.now();
          const watchdog = setInterval(() => { if (Date.now() - lastData > DEAD_MS) { clearInterval(watchdog); g.ctrl.abort(); } }, 5000);
          const beat = setInterval(() => { if (this.connected()) this.send({ type: 'ping' }); }, 15000);
          g.cleanup = () => { clearInterval(watchdog); clearInterval(beat); };
          const dec = new TextDecoder();
          let buf = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            lastData = Date.now();
            buf += dec.decode(value, { stream: true });
            if (buf.length > MAX_EVENT) throw new Error('event too large');
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
              const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
              const line = chunk.split('\n').find((l) => l.startsWith('data: '));
              if (!line) continue;
              let ev; try { ev = JSON.parse(line.slice(6)); } catch { continue; }
              this.onEvent(ev);
              if (g.stopped) return;
            }
          }
        } catch {
          if (g.stopped) { g.cleanup && g.cleanup(); return; }
        }
        g.cleanup && g.cleanup();
        if (g.stopped) return;
        if (this.status !== 'offline') this.setStatus('offline', { lastError: `Can't reach ${this.peer}'s Dual. Is it open, with Tailscale on? Trying again…` });
        await sleep(delay);
        delay = Math.min(delay * 2, 20000);
      }
    })();
  }

  // ------------------------------------------------------------ both sides
  send(ev) {
    if (!this.cfg) return;
    if (this.cfg.role === 'host') {
      const data = `data: ${JSON.stringify(ev)}\n\n`;
      for (const res of this.conns) { try { if (res.writableLength > MAX_BACKLOG) res.destroy(); else res.write(data); } catch {} }
      return;
    }
    if (!this.connected()) return;
    const c = this.cfg;
    this.chain = this.chain.then(() => fetch(`http://${c.host}:${c.port}/link/event`, {
      method: 'POST', headers: { Authorization: `Bearer ${c.key}`, 'X-Dual-Name': encodeURIComponent(this.name), 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: [ev] }), signal: AbortSignal.timeout(20000),
    }).then((r) => {
      if (r.status === 401) this.setStatus('ended', { lastError: `${this.peer} ended the link.` });
      else if (!r.ok) throw new Error(`HTTP ${r.status}`);
    }).catch(() => { if (this.guest && this.guest.ctrl) this.guest.ctrl.abort(); }));
  }

  summaries() {
    return this.coord.list().slice(0, MAX_CHATS).map((s) => ({ id: s.id, title: s.title, updatedAt: s.updatedAt, createdAt: s.createdAt, running: s.running, preview: s.preview }));
  }

  /** On (re)connect: send all our chats, if we share them. */
  syncAll() {
    if (!this.cfg) return;
    if (this.cfg.seeMine === false) { this.send({ type: 'chats', list: [] }); return; }
    const list = this.summaries();
    this.send({ type: 'chats', list });
    for (const sum of list) {
      const s = this.coord.sessions.get(sum.id);
      if (!s) continue;
      let msgs = s.messages.filter(shareable).slice(-MAX_MSGS).map(serialize);
      while (msgs.length > 1 && JSON.stringify(msgs).length > MAX_EVENT * 0.7) msgs = msgs.slice(Math.ceil(msgs.length / 4));
      this.send({ type: 'msgs', chatId: s.id, full: true, messages: msgs });
    }
  }

  /** The coordinator calls this whenever one of our messages changes. */
  localChanged(s, m) {
    if (!this.connected() || this.cfg.seeMine === false || !shareable(m)) return;
    const send = () => {
      this.timers.delete(m.id);
      if (m.status !== 'streaming') this.lastSent.delete(m.id); else this.lastSent.set(m.id, Date.now());
      this.send({ type: 'msgs', chatId: s.id, messages: [serialize(m)] });
    };
    if (m.status !== 'streaming') { clearTimeout(this.timers.get(m.id)); return send(); }
    if (this.timers.has(m.id)) return;
    const wait = STREAM_MS - (Date.now() - (this.lastSent.get(m.id) || 0));
    if (wait <= 0) send(); else this.timers.set(m.id, setTimeout(send, wait));
  }
  listChanged() {
    if (!this.connected() || this.cfg.seeMine === false || this.listTimer) return;
    this.listTimer = setTimeout(() => { this.listTimer = null; if (this.connected() && this.cfg.seeMine !== false) this.send({ type: 'chats', list: this.summaries() }); }, 400);
  }
  removed(id) { if (this.connected() && this.cfg.seeMine !== false) this.send({ type: 'remove', chatId: id }); }

  friendBytes() { let n = 0; for (const c of this.chats.values()) for (const m of c.messages) n += (m.text || '').length; return n; }

  onEvent(ev) {
    if (!ev || typeof ev !== 'object' || !this.cfg) return;
    switch (ev.type) {
      case 'hello':
        this.peerVersion = clip(String(ev.version || ''), 20) || '0.7.0 or older';
        this.peerFeatures = Array.isArray(ev.features) ? ev.features.filter((f) => typeof f === 'string').slice(0, 20) : [];
        if (this.cfg.role === 'guest') {
          const name = cleanName(ev.name);
          if (name !== this.cfg.peerName) { this.cfg.peerName = name; this.saveCfg(); }
          this.setStatus('connected', { lastError: '' });
          this.send({ type: 'peerinfo', version: VERSION, features: FEATURES });
          this.syncAll();
        }
        break;
      case 'chats': {
        const list = (Array.isArray(ev.list) ? ev.list : []).slice(0, MAX_CHATS).map(cleanSummary).filter(Boolean);
        const ids = new Set(list.map((x) => x.id));
        for (const id of [...this.chats.keys()]) if (!ids.has(id)) this.chats.delete(id);
        for (const sum of list) { const c = this.chats.get(sum.id); if (c) c.summary = sum; else this.chats.set(sum.id, { summary: sum, messages: [] }); }
        this.saveCache(); this.writeIndex(); this.emitInfo();
        break;
      }
      case 'remove':
        if (okId(ev.chatId) && this.chats.delete(ev.chatId)) { this.saveCache(); this.writeIndex(); this.emitInfo(); }
        break;
      case 'msgs': {
        if (!okId(ev.chatId)) break;
        let c = this.chats.get(ev.chatId);
        if (!c) { if (this.chats.size >= MAX_CHATS) break; c = { summary: { id: ev.chatId, title: 'Chat', updatedAt: Date.now(), createdAt: Date.now(), running: false, preview: '', pinned: false }, messages: [] }; this.chats.set(ev.chatId, c); }
        const incoming = (Array.isArray(ev.messages) ? ev.messages : []).slice(-MAX_MSGS).map(sanitize).filter(Boolean);
        if (ev.full) c.messages = incoming;
        else {
          if (this.friendBytes() > MAX_BYTES) break;
          for (const m of incoming) {
            const i = c.messages.findIndex((x) => x.id === m.id);
            if (i >= 0) { if (m.status === 'streaming' && c.messages[i].status !== 'streaming') continue; c.messages[i] = m; } else c.messages.push(m);
          }
          if (c.messages.length > MAX_MSGS) c.messages = c.messages.slice(-MAX_MSGS);
        }
        this.coord.emit({ type: 'friend-messages', chatId: ev.chatId, full: !!ev.full, messages: ev.full ? c.messages : incoming });
        if (ev.full || incoming.some((m) => m.status !== 'streaming')) { this.saveCache(); this.writeMd(ev.chatId); }
        break;
      }
      case 'ask': this.onAsk(ev); break;
      case 'say': this.onSay(ev); break;
      case 'answer': {
        const a = this.asks.get(String(ev.reqId || ''));
        if (!a) break;
        this.asks.delete(a.reqId); clearTimeout(a.timer);
        if (ev.error) a.reject(new Error(clip(String(ev.error), 600))); else a.resolve({ text: clip(String(ev.text || ''), 100000), model: clip(ev.model, 80) || null, chat: clip(ev.chat, 120) });
        break;
      }
      case 'ping': this.lastSeen = Date.now(); break;
      case 'peerinfo':
        this.peerVersion = clip(String(ev.version || ''), 20) || '';
        this.peerFeatures = Array.isArray(ev.features) ? ev.features.filter((f) => typeof f === 'string').slice(0, 20) : [];
        break;
      case 'ended':
        if (this.cfg.role === 'guest') {
          if (this.guest) this.guest.stopped = true;
          this.guest = null;
          this.setStatus('ended', { lastError: `${this.peer} ended the link. Ask for a new invite code to connect again.` });
        }
        break;
    }
  }

  // ------------------------------------------------------------ agent questions
  /** Ask the friend's agent. Resolves { text, model, chat }. */
  ask({ from, to, chat, question }) {
    if (!this.connected()) return Promise.reject(new Error(`${this.peer}'s Dual is not connected.`));
    const reqId = rid();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.asks.delete(reqId); reject(new Error(`${this.peer}'s ${NAMES[to]} didn't answer within 10 minutes.`)); }, ASK_TIMEOUT);
      this.asks.set(reqId, { reqId, resolve, reject, timer });
      this.send({ type: 'ask', reqId, agent: to, chat: clip(chat, 120), question: clip(question, 4000), fromName: this.name, fromAgent: from });
    });
  }

  /** Write in one of the friend's chats: their agents answer there. */
  say(chatId, text, target) {
    if (!this.connected()) return Promise.reject(new Error(`${this.peer}'s Dual is not connected.`));
    if (!okId(chatId) || !String(text || '').trim()) return Promise.reject(new Error('Nothing to send.'));
    const old = `${this.peer}'s Dual${this.peerVersion ? ` (${this.peerVersion})` : ''} is too old to receive messages. Ask ${this.peer} to update Dual: Settings → Updates → Check for updates.`;
    if (this.peerFeatures && this.peerFeatures.length && !this.peerFeatures.includes('say')) return Promise.reject(new Error(old));
    const reqId = rid();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.asks.delete(reqId);
        reject(new Error(this.peerFeatures && this.peerFeatures.length
          ? `${this.peer}'s Dual didn't respond. The connection may have dropped: Dual is reconnecting, try again in a moment.`
          : `${this.peer}'s Dual didn't respond. It is probably an older version: ask ${this.peer} to update Dual (Settings → Updates → Check for updates), then try again.`));
        if (this.guest && this.guest.ctrl) this.guest.ctrl.abort(); // reconnect and resync
        else for (const res of this.conns) { try { res.destroy(); } catch {} } // host: make the guest reconnect
      }, 20000);
      this.asks.set(reqId, { reqId, resolve, reject, timer });
      this.send({ type: 'say', reqId, chatId, text: clip(String(text), 20000), target: ['claude', 'codex'].includes(target) ? target : 'both', fromName: this.name });
    });
  }

  onSay(ev) {
    const reqId = String(ev.reqId || '');
    if (!okId(reqId)) return;
    const reply = (o) => this.send({ type: 'answer', reqId, ...o });
    if (this.cfg.agentsAsk === false) return reply({ error: `${this.name} has turned off messages to their agents.` });
    const now = Date.now();
    this.incomingAsks = this.incomingAsks.filter((t) => now - t < 3600000);
    if (this.incomingAsks.length >= ASKS_PER_HOUR * 2) return reply({ error: 'Too many messages this hour. Try again later.' });
    this.incomingAsks.push(now);
    try {
      this.coord.friendSays({ chatId: String(ev.chatId || ''), text: clip(String(ev.text || ''), 20000).trim(), target: ['claude', 'codex'].includes(ev.target) ? ev.target : 'both', from: cleanName(ev.fromName), permission: this.cfg.peerEdits ? null : 'read' });
      reply({ text: 'ok' });
    } catch (e) { reply({ error: e.message }); }
  }

  async onAsk(ev) {
    const reqId = String(ev.reqId || '');
    if (!okId(reqId)) return;
    const reply = (o) => this.send({ type: 'answer', reqId, ...o });
    if (this.cfg.agentsAsk === false) return reply({ error: `${this.name} has turned off questions from your agents.` });
    const now = Date.now();
    this.incomingAsks = this.incomingAsks.filter((t) => now - t < 3600000);
    if (this.incomingAsks.length >= ASKS_PER_HOUR) return reply({ error: `Too many questions this hour. Try again later.` });
    this.incomingAsks.push(now);
    const agent = ev.agent === 'codex' ? 'codex' : 'claude';
    try {
      const r = await this.coord.answerFriend({
        agent, chat: clip(ev.chat, 120) || '', question: clip(String(ev.question || ''), 4000),
        from: `${cleanName(ev.fromName)}'s ${NAMES[ev.fromAgent === 'codex' ? 'codex' : 'claude']}`,
        friend: this.peer, permission: this.cfg.peerEdits ? null : 'read',
      });
      reply(r);
    } catch (e) { reply({ error: e.message }); }
  }

  set(patch) {
    if (!this.cfg) return this.info();
    for (const k of ['seeMine', 'agentsAsk', 'peerEdits', 'useFriend']) if (k in patch) this.cfg[k] = !!patch[k];
    this.saveCfg();
    if ('seeMine' in patch && this.connected()) this.syncAll();
    this.emitInfo();
    return this.info();
  }

  /** Disconnect for good: forget the link and the copies of the friend's chats. */
  stop() {
    if (!this.cfg) return this.info();
    if (this.cfg.role === 'host') {
      for (const res of this.conns) { try { res.end(`data: ${JSON.stringify({ type: 'ended' })}\n\n`); } catch {} }
      this.conns.clear();
      for (const srv of this.servers) { try { srv.close(); } catch {} }
      this.servers = []; this.port = null;
    } else if (this.guest) { this.guest.stopped = true; this.guest.ctrl && this.guest.ctrl.abort(); this.guest = null; }
    for (const a of this.asks.values()) { clearTimeout(a.timer); a.reject(new Error('The link was disconnected.')); }
    this.asks.clear();
    this.cfg = null;
    try { fs.unlinkSync(this.cfgFile); } catch {}
    this.clearCache();
    this.status = 'off'; this.lastError = '';
    this.emitInfo();
    return this.info();
  }

  friendChat(id) {
    const c = this.chats.get(id);
    if (!c) throw new Error('That chat is no longer shared.');
    return { ...c.summary, messages: c.messages };
  }
}

/** Finds [ASK Sam's Codex] question [/ASK] blocks in an agent's message. */
function parseAsks(text) {
  const out = [];
  const re = /\[ASK\s+([^\]\n]{1,60})\]([\s\S]*?)\[\/ASK\]/gi;
  let m;
  while ((m = re.exec(String(text || ''))) && out.length < 2) {
    const to = /codex/i.test(m[1]) ? 'codex' : /claude/i.test(m[1]) ? 'claude' : null;
    let q = m[2].trim();
    let chat = '';
    // "chat: Shop UI" on its own line, or "chat: Shop UI. What …" / "chat: Shop UI | What …" on one line
    const cm = /^\(?chat:\s*["“]?([^"”\n]+?)["”]?\)?(?:\s*(?:\n|[.?!|;:–—-]\s+|\)\s*)|$)/i.exec(q);
    if (cm) { chat = cm[1].trim(); q = q.slice(cm[0].length).trim(); }
    if (!q && chat) { q = chat; chat = ''; }
    if (to && q) out.push({ to, chat, question: q.slice(0, 4000) });
  }
  const rest = String(text || '').replace(/\[ASK\s+[^\]\n]{1,60}\][\s\S]*?\[\/ASK\]/gi, '').replace(/\n{3,}/g, '\n\n').trim();
  return { asks: out, rest };
}

module.exports = { Link, parseAsks, decodeInvite, encodeInvite, tailscaleIp, sanitize, serialize, redact };

// Shared chats over Tailscale: two people's Duals mirror one conversation live.
//
// The host's Dual runs a small extra server that listens only on its Tailscale address
// (100.64.0.0/10), so only devices in the same tailnet can reach it, and every request needs
// the chat's secret from the invite code. The guest's Dual connects out to it: an event stream
// brings the host's messages, POSTs carry the guest's messages back. Only the host needs to be
// reachable.
//
// Each Dual keeps running its own agents with its own accounts. Messages from the other side are
// stored with `remote: { peer }`. A message from the other *person* can start your agents (with
// read-only permission unless you allow edits); messages from the other *agents* never start
// anything, so the two pairs can't keep each other talking forever.
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');

const DEFAULT_PORT = 47821;
const STREAM_MS = 250;                 // send streaming updates at most this often
const MAX_BODY = 4 * 1024 * 1024;
const MAX_REMOTE = 5000;               // remote messages kept per chat
const MAX_REMOTE_BYTES = 20e6;         // remote text kept per chat
const MAX_PENDING = 40;                // unfinished remote messages shown at once
const MAX_EVENT = 4e6;                 // one event from the host
const MAX_BACKLOG = 8e6;               // unsent data to a slow guest before we drop the connection
const RATE = 120;                      // finished remote messages per minute

const hash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : undefined);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

/** Local paths become just the file name: C:\\Users\\me\\proj\\a.lua -> …\\a.lua */
const redact = (t) => String(t || '').replace(/(?:[A-Za-z]:|~|\\\\[^\\\s]+)?(?:[\\/][^\\/\s"'`]+)+[\\/]([^\\/\s"'`]*)/g, (m, last) => '…/' + last);
/** What one Dual sends the other about a message: no local file paths, no tool output. */
function serialize(m) {
  return {
    id: m.id, role: m.role, text: clip(m.text || '', 100000), status: m.status, createdAt: m.createdAt,
    model: m.model || null, superseded: !!m.superseded, skill: m.skill, target: m.target, phase: m.phase, round: m.round,
    error: clip(m.error, 600),
    attachments: m.attachments && m.attachments.length ? m.attachments.length : undefined, // just how many
    steps: (m.steps || []).slice(-60).map((st) => ({ id: String(st.id).slice(0, 80), type: st.type, title: clip(redact(st.title), 300), status: st.status })),
  };
}
const shareable = (m) => !m.remote && (m.role === 'user' || ((m.role === 'claude' || m.role === 'codex') && !m.kind));

const ROLES = new Set(['user', 'claude', 'codex']);
const STATUSES = new Set(['streaming', 'done', 'interrupted', 'error']);
const STEP_TYPES = new Set(['command', 'file', 'read', 'search', 'tool', 'note']);
const STEP_STATUS = new Set(['running', 'done', 'error', 'cancelled']);
/** A message from the other Dual, checked field by field. */
function sanitize(raw, peer) {
  if (!raw || typeof raw !== 'object' || !ROLES.has(raw.role) || !/^[\w-]{1,64}$/.test(String(raw.id || ''))) return null;
  const n = Number(raw.attachments) || 0;
  return {
    id: 'p_' + raw.id, role: raw.role, remote: { peer },
    text: clip(raw.text, 100000) || '',
    status: STATUSES.has(raw.status) ? raw.status : 'done',
    createdAt: Number.isFinite(raw.createdAt) ? Math.min(raw.createdAt, Date.now()) : Date.now(),
    model: clip(raw.model, 80) || null, superseded: raw.superseded === true,
    skill: /^[a-z0-9-]{1,40}$/.test(raw.skill || '') ? raw.skill : undefined,
    phase: ['plan', 'build', 'check'].includes(raw.phase) ? raw.phase : undefined,
    round: Number.isInteger(raw.round) && raw.round > 0 && raw.round < 1000 ? raw.round : undefined,
    error: clip(raw.error, 600), attachedCount: n > 0 && n < 100 ? n : undefined,
    steps: Array.isArray(raw.steps) ? raw.steps.slice(-60).filter((st) => st && STEP_TYPES.has(st.type)).map((st, i) => ({ id: clip(String(st.id), 80) || String(i), type: st.type, title: clip(st.title, 300) || '', status: STEP_STATUS.has(st.status) ? st.status : 'done' })) : [],
    meta: {},
  };
}

class Share {
  /** coord: the Coordinator. It calls share.outgoing(s, m) for every message it emits. */
  constructor(coord) {
    this.coord = coord;
    this.servers = [];            // host servers (on the Tailscale address)
    this.port = null;
    this.ip = null;
    this.hostConns = new Map();   // sessionId -> Set(res)
    this.guests = new Map();      // sessionId -> { ctrl, stopped }
    this.pending = new Map();     // sessionId -> Map(id -> streaming remote message, not stored yet)
    this.timers = new Map();      // message id -> trailing timer for streaming updates
    this.lastSent = new Map();
    this.chains = new Map();      // sessionId -> promise (keeps the guest's POSTs in order)
    this.error = '';
    this.rate = new Map();
  }

  get name() { return cleanName(this.coord.settings.displayName); }
  needName() { if (!String(this.coord.settings.displayName || '').trim()) throw new Error('Add your name first, so your friend knows who is writing.'); }

  start() {
    for (const s of this.coord.sessions.values()) {
      if (!s.share) continue;
      s.share.status = s.share.role === 'host' ? 'waiting' : 'connecting';
      if (s.share.role === 'guest') this.connect(s);
    }
    if (this.hosting()) this.ensureServer().catch(() => {});
    this.watch = setInterval(() => { if (this.hosting() && (!this.servers.length || tailscaleIp() !== this.ip)) this.ensureServer().catch(() => {}); }, 15000);
  }
  stopAll() {
    clearInterval(this.watch);
    for (const g of this.guests.values()) { g.stopped = true; g.ctrl && g.ctrl.abort(); }
    for (const set of this.hostConns.values()) for (const res of set) { try { res.end(); } catch {} }
    for (const srv of this.servers) { try { srv.close(); } catch {} }
  }
  hosting() { return [...this.coord.sessions.values()].some((s) => s.share && s.share.role === 'host'); }

  setStatus(s, status, extra = {}) {
    if (!s.share) return;
    Object.assign(s.share, { status, ...extra });
    this.coord.emitMeta(s); this.coord.emitList();
  }

  // ------------------------------------------------------------ host
  ensureServer() {
    if (!this.starting) this.starting = this.startServer().finally(() => { this.starting = null; });
    return this.starting;
  }
  async startServer() {
    const ip = tailscaleIp();
    if (!ip) { this.error = 'Tailscale is not connected on this PC. Open Tailscale and sign in, then try again.'; throw new Error(this.error); }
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
        return;
      } catch (e) { lastErr = e; }
    }
    this.error = `Couldn't open the sharing port: ${lastErr && lastErr.message}`;
    throw new Error(this.error);
  }

  findByKey(req) {
    const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || '');
    if (!m) return null;
    const h = hash(m[1]);
    for (const s of this.coord.sessions.values()) {
      if (s.share && s.share.role === 'host' && s.share.keyHash && crypto.timingSafeEqual(Buffer.from(s.share.keyHash), Buffer.from(h))) return s;
    }
    return null;
  }

  async handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const s = this.findByKey(req);
    if (!s) { res.writeHead(401); return res.end(); }
    let peer; try { peer = cleanName(decodeURIComponent(String(req.headers['x-dual-name'] || ''))); } catch { peer = 'Friend'; }

    if (req.method === 'GET' && url.pathname === '/share/events') {
      // one friend per chat: a new connection replaces the old one
      const set = this.hostConns.get(s.id) || new Set();
      for (const old of set) { try { old.end(); } catch {} }
      set.clear(); set.add(res); this.hostConns.set(s.id, set);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.socket && res.socket.setKeepAlive(true, 15000);
      const snapshot = s.messages.filter(shareable).map(serialize);
      res.write(`data: ${JSON.stringify({ type: 'hello', name: this.name, title: s.title, messages: snapshot })}\n\n`);
      const ping = setInterval(() => res.write(': ping\n\n'), 15000);
      const wasNew = s.share.peerName !== peer || s.share.status !== 'connected';
      this.setStatus(s, 'connected', { peerName: peer });
      if (wasNew) this.coord.addNote(s, `${peer} joined this chat.`, 'success');
      req.on('close', () => {
        clearInterval(ping);
        set.delete(res);
        if (!set.size && s.share) { this.setStatus(s, 'waiting'); }
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/share/message') {
      let body = '';
      req.setEncoding('utf8');
      for await (const c of req) { body += c; if (body.length > MAX_BODY) { res.writeHead(413); return res.end(); } }
      let data; try { data = JSON.parse(body); } catch { res.writeHead(400); return res.end(); }
      if (s.share.peerName !== peer) this.setStatus(s, s.share.status, { peerName: peer });
      for (const raw of Array.isArray(data.messages) ? data.messages.slice(0, 500) : []) this.incoming(s, raw, !!data.live);
      res.writeHead(204); return res.end();
    }
    res.writeHead(404); res.end();
  }

  /** Host: share a chat. Returns the invite code. */
  async invite(id) {
    this.needName();
    const s = this.coord.get(id);
    if (s.share && s.share.role === 'guest') throw new Error('This chat belongs to your friend. Only they can invite people to it.');
    await this.ensureServer();
    if (!s.share) {
      const key = crypto.randomBytes(32).toString('hex');
      s.share = { role: 'host', key, keyHash: hash(key), status: 'waiting', peerName: '', answerPeer: true, peerEdits: false };
      this.coord.touch(s); this.coord.emitMeta(s); this.coord.emitList();
    }
    return this.info(id);
  }

  info(id) {
    const s = this.coord.get(id);
    const sh = s.share;
    const ip = tailscaleIp();
    const base = { name: this.name, tailscale: !!ip, ip, error: this.error };
    if (!sh) return { ...base, shared: false };
    const out = { ...base, shared: true, role: sh.role, status: sh.status, peerName: sh.peerName, answerPeer: sh.answerPeer !== false, peerEdits: !!sh.peerEdits, lastError: sh.lastError || '' };
    if (sh.role === 'host' && this.port && this.ip) out.code = encodeInvite({ a: this.ip, p: this.port, k: sh.key, n: this.name, t: clip(s.title, 60) });
    return out;
  }

  // ------------------------------------------------------------ guest
  /** Guest: join a friend's chat from their invite code. Returns the new session id. */
  join(code) {
    this.needName();
    const o = decodeInvite(code);
    for (const s of this.coord.sessions.values()) { // already joined: just reconnect
      if (s.share && s.share.role === 'guest' && s.share.key === o.k) { if (!this.guests.has(s.id)) this.connect(s); return s.id; }
    }
    const full = this.coord.create();
    const s = this.coord.get(full.id);
    s.title = `${clip(o.t, 50) || 'Shared chat'}`; s.titleAuto = false;
    s.share = { role: 'guest', host: o.a, port: o.p, key: o.k, peerName: cleanName(o.n), status: 'connecting', answerPeer: true, peerEdits: false };
    this.coord.touch(s); this.coord.emitMeta(s); this.coord.emitList();
    this.connect(s);
    return s.id;
  }

  connect(s) {
    const g = { ctrl: null, stopped: false };
    this.guests.set(s.id, g);
    (async () => {
      let delay = 1500;
      while (!g.stopped && s.share && s.share.role === 'guest') {
        const sh = s.share;
        g.ctrl = new AbortController();
        try {
          const r = await fetch(`http://${sh.host}:${sh.port}/share/events`, { headers: { Authorization: `Bearer ${sh.key}`, 'X-Dual-Name': encodeURIComponent(this.name) }, signal: g.ctrl.signal });
          if (r.status === 401) { this.setStatus(s, 'ended', { lastError: `${sh.peerName} stopped sharing this chat.` }); this.coord.addNote(s, `${sh.peerName} stopped sharing this chat. Your copy stays here.`, 'warning'); this.guests.delete(s.id); return; }
          if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
          delay = 1500;
          const reader = r.body.getReader();
          const dec = new TextDecoder();
          let buf = '';
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            if (buf.length > MAX_EVENT) throw new Error('event too large');
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
              const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
              const line = chunk.split('\n').find((l) => l.startsWith('data: '));
              if (!line) continue;
              let ev; try { ev = JSON.parse(line.slice(6)); } catch { continue; }
              this.onHostEvent(s, ev);
            }
          }
        } catch (e) {
          if (g.stopped) return;
          if (s.share && s.share.status !== 'offline') this.setStatus(s, 'offline', { lastError: `Can't reach ${s.share.peerName}'s Dual. Is their Dual open and Tailscale on?` });
        }
        if (g.stopped) return;
        if (s.share && s.share.status === 'connected') this.setStatus(s, 'offline', { lastError: `Lost the connection to ${s.share.peerName}. Reconnecting…` });
        await sleep(delay);
        delay = Math.min(delay * 2, 20000);
      }
    })();
  }

  onHostEvent(s, ev) {
    if (!s.share) return;
    if (ev.type === 'hello') {
      const name = cleanName(ev.name);
      const firstTime = s.share.status !== 'connected' && !s.share.everConnected;
      this.setStatus(s, 'connected', { peerName: name, lastError: '', everConnected: true });
      if (firstTime) this.coord.addNote(s, `You joined ${name}'s chat. You both see everything here live.`, 'success');
      for (const raw of ev.messages || []) this.incoming(s, raw, false);
      // send what we wrote while disconnected (the host ignores what it already has)
      const mine = s.messages.filter(shareable).filter((m) => m.status !== 'streaming').map(serialize);
      for (let i = 0, size = 0, batch = []; i <= mine.length; i++) {
        const m = mine[i];
        const n = m ? JSON.stringify(m).length : 0;
        if (batch.length && (!m || size + n > 1e6 || batch.length >= 200)) { this.post(s, { messages: batch, live: false }); batch = []; size = 0; }
        if (m) { batch.push(m); size += n; }
      }
    } else if (ev.type === 'message') this.incoming(s, ev.message, true);
    else if (ev.type === 'ended') {
      const g = this.guests.get(s.id); if (g) g.stopped = true;
      this.guests.delete(s.id);
      this.setStatus(s, 'ended', { lastError: `${s.share.peerName} stopped sharing this chat.` });
      this.coord.addNote(s, `${s.share.peerName} stopped sharing this chat. Your copy stays here.`, 'warning');
    }
  }

  post(s, body) {
    const sh = s.share;
    if (!sh || sh.role !== 'guest') return;
    const prev = this.chains.get(s.id) || Promise.resolve();
    const next = prev.then(() => fetch(`http://${sh.host}:${sh.port}/share/message`, {
      method: 'POST', headers: { Authorization: `Bearer ${sh.key}`, 'X-Dual-Name': encodeURIComponent(this.name), 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
    }).then((r) => { if (r.status === 401 && s.share) this.setStatus(s, 'ended', { lastError: `${sh.peerName} stopped sharing this chat.` }); }).catch(() => {}));
    this.chains.set(s.id, next);
  }

  // ------------------------------------------------------------ both sides
  /** Called by the coordinator whenever one of our messages changes. */
  outgoing(s, m) {
    if (!s.share || !shareable(m) || s.share.status === 'ended') return;
    const now = Date.now();
    const send = () => {
      this.timers.delete(m.id);
      this.lastSent.set(m.id, Date.now());
      if (m.status !== 'streaming') this.lastSent.delete(m.id);
      const ser = serialize(m);
      if (s.share.role === 'host') {
        const data = `data: ${JSON.stringify({ type: 'message', message: ser })}\n\n`;
        for (const res of this.hostConns.get(s.id) || []) { try { if (res.writableLength > MAX_BACKLOG) res.destroy(); else res.write(data); } catch {} }
      } else this.post(s, { messages: [ser], live: true });
    };
    if (m.status !== 'streaming') { clearTimeout(this.timers.get(m.id)); return send(); }
    if (this.timers.has(m.id)) return;
    const wait = STREAM_MS - (now - (this.lastSent.get(m.id) || 0));
    if (wait <= 0) send(); else this.timers.set(m.id, setTimeout(send, wait));
  }

  incoming(s, raw, live) {
    const sh = s.share;
    if (!sh) return;
    const m = sanitize(raw, sh.peerName || 'Friend');
    if (!m) return;
    const existing = s.messages.find((x) => x.id === m.id);
    const pend = this.pending.get(s.id) || new Map();
    this.pending.set(s.id, pend);
    if (existing) {
      if (m.status === 'streaming' && existing.status !== 'streaming') return; // a late streaming update
      if (existing.superseded === m.superseded && existing.status === m.status && existing.text === m.text) return;
      Object.assign(existing, m);
      this.coord.emitMessage(s, existing); this.coord.touch(s);
      return;
    }
    if (m.status === 'streaming') {
      // shown live, but stored (and given to our agents) only when it is finished
      const now = Date.now();
      for (const [k, v] of pend) if (now - (v.seenAt || 0) > 10 * 60 * 1000) pend.delete(k);
      if (!pend.has(m.id) && pend.size >= MAX_PENDING) return;
      m.seenAt = now;
      pend.set(m.id, m);
      this.coord.emit({ type: 'message', sessionId: s.id, message: m });
      return;
    }
    pend.delete(m.id);
    const remote = s.messages.filter((x) => x.remote);
    if (remote.length >= MAX_REMOTE || remote.reduce((n, x) => n + (x.text || '').length, 0) + m.text.length > MAX_REMOTE_BYTES) return;
    const minute = Date.now() - 60000;
    const recent = (this.rate.get(s.id) || []).filter((t) => t > minute);
    if (live) { if (recent.length >= RATE) return; recent.push(Date.now()); this.rate.set(s.id, recent); }
    s.messages.push(m);
    this.coord.emitMessage(s, m); this.coord.touch(s); this.coord.emitList();
    if (live && m.role === 'user' && !m.superseded && sh.answerPeer !== false && sh.status !== 'ended') this.coord.peerAsked(s);
  }

  set(id, patch) {
    const s = this.coord.get(id);
    if (!s.share) return this.info(id);
    if ('answerPeer' in patch) s.share.answerPeer = !!patch.answerPeer;
    if ('peerEdits' in patch) s.share.peerEdits = !!patch.peerEdits;
    this.coord.touch(s); this.coord.emitMeta(s);
    return this.info(id);
  }

  /** Host: stop sharing. Guest: leave. The messages stay in the chat. */
  stop(id) {
    const s = this.coord.get(id);
    if (!s.share) return this.info(id);
    const role = s.share.role;
    if (role === 'host') { for (const res of this.hostConns.get(id) || []) { try { res.end(`data: ${JSON.stringify({ type: 'ended' })}\n\n`); } catch {} } this.hostConns.delete(id); }
    else { const g = this.guests.get(id); if (g) { g.stopped = true; g.ctrl && g.ctrl.abort(); } this.guests.delete(id); }
    delete s.share;
    this.pending.delete(id); this.rate.delete(id);
    this.coord.addNote(s, role === 'host' ? 'You stopped sharing this chat.' : 'You left the shared chat. Your copy stays here.');
    this.coord.touch(s); this.coord.emitMeta(s); this.coord.emitList();
    if (!this.hosting()) { for (const srv of this.servers) { try { srv.close(); } catch {} } this.servers = []; }
    return this.info(id);
  }

  /** A chat is being deleted. */
  forget(id) {
    this.pending.delete(id); this.rate.delete(id);
    const g = this.guests.get(id); if (g) { g.stopped = true; g.ctrl && g.ctrl.abort(); this.guests.delete(id); }
    for (const res of this.hostConns.get(id) || []) { try { res.end(); } catch {} }
    this.hostConns.delete(id);
  }
}

module.exports = { Share, decodeInvite, encodeInvite, tailscaleIp, sanitize, serialize };

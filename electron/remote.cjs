// Remote control from a phone, over Tailscale.
//
// When turned on, Dual serves its normal UI and API on this PC's Tailscale address (100.64.0.0/10)
// too, so only devices signed in to the same tailnet can reach it. Each paired phone has its own
// secret key (shown once, inside a QR code); only a hash is stored, and removing the phone revokes it.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { tailscaleIp } = require('./link.cjs');

const DEFAULT_PORT = 47822;
const hash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
const clean = (n) => String(n || '').normalize('NFKC').replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 30) || 'Phone';

class Remote {
  /** handler: (req, res, device) => void, the normal Dual request handler in remote mode. */
  constructor(dataDir, handler, emit) {
    this.file = path.join(dataDir, 'remote.json');
    this.handler = handler;
    this.emit = emit;
    this.cfg = { enabled: false, port: DEFAULT_PORT, devices: [] };
    try { this.cfg = { ...this.cfg, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch {}
    this.server = null; this.ip = null; this.port = null; this.error = ''; this.starting = null;
    this.online = new Map(); // device id -> open event streams
  }

  save() { try { fs.writeFileSync(this.file, JSON.stringify(this.cfg)); } catch {} }

  start() {
    if (this.cfg.enabled) this.ensure().catch(() => {});
    this.watch = setInterval(() => { if (this.cfg.enabled && (!this.server || tailscaleIp() !== this.ip)) this.ensure().catch(() => {}); }, 15000);
  }
  stop() { clearInterval(this.watch); this.close(); }
  close() { if (this.server) { try { this.server.close(); this.server.closeAllConnections?.(); } catch {} } this.server = null; this.port = null; }

  ensure() {
    if (!this.starting) this.starting = this.listen().finally(() => { this.starting = null; });
    return this.starting;
  }
  async listen() {
    const ip = tailscaleIp();
    if (!ip) { this.error = 'Tailscale is not connected on this PC. Open Tailscale and sign in.'; this.close(); this.changed(); throw new Error(this.error); }
    if (this.server && ip === this.ip) return;
    this.close();
    const want = Number(this.cfg.port) || DEFAULT_PORT;
    let last;
    for (let p = want; p < want + 6; p++) {
      try {
        const srv = http.createServer((req, res) => {
          const dev = this.device(req);
          if (!dev) { res.writeHead(401, { 'Content-Type': 'text/plain' }); return res.end('This phone is not paired with Dual, or it was removed. Scan the QR code in Dual: Settings > Remote.'); }
          dev.lastSeen = Date.now();
          this.handler(req, res, dev);
        });
        await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(p, ip, () => { srv.off('error', reject); resolve(); }); });
        srv.on('error', () => {});
        this.server = srv; this.ip = ip; this.port = p; this.error = '';
        this.changed();
        return;
      } catch (e) { last = e; }
    }
    this.error = `Couldn't open the remote port: ${last && last.message}`;
    this.changed();
    throw new Error(this.error);
  }

  /** The paired phone making this request, by its key (header, ?t= or the page's own URL). */
  device(req) {
    const url = new URL(req.url, 'http://x');
    const key = req.headers['x-dual-token'] || url.searchParams.get('t') || '';
    // the page itself and its static files carry no key: they are only the app's code
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/attachments/')) return { id: 'static', static: true };
    if (!/^[0-9a-f]{48}$/.test(String(key))) return null;
    const h = Buffer.from(hash(key));
    return this.cfg.devices.find((d) => crypto.timingSafeEqual(Buffer.from(d.keyHash), h)) || null;
  }

  info() {
    return {
      enabled: !!this.cfg.enabled, tailscale: !!tailscaleIp(), ip: this.ip, port: this.port, error: this.error, listening: !!this.server,
      devices: this.cfg.devices.map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt, lastSeen: d.lastSeen || 0, online: (this.online.get(d.id) || 0) > 0 })),
    };
  }
  changed() { this.emit({ type: 'remote', remote: this.info() }); }

  async set(patch) {
    if ('enabled' in patch) {
      this.cfg.enabled = !!patch.enabled; this.save();
      if (this.cfg.enabled) { try { await this.ensure(); } catch {} } else { this.close(); this.changed(); }
    }
    return this.info();
  }

  /** Pair a new phone: returns the address to put in the QR code (shown once). */
  async add(name) {
    if (!this.cfg.enabled) { this.cfg.enabled = true; this.save(); }
    await this.ensure();
    if (this.cfg.devices.length >= 10) throw new Error('You already have 10 phones paired. Remove one first.');
    const key = crypto.randomBytes(24).toString('hex');
    const dev = { id: crypto.randomBytes(6).toString('hex'), name: clean(name), keyHash: hash(key), createdAt: Date.now(), lastSeen: 0 };
    this.cfg.devices.push(dev); this.save(); this.changed();
    return { url: `http://${this.ip}:${this.port}/#t=${key}`, id: dev.id, info: this.info() };
  }

  remove(id) {
    this.cfg.devices = this.cfg.devices.filter((d) => d.id !== id);
    this.save();
    // end its open streams right away
    for (const [res, devId] of this.streams || []) if (devId === id) { try { res.destroy(); } catch {} }
    this.changed();
    return this.info();
  }

  /** The server tells us about a phone's event stream, so "online" is shown and removal can cut it. */
  track(res, dev) {
    if (!this.streams) this.streams = new Map();
    this.streams.set(res, dev.id);
    this.online.set(dev.id, (this.online.get(dev.id) || 0) + 1);
    this.changed();
    res.on('close', () => { this.streams.delete(res); this.online.set(dev.id, Math.max(0, (this.online.get(dev.id) || 1) - 1)); this.changed(); });
  }
}

module.exports = { Remote };

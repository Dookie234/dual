// Remote control from a phone, over the local Wi-Fi or Tailscale.
//
// When turned on, Dual serves its normal UI and API on this PC's Tailscale address (100.64.0.0/10)
// too, so only devices signed in to the same tailnet can reach it. Each paired phone has its own
// secret key (shown once, inside a QR code); only a hash is stored, and removing the phone revokes it.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { tailscaleIp } = require('./link.cjs');

/** This PC's address on the local network (Wi-Fi or cable), for phones on the same network. */
function lanIp() {
  if (process.env.DUAL_LAN_IP) return process.env.DUAL_LAN_IP; // tests
  let best = null;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (/vethernet|virtualbox|vmware|wsl|hyper-v|docker|tailscale|loopback/i.test(name)) continue;
    for (const a of list || []) {
      if ((a.family !== 'IPv4' && a.family !== 4) || a.internal) continue;
      const [x, y] = a.address.split('.').map(Number);
      const priv = x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168);
      if (!priv) continue;
      if (/wi-?fi|wlan|wireless/i.test(name)) return a.address; // prefer Wi-Fi
      best = best || a.address;
    }
  }
  return best;
}

const DEFAULT_PORT = 47822;
const hash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
const clean = (n) => String(n || '').normalize('NFKC').replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 30) || 'Phone';

class Remote {
  /** handler: (req, res, device) => void, the normal Dual request handler in remote mode. */
  constructor(dataDir, handler, emit) {
    this.file = path.join(dataDir, 'remote.json');
    this.handler = handler;
    this.emit = emit;
    this.cfg = { enabled: false, port: DEFAULT_PORT, devices: [], network: 'wifi' }; // 'wifi': any network the PC is on; 'tailscale': only the tailnet
    try { this.cfg = { ...this.cfg, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch {}
    this.server = null; this.ip = null; this.port = null; this.error = ''; this.starting = null;
    this.online = new Map(); // device id -> open event streams
  }

  save() { try { fs.writeFileSync(this.file, JSON.stringify(this.cfg)); } catch {} }

  start() {
    if (this.cfg.enabled) this.ensure().catch(() => {});
    this.watch = setInterval(() => {
      if (!this.cfg.enabled) return;
      if (!this.server || (this.cfg.network === 'tailscale' && tailscaleIp() !== this.ip)) this.ensure().catch(() => {});
      else if (this.cfg.network !== 'tailscale' && this.address() !== this.ip) { this.ip = this.address(); this.changed(); } // Wi-Fi address changed
    }, 15000);
  }
  stop() { clearInterval(this.watch); this.close(); }
  close() { if (this.server) { try { this.server.close(); this.server.closeAllConnections?.(); } catch {} } this.server = null; this.port = null; }

  ensure() {
    if (!this.starting) this.starting = this.listen().finally(() => { this.starting = null; });
    return this.starting;
  }
  /** The address phones use (put in the QR code). */
  address() { return this.cfg.network === 'tailscale' ? tailscaleIp() : (lanIp() || tailscaleIp()); }

  async listen() {
    const tail = this.cfg.network === 'tailscale';
    const ip = this.address();
    if (!ip) { this.error = tail ? 'Tailscale is not connected on this PC. Open Tailscale and sign in.' : 'This PC isn\'t connected to a network.'; this.close(); this.changed(); throw new Error(this.error); }
    if (this.server && ip === this.ip && this.bound === (tail ? ip : '0.0.0.0')) return;
    this.close();
    const bindTo = tail ? ip : (process.env.DUAL_LAN_IP || '0.0.0.0');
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
        await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(p, bindTo, () => { srv.off('error', reject); resolve(); }); });
        srv.on('error', () => {});
        this.server = srv; this.ip = ip; this.port = p; this.error = ''; this.bound = tail ? ip : '0.0.0.0';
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
      enabled: !!this.cfg.enabled, tailscale: !!tailscaleIp(), network: this.cfg.network === 'tailscale' ? 'tailscale' : 'wifi', canWifi: !!lanIp(), ip: this.ip, port: this.port, error: this.error, listening: !!this.server,
      devices: this.cfg.devices.map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt, lastSeen: d.lastSeen || 0, online: (this.online.get(d.id) || 0) > 0 })),
    };
  }
  changed() { this.emit({ type: 'remote', remote: this.info() }); }

  async set(patch) {
    if (patch.network === 'wifi' || patch.network === 'tailscale') {
      this.cfg.network = patch.network; this.save();
      if (this.cfg.enabled) { this.close(); try { await this.ensure(); } catch {} } else this.changed();
    }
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
    return { url: `http://${this.address() || this.ip}:${this.port}/#t=${key}`, id: dev.id, info: this.info() };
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

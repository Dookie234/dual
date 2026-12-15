// Automatic updates from GitHub releases.
//
// Stages: idle -> checking -> (none | available) -> downloading -> verifying -> (ready) -> installing
//         -> [Dual restarts] -> completed;  any step can end in failed or cancelled.
// The backend owns the state; the window only draws what it is told (emit 'update').
//
// Safety:
//  - only the configured repository is used, over HTTPS (a local test feed is allowed on 127.0.0.1 only)
//  - the installer's SHA-256 must match the checksum GitHub publishes for the release asset
//    (or the DualSetup.exe.sha256 file in the release); otherwise it is never run
//  - the installer swaps folders and restores the old version if anything fails (installer/DualSetup.cs)
//  - one update at a time; never restarts while an agent is working unless the user says so
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');

const REPO = 'Dookie234/dual';
const ASSET = 'DualSetup.exe';
const CHECK_EVERY = 6 * 60 * 60 * 1000;
const UA = 'Dual-Updater';

function feedUrl() {
  const f = process.env.DUAL_UPDATE_FEED;
  if (f && /^http:\/\/127\.0\.0\.1:\d+\//.test(f)) return f; // tests only
  return `https://api.github.com/repos/${REPO}/releases/latest`;
}

function cmpVersion(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/** "What's new" bullets from the release text: plain lines, no markdown. */
function releaseNotes(body) {
  return String(body || '').split(/\r?\n/)
    .map((l) => l.trim()).filter((l) => /^[-*•]\s+/.test(l))
    .map((l) => l.replace(/^[-*•]\s+/, '').replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim())
    .filter(Boolean).slice(0, 6);
}

const MESSAGES = {
  network: 'The download was interrupted. Please check your connection.',
  server: "The update server isn't available right now.",
  verify: "The downloaded file didn't pass verification, so it wasn't installed.",
  storage: "There isn't enough free disk space for the update.",
  access: "Dual couldn't write the update files.",
  install: "The installer couldn't finish, so Dual wasn't changed.",
  incompatible: "This release doesn't include a Windows installer.",
  partial: 'The new version was installed, but setup reported a problem. Reinstall Dual if something looks wrong.',
  source: 'This copy of Dual runs from its source code, so it updates with git pull instead.',
};

class UpdateError extends Error {
  constructor(category, detail) { super(MESSAGES[category] || detail || 'Unknown error'); this.category = category; this.detail = detail || ''; }
}

function classify(e) {
  if (e instanceof UpdateError) return e;
  const code = e && (e.code || (e.cause && e.cause.code)) || '';
  const msg = String((e && e.message) || e);
  if (code === 'ENOSPC') return new UpdateError('storage', `${code} ${msg}`);
  if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') return new UpdateError('access', `${code} ${msg}`);
  return new UpdateError('network', `${code ? code + ' ' : ''}${msg}`);
}

/** Removes personal paths from technical details before they are shown or copied. */
function scrub(text) {
  let t = String(text || '');
  const home = os.homedir();
  if (home) t = t.split(home).join('%USERPROFILE%');
  return t.replace(/[0-9a-f]{40,}/gi, (h) => h.slice(0, 12) + '…');
}

class Updater {
  /**
   * @param {object} o
   * @param {string} o.dataDir     Dual's data folder
   * @param {string} o.version     running version
   * @param {(ev: object) => void} o.emit
   * @param {() => boolean} o.isBusy          an agent is working
   * @param {() => object} o.settings
   * @param {() => Promise<void>} o.prepareRestart  hand over port/token, stop agents, save sessions
   * @param {() => void} o.exit                  quit the server (the installer starts the new version)
   */
  constructor(o) {
    this.o = o;
    this.dir = path.join(o.dataDir, 'updates');
    this.pendingFile = path.join(o.dataDir, 'update-pending.json');
    this.resultFile = path.join(o.dataDir, 'update-result.json');
    this.status = { stage: 'idle', currentVersion: o.version, visible: false, canCancel: false, requiresRestart: false };
    this.release = null;
    this.abort = null;
    this.waitTimer = null;
    this.timer = null;
  }

  // ------------------------------------------------------------ state
  set(patch) {
    this.status = { ...this.status, ...patch, currentVersion: this.o.version };
    this.o.emit({ type: 'update', status: this.status });
  }
  get() { return this.status; }
  busyStage() { return ['checking', 'downloading', 'verifying', 'installing'].includes(this.status.stage); }

  /** On server start: report the result of an update that just ran, then check for new ones. */
  start() {
    let pending = null, result = null;
    try { pending = JSON.parse(fs.readFileSync(this.pendingFile, 'utf8')); } catch {}
    try { result = JSON.parse(fs.readFileSync(this.resultFile, 'utf8')); } catch {}
    try { fs.unlinkSync(this.pendingFile); } catch {}
    try { fs.unlinkSync(this.resultFile); } catch {}
    this.cleanDownloads();
    if (pending) {
      const fresh = Date.now() - (pending.at || 0) < 30 * 60 * 1000;
      const nowCurrent = cmpVersion(this.o.version, pending.to) >= 0;
      if (fresh && nowCurrent && (result ? result.ok : true)) {
        this.set({ stage: 'completed', visible: true, fromVersion: pending.from, targetVersion: this.o.version, notes: pending.notes || [], requiresRestart: false });
      } else if (fresh) {
        const category = nowCurrent ? 'partial' : (result && result.category) || 'install';
        // we are running, and it is the old version: the current version is verifiably still available
        this.set({ stage: 'failed', visible: true, category, errorMessage: MESSAGES[category] || MESSAGES.install, details: scrub((result && result.error) || 'The installer did not report a result.'), currentStillAvailable: !nowCurrent, targetVersion: pending.to });
      }
    }
    setTimeout(() => { if (!this.status.visible) this.check('startup').catch(() => {}); }, 2500);
    this.timer = setInterval(() => { if (!this.busyStage() && this.status.stage !== 'ready') this.check('periodic').catch(() => {}); }, CHECK_EVERY);
    this.timer.unref?.();
  }

  stop() { clearInterval(this.timer); clearInterval(this.waitTimer); this.abort?.abort(); }

  isInstalledCopy() {
    if (process.env.DUAL_UPDATE_INSTALLED === '1') return true; // tests
    const app = path.resolve(__dirname, '..');
    const expected = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Dual', 'app');
    return process.platform === 'win32' && app.toLowerCase() === path.resolve(expected).toLowerCase()
      && fs.existsSync(path.join(path.dirname(app), 'DualSetup.exe'));
  }

  // ------------------------------------------------------------ check
  async check(trigger = 'manual') {
    if (this.busyStage()) return this.status;
    const visible = trigger === 'manual';
    this.set({ stage: 'checking', trigger, visible, errorMessage: undefined, category: undefined, details: undefined, progress: undefined, downloadedBytes: undefined, totalBytes: undefined, bytesPerSecond: undefined, estimatedSecondsRemaining: undefined });
    let rel;
    try {
      const r = await fetch(feedUrl(), { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new UpdateError('server', `HTTP ${r.status} from the release feed`);
      rel = await r.json();
    } catch (e) {
      const err = classify(e);
      // a failed background check stays quiet; Dual just tries again later
      if (!visible) { this.set({ stage: 'idle', visible: false }); return this.status; }
      return this.fail(err);
    }
    this.lastChecked = Date.now();
    const tag = String(rel.tag_name || '');
    if (!tag || rel.draft || rel.prerelease || cmpVersion(tag, this.o.version) <= 0) {
      this.set({ stage: visible ? 'none' : 'idle', visible, lastChecked: this.lastChecked });
      return this.status;
    }
    const asset = (rel.assets || []).find((a) => a.name === ASSET);
    const sumAsset = (rel.assets || []).find((a) => a.name === ASSET + '.sha256');
    this.release = { version: tag.replace(/^v/, ''), asset, sumAsset, notes: releaseNotes(rel.body), url: rel.html_url };
    const base = { targetVersion: this.release.version, notes: this.release.notes, lastChecked: this.lastChecked };
    if (!asset) {
      if (!visible) { this.set({ stage: 'idle', visible: false }); return this.status; }
      return this.fail(new UpdateError('incompatible', `Release ${tag} has no ${ASSET}`), base);
    }
    const auto = this.o.settings().autoUpdate !== false;
    if (auto && trigger !== 'manual') return this.download({ ...base, visible: trigger === 'startup' });
    this.set({ ...base, stage: 'available', visible: true });
    return this.status;
  }

  // ------------------------------------------------------------ download + verify
  async download(extra = {}) {
    if (!this.release || !this.release.asset) return this.check('manual');
    if (this.locked || ['downloading', 'verifying', 'installing'].includes(this.status.stage)) return this.status;
    this.locked = true;
    try { return await this.downloadLocked(extra); } finally { this.locked = false; }
  }

  async downloadLocked(extra) {
    const { asset, version } = this.release;
    const visible = extra.visible !== undefined ? extra.visible : true;
    fs.mkdirSync(this.dir, { recursive: true });
    const file = path.join(this.dir, `DualSetup-${version}.exe`);
    const part = file + '.part';
    const expected = await this.expectedHash().catch(() => null);

    // already downloaded and verified earlier (for example "Later" last time)
    if (expected && fs.existsSync(file) && (await sha256(file)) === expected) {
      this.file = file;
      return this.ready({ ...extra, visible: true });
    }

    if (!(await this.enoughSpace((asset.size || 0) * 3))) return this.fail(new UpdateError('storage'), extra);
    const ctrl = new AbortController();
    this.abort = ctrl;
    this.set({ ...extra, stage: 'downloading', visible, canCancel: true, progress: undefined, downloadedBytes: 0, totalBytes: undefined, bytesPerSecond: undefined, estimatedSecondsRemaining: undefined, errorMessage: undefined, details: undefined });

    const hash = crypto.createHash('sha256');
    let got = 0;
    try {
      const r = await fetch(asset.browser_download_url, { headers: { 'User-Agent': UA }, signal: ctrl.signal, redirect: 'follow' });
      if (!r.ok || !r.body) throw new UpdateError('server', `HTTP ${r.status} downloading ${ASSET}`);
      const len = Number(r.headers.get('content-length')) || 0;
      const total = len || asset.size || 0; // unknown size: no total, indeterminate bar
      const started = Date.now();
      let lastEmit = 0, rate = 0, lastT = started, lastGot = 0;
      const report = () => {
        const now = Date.now();
        if (now - lastEmit >= 100) {
          const dt = (now - lastT) / 1000;
          if (dt > 0) { const inst = (got - lastGot) / dt; rate = rate ? rate * 0.8 + inst * 0.2 : inst; } // smoothed speed
          lastT = now; lastGot = got; lastEmit = now;
          const stable = now - started > 2000;
          this.set({
            downloadedBytes: got, totalBytes: total || undefined,
            progress: total ? Math.min(1, got / total) : undefined,
            bytesPerSecond: stable ? Math.round(rate) : undefined,
            estimatedSecondsRemaining: stable && total && rate > 0 ? Math.max(1, Math.round((total - got) / rate)) : undefined,
          });
        }
      };
      // pipeline: backpressure, write errors and cancellation all end in one place, and the file is closed after
      const meter = new Transform({ transform(chunk, _enc, cb) { got += chunk.length; hash.update(chunk); report(); cb(null, chunk); } });
      await pipeline(Readable.fromWeb(r.body), meter, fs.createWriteStream(part), { signal: ctrl.signal });
      if (this.cancelled) throw new Error('cancelled');
      if (total && got !== total) throw new UpdateError('network', `Got ${got} of ${total} bytes`);
    } catch (e) {
      try { fs.unlinkSync(part); } catch {}
      this.abort = null;
      if (this.cancelled) { this.cancelled = false; this.set({ stage: 'cancelled', canCancel: false, visible: true }); return this.status; }
      return this.fail(classify(e));
    }
    this.abort = null;
    this.set({ stage: 'verifying', canCancel: false, downloadedBytes: got, progress: 1, bytesPerSecond: undefined, estimatedSecondsRemaining: undefined });

    // verify: checksum published by GitHub for this asset, size, and a Windows program header
    try {
      const digest = hash.digest('hex');
      if (!expected) throw new UpdateError('verify', 'No checksum was published for this release.');
      if (digest !== expected) throw new UpdateError('verify', `SHA-256 mismatch: got ${digest.slice(0, 16)}…, expected ${expected.slice(0, 16)}…`);
      if (asset.size && got !== asset.size) throw new UpdateError('verify', `Size ${got} does not match ${asset.size}`);
      const fd = fs.openSync(part, 'r'); const head = Buffer.alloc(2); fs.readSync(fd, head, 0, 2, 0); fs.closeSync(fd);
      if (head.toString('latin1') !== 'MZ') throw new UpdateError('verify', 'Not a Windows program');
      fs.renameSync(part, file);
    } catch (e) {
      try { fs.unlinkSync(part); } catch {}
      return this.fail(classify(e));
    }
    this.file = file;
    await new Promise((r) => setTimeout(r, 450)); // let the verified state be seen; no fake progress
    return this.ready({ visible: true });
  }

  async expectedHash() {
    const { asset, sumAsset } = this.release;
    const m = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest || '');
    if (m) return m[1].toLowerCase();
    if (sumAsset) {
      const r = await fetch(sumAsset.browser_download_url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
      const t = r.ok ? await r.text() : '';
      const h = /\b([0-9a-f]{64})\b/i.exec(t);
      if (h) return h[1].toLowerCase();
    }
    return null;
  }

  async enoughSpace(bytes) {
    try { const s = await fs.promises.statfs(this.dir); return s.bavail * s.bsize > bytes + 50e6; } catch { return true; }
  }

  cancel() {
    if (this.status.stage !== 'downloading' || !this.abort) return this.status;
    this.cancelled = true;
    this.abort.abort();
    return this.status;
  }

  // ------------------------------------------------------------ install
  /** Downloaded and verified. Install now, or wait when an agent is busy. */
  ready(extra = {}) {
    const busy = this.o.isBusy();
    if (!busy && extra.visible !== false && this.status.trigger !== 'periodic') return this.install('auto');
    this.set({ ...extra, stage: 'ready', visible: extra.visible !== false || busy, busy, requiresRestart: true, canCancel: false, progress: 1 });
    return this.status;
  }

  async install(when = 'now') {
    if (this.status.stage === 'installing' || this.installing) return this.status;
    if (!this.file || !fs.existsSync(this.file)) return this.download();
    clearInterval(this.waitTimer);
    if (when === 'after' && this.o.isBusy()) {
      this.set({ stage: 'ready', waitingForIdle: true, busy: true, visible: true });
      this.waitTimer = setInterval(() => { if (!this.o.isBusy()) { clearInterval(this.waitTimer); this.install('auto'); } }, 1500);
      return this.status;
    }
    if (!this.isInstalledCopy()) return this.fail(new UpdateError('source'), { currentStillAvailable: true });
    if (when === 'auto' && this.o.isBusy()) return this.ready({ visible: true }); // a turn started meanwhile: ask again
    this.installing = true;
    this.set({ stage: 'installing', visible: true, waitingForIdle: false, busy: false, canCancel: false, requiresRestart: true, progress: undefined });
    try {
      fs.writeFileSync(this.pendingFile, JSON.stringify({ from: this.o.version, to: this.release.version, notes: this.release.notes, at: Date.now() }));
      try { fs.unlinkSync(this.resultFile); } catch {}
      // order matters: save everything and hand over the port first, then start the installer, then quit
      await this.o.prepareRestart(); // blocks new turns first, then stops and saves
      await new Promise((r) => setTimeout(r, 400)); // let the window draw "Installing"
      const log = fs.openSync(path.join(this.dir, 'install.log'), 'w');
      // cwd outside the app folder, so the installer never holds a lock on the folder it swaps
      const child = spawn(this.file, ['--update', '--result', this.resultFile], { cwd: this.dir, detached: true, stdio: ['ignore', log, log], windowsHide: true });
      await new Promise((res, rej) => { child.once('spawn', res); child.once('error', rej); });
      child.unref();
      setTimeout(() => this.o.exit(), 300);
    } catch (e) {
      this.installing = false;
      this.o.unblock?.();
      try { fs.unlinkSync(this.pendingFile); } catch {}
      return this.fail(new UpdateError('install', e.message));
    }
    return this.status;
  }

  later() {
    clearInterval(this.waitTimer);
    // keep a verified download for next time; just hide the dialog
    this.set({ visible: false, waitingForIdle: false });
    return this.status;
  }

  dismiss() {
    if (['downloading', 'verifying', 'installing'].includes(this.status.stage)) return this.status;
    this.set({ stage: this.status.stage === 'ready' ? 'ready' : 'idle', visible: false });
    return this.status;
  }

  retry() {
    if (this.release && this.release.asset && this.status.category !== 'server' && this.status.category !== 'incompatible') return this.download({ visible: true, trigger: 'manual' });
    return this.check('manual');
  }

  fail(err, extra = {}) {
    this.abort = null;
    this.set({ stage: 'failed', visible: true, canCancel: false, category: err.category, errorMessage: err.message, details: scrub(err.detail || err.message), currentStillAvailable: true, ...extra });
    return this.status;
  }

  cleanDownloads() {
    try {
      for (const f of fs.readdirSync(this.dir)) {
        const m = /^DualSetup-(.+)\.exe(\.part)?$/.exec(f);
        if (m && (m[2] || cmpVersion(m[1], this.o.version) <= 0)) fs.unlinkSync(path.join(this.dir, f));
      }
    } catch {}
  }
}

function sha256(file) {
  return new Promise((res, rej) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej);
  });
}

module.exports = { Updater, cmpVersion, releaseNotes };

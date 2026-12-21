// In browser-app mode there is no Electron preload, so window.dual is provided
// over HTTP (calls) + Server-Sent Events (live updates) to the local Dual server.
import type { DualApi, DualEvent } from './types';

/** URL for a saved (pasted) image, for thumbnails. Null when not available. */
export function imageUrl(file: string): string | null {
  if (!/[\\/]attachments[\\/][^\\/]+\.(png|jpe?g|gif|webp)$/i.test(file)) return null;
  const t = sessionStorage.getItem('dual-token');
  return t ? `/attachments/${encodeURIComponent(file.split(/[\\/]/).pop()!)}?t=${encodeURIComponent(t)}` : null;
}
/** True when this page runs on a phone (remote control), not in the PC's own window. */
/** The key this page uses (for links to files, which can't carry a header). */
export const dualToken = () => sessionStorage.getItem('dual-token') || '';
export const isRemoteClient = () => !/^(127\.0\.0\.1|localhost)$/.test(location.hostname);
/** Both phone apps expose this bridge. Only the iPhone host provides openSkyTok. */
export const androidApp = () => (window as unknown as { DualAndroid?: { rescan(): void; status?(json: string): void; setNative?(on: boolean): void; skyTokAvailable?: boolean; openSkyTok?(): void; copySkyTokLogs?(): void } }).DualAndroid;
export const IMAGE_RE = /\.(png|jpe?g|gif|webp)$/i;

export function installWebApi() {
  if (window.dual) return; // Electron preload already provided it
  const hash = new URLSearchParams(location.hash.slice(1));
  // a phone keeps its key, so the page reopens without the QR code (the PC's window gets a new one each start)
  const keep = isRemoteClient() ? localStorage : sessionStorage;
  const token = hash.get('t') || keep.getItem('dual-token') || sessionStorage.getItem('dual-token') || '';
  sessionStorage.setItem('dual-token', token);
  if (isRemoteClient() && token) localStorage.setItem('dual-token', token);
  // keep the token out of the PC window's address bar. On a phone it stays: "Add to Home Screen" saves this
  // address, and a home-screen app on iPhone doesn't share Safari's storage.
  if (location.hash && !isRemoteClient()) history.replaceState(null, '', location.pathname);

  const call = (name: string) => async (...args: unknown[]) => {
    const r = await fetch(`/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dual-Token': token }, body: JSON.stringify(args) });
    const data = await r.json().catch(() => null);
    if (r.status === 401 && isRemoteClient()) { localStorage.removeItem('dual-token'); window.dispatchEvent(new Event('dual-unpaired')); }
    if (!r.ok) throw new Error(data?.error || `Request failed (${r.status})`);
    return data;
  };

  const listeners = new Set<(ev: DualEvent) => void>();
  // tell the server when the window is really closing (sleep or a dropped connection is not a close)
  window.addEventListener('pagehide', () => { try { navigator.sendBeacon(`/api/bye?t=${encodeURIComponent(token)}`); } catch { /* ignore */ } });
  let downSince = 0;
  const setDown = (down: boolean) => {
    if (down && !downSince) downSince = Date.now();
    if (!down) downSince = 0;
    const lost = down && Date.now() - downSince > 4000;
    listeners.forEach((l) => l({ type: 'connection', ok: !lost }));
  };
  let dropped = false; // the stream broke at least once since it last opened
  const connect = () => {
    const es = new EventSource(`/api/events?t=${encodeURIComponent(token)}`);
    es.onopen = () => {
      setDown(false);
      // Any reconnect may be a different server (for example right after an update): always resync,
      // however short the gap was.
      if (dropped) { dropped = false; listeners.forEach((l) => l({ type: 'connection', ok: true, reconnected: true })); }
    };
    es.onmessage = (m) => { const ev = JSON.parse(m.data) as DualEvent; listeners.forEach((l) => l(ev)); };
    es.onerror = () => { es.close(); dropped = true; setDown(true); setTimeout(connect, 1500); };
  };
  connect();

  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', () => listeners.forEach((l) => l({ type: 'system-theme', dark: mq.matches })));

  const names = ['init', 'session', 'create', 'update', 'remove', 'send', 'stop', 'next', 'btw', 'regenerate', 'settings', 'limits', 'saveImage', 'codexModels', 'updateStatus', 'updateCheck', 'updateDownload', 'updateInstall', 'updateCancel', 'updateLater', 'updateDismiss', 'updateRetry', 'saveUpload', 'openFile', 'remoteInfo', 'remoteSet', 'remoteAdd', 'remoteRemove', 'linkInfo', 'linkInvite', 'linkJoin', 'linkSet', 'linkStop', 'friendChat', 'friendSay', 'skills', 'toggleSkill', 'addSkillFolder', 'createSkill', 'removeSkill', 'refreshLimits', 'connections', 'pickFiles', 'pickFolder', 'openPath'] as const;
  const api = Object.fromEntries(names.map((n) => [n, call(n)])) as unknown as DualApi;
  api.theme = async (mode) => (mode === 'dark' ? true : mode === 'light' ? false : mq.matches);
  api.onEvent = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };
  (api as DualApi & { isWeb?: boolean }).isWeb = true;
  window.dual = api;
}

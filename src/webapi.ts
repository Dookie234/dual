// In browser-app mode there is no Electron preload, so window.dual is provided
// over HTTP (calls) + Server-Sent Events (live updates) to the local Dual server.
import type { DualApi, DualEvent } from './types';

/** URL for a saved (pasted) image, for thumbnails. Null when not available. */
export function imageUrl(file: string): string | null {
  if (!/[\\/]attachments[\\/][^\\/]+\.(png|jpe?g|gif|webp)$/i.test(file)) return null;
  const t = sessionStorage.getItem('dual-token');
  return t ? `/attachments/${encodeURIComponent(file.split(/[\\/]/).pop()!)}?t=${encodeURIComponent(t)}` : null;
}
export const IMAGE_RE = /\.(png|jpe?g|gif|webp)$/i;

export function installWebApi() {
  if (window.dual) return; // Electron preload already provided it
  const hash = new URLSearchParams(location.hash.slice(1));
  const token = hash.get('t') || sessionStorage.getItem('dual-token') || '';
  sessionStorage.setItem('dual-token', token);
  if (location.hash) history.replaceState(null, '', location.pathname); // keep the token out of the address bar

  const call = (name: string) => async (...args: unknown[]) => {
    const r = await fetch(`/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dual-Token': token }, body: JSON.stringify(args) });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(data?.error || `Request failed (${r.status})`);
    return data;
  };

  const listeners = new Set<(ev: DualEvent) => void>();
  const connect = () => {
    const es = new EventSource(`/api/events?t=${encodeURIComponent(token)}`);
    es.onmessage = (m) => { const ev = JSON.parse(m.data) as DualEvent; listeners.forEach((l) => l(ev)); };
    es.onerror = () => { es.close(); setTimeout(connect, 1500); };
  };
  connect();

  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', () => listeners.forEach((l) => l({ type: 'system-theme', dark: mq.matches })));

  const names = ['init', 'session', 'create', 'update', 'remove', 'send', 'stop', 'next', 'btw', 'regenerate', 'settings', 'limits', 'saveImage', 'codexModels', 'refreshLimits', 'connections', 'pickFiles', 'pickFolder', 'openPath'] as const;
  const api = Object.fromEntries(names.map((n) => [n, call(n)])) as unknown as DualApi;
  api.theme = async (mode) => (mode === 'dark' ? true : mode === 'light' ? false : mq.matches);
  api.onEvent = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };
  (api as DualApi & { isWeb?: boolean }).isWeb = true;
  window.dual = api;
}

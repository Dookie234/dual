import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, ExternalLink, Download } from 'lucide-react';
import { dualToken, isRemoteClient } from '../webapi';

const IMG = /\.(png|jpe?g|gif|webp|bmp)$/i;
const TEXT = /\.(txt|md|markdown|json|lua|luau|js|ts|tsx|jsx|py|cs|css|html?|xml|yml|yaml|toml|ini|cfg|log|csv|sh|ps1|bat|rbxmx|svg)$/i;

/** True for links that point at a file on the PC rather than a web page. */
export function isLocalFile(href?: string) {
  if (!href) return false;
  if (/^file:/i.test(href) || /^[A-Za-z]:[\\/]/.test(href)) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('//')) return false; // http:, mailto:, anchors
  return true; // relative: a file in the chat's folder
}
export const fileUrl = (sessionId: string, p: string, asText = false) =>
  `/files?s=${encodeURIComponent(sessionId)}&p=${encodeURIComponent(p)}&t=${encodeURIComponent(dualToken())}${asText ? '&as=text' : ''}`;
export function openFile(sessionId: string | null, p: string) {
  window.dispatchEvent(new CustomEvent('dual-file', { detail: { s: sessionId, p } }));
}

/** Shows a file an agent linked to (images and text), instead of navigating to a blank page. */
export function FileViewer() {
  const [f, setF] = useState<{ s: string | null; p: string } | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const on = (e: Event) => { setF((e as CustomEvent).detail); setText(null); setErr(''); };
    window.addEventListener('dual-file', on);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setF(null); };
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('dual-file', on); window.removeEventListener('keydown', esc); };
  }, []);
  const name = f ? f.p.split(/[\\/]/).pop() || f.p : '';
  const kind = !f ? '' : IMG.test(f.p) ? 'img' : TEXT.test(f.p) ? 'text' : 'other';
  useEffect(() => {
    if (!f) return;
    if (!f.s) { setErr("This file is on your friend's PC, so it can't be opened here."); return; }
    if (kind === 'img') return;
    // check it exists (and read text files)
    fetch(fileUrl(f.s, f.p, true)).then(async (r) => {
      const body = await r.text();
      if (!r.ok) return setErr(body || 'File not found.');
      if (kind === 'text') setText(body.length > 400000 ? body.slice(0, 400000) + '\n…' : body);
    }).catch(() => setErr("Couldn't reach Dual."));
  }, [f, kind]);

  return (
    <AnimatePresence>
      {f && (
        <motion.div className="modal-scrim file-scrim" onMouseDown={(e) => e.target === e.currentTarget && setF(null)}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.14 } }}>
          <motion.div className="file-view" role="dialog" aria-modal aria-label={name}
            initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }}>
            <div className="file-head">
              <span className="file-name" title={f.p}>{name}</span>
              {f.s && !isRemoteClient() && <button className="icon-btn press" title="Open on this PC" aria-label="Open on this PC" onClick={() => window.dual.openFile(f.s!, f.p).catch((e) => setErr((e as Error).message))}><ExternalLink /></button>}
              {f.s && kind === 'other' && !err && isRemoteClient() && <a className="icon-btn press" href={fileUrl(f.s, f.p)} download={name} aria-label="Download"><Download /></a>}
              <button className="icon-btn press" aria-label="Close" onClick={() => setF(null)}><X /></button>
            </div>
            <div className="file-body">
              {err ? <p className="file-msg">{err}</p>
                : kind === 'img' ? <img src={fileUrl(f.s!, f.p)} alt={name} onError={() => setErr(`Couldn't load ${name}. It may have been moved or deleted.`)} />
                : kind === 'text' ? (text == null ? <p className="file-msg">Loading…</p> : <pre>{text}</pre>)
                : <p className="file-msg">{isRemoteClient() ? 'This kind of file can\'t be shown here. Use the download button.' : 'This kind of file can\'t be shown in Dual. Use the open button to open it on this PC.'}</p>}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

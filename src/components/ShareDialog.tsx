import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, LogIn, Radio, X } from 'lucide-react';
import { useStore } from '../store';
import type { ShareInfo } from '../types';
import { EASE_EMPH, Switch } from './ui';

const STATUS: Record<string, string> = {
  waiting: 'Waiting for your friend to join',
  connecting: 'Connecting…',
  offline: 'Not connected. Trying again…',
  ended: 'Sharing ended',
};

function NameField() {
  const settings = useStore((s) => s.settings);
  const save = useStore((s) => s.saveSettings);
  const [v, setV] = useState(settings?.displayName || '');
  return (
    <label className="share-toggle" style={{ alignItems: 'center' }}>
      <div><div>Your name</div><div className="hint">What your friend sees next to your messages.</div></div>
      <input className="input" style={{ width: 170 }} value={v} maxLength={24} placeholder="Your name"
        onChange={(e) => setV(e.target.value)} onBlur={() => v !== (settings?.displayName || '') && save({ displayName: v.trim() })}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    </label>
  );
}

export function ShareDialog() {
  const open = useStore((s) => s.ui.shareOpen);
  const setUi = useStore((s) => s.setUi);
  const activeId = useStore((s) => s.activeId);
  const share = useStore((s) => (s.activeId ? s.meta[s.activeId]?.share : undefined));
  const hasMessages = useStore((s) => !!(s.activeId && s.messages[s.activeId]?.length));
  const named = useStore((s) => !!s.settings?.displayName?.trim());
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const close = () => setUi({ shareOpen: false });

  // refresh whenever the chat's share state changes (friend joins, connection drops…)
  useEffect(() => {
    if (!open) return;
    setErr('');
    if (activeId) window.dual.shareInfo(activeId).then(setInfo).catch(() => setInfo(null)); else setInfo(null);
  }, [open, activeId, share?.status, share?.peerName, share?.answerPeer, share?.peerEdits, share?.role]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    requestAnimationFrame(() => card.current?.querySelector<HTMLElement>('button, input')?.focus());
    return () => window.removeEventListener('keydown', k);
  }, [open]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await fn(); } catch (e) { setErr((e as Error).message.replace(/^Error:\s*/, '')); } finally { setBusy(false); }
  };
  const start = () => run(async () => {
    let id = activeId;
    if (!id) id = await useStore.getState().newSession();
    setInfo(await window.dual.shareStart(id!));
  });
  const join = () => run(async () => {
    const id = await window.dual.shareJoin(code);
    setCode('');
    await useStore.getState().open(id);
  });
  const set = (patch: { answerPeer?: boolean; peerEdits?: boolean }) => activeId && run(async () => setInfo(await window.dual.shareSet(activeId, patch)));
  const stop = () => activeId && run(async () => setInfo(await window.dual.shareStop(activeId)));
  const copy = async () => {
    if (!info?.code) return;
    await navigator.clipboard.writeText(info.code);
    setCopied(true); setTimeout(() => setCopied(false), 1600);
  };

  const shared = !!info?.shared;
  const host = info?.role === 'host';
  const peer = info?.peerName || 'your friend';
  const connected = info?.status === 'connected';

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}>
          <motion.div ref={card} className="share-modal" role="dialog" aria-modal="true" aria-labelledby="share-t"
            initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.15 } }}
            transition={{ duration: 0.3, ease: EASE_EMPH }}>
            <button className="icon-btn press modal-close" aria-label="Close" onClick={close}><X /></button>
            <h2 id="share-t">Shared chat</h2>
            <p className="sub">Chat live with a friend over Tailscale. You both see every message, and both of your Claude and Codex agents join in. Each agent runs on its owner's PC.</p>

            {shared ? (
              <>
                <section>
                  <div className="share-status" role="status">
                    <span className={`dot${connected ? ' on' : info?.status === 'ended' ? '' : ' wait'}`} />
                    <span>{connected ? (host ? `${peer} is connected` : `Connected to ${peer}'s chat`) : STATUS[info?.status || 'waiting']}</span>
                  </div>
                  {!connected && info?.lastError && <div className="share-note">{info.lastError}</div>}
                  {host && info?.code && (
                    <>
                      <div className="share-note">Send this invite code to your friend. In their Dual: Shared chat → Join.</div>
                      <div className="share-code">{info.code}</div>
                      <div className="row"><button className="btn secondary press" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy invite code'}</button></div>
                    </>
                  )}
                  {host && !info?.code && <div className="share-err">{info?.error || 'Tailscale is not connected on this PC.'}</div>}
                </section>
                <section>
                  <h3>Your agents</h3>
                  <div className="share-toggle">
                    <div><div>Answer {peer}'s messages</div><div className="hint">When {peer} writes, your Claude and Codex reply too.</div></div>
                    <Switch on={info?.answerPeer !== false} onChange={(v) => set({ answerPeer: v })} label={`Answer ${peer}'s messages`} />
                  </div>
                  <div className="share-toggle">
                    <div><div>Let {peer} make your agents edit files</div><div className="hint">Off: when {peer} asks, your agents can read and reply, but not change files or run commands that change things on your PC.</div></div>
                    <Switch on={!!info?.peerEdits} onChange={(v) => set({ peerEdits: v })} label={`Let ${peer} make your agents edit files`} />
                  </div>
                </section>
                <section>
                  <NameField />
                  <div className="row"><button className="btn secondary press" disabled={busy} onClick={stop}>{host ? 'Stop sharing' : 'Leave chat'}</button></div>
                </section>
              </>
            ) : (
              <>
                <section><NameField /></section>
                <section>
                  <h3><Radio size={14} style={{ verticalAlign: -2, marginRight: 6 }} />Share {hasMessages ? 'this chat' : 'a new chat'}</h3>
                  <div className="share-note">You host it: your friend connects to your PC. Both of you need Tailscale on and the same tailnet. If your friend can't connect (for example a school PC blocking incoming connections), let them host instead.</div>
                  {info && !info.tailscale && <div className="share-err">Tailscale isn't connected on this PC. Open Tailscale and sign in first.</div>}
                  <div className="row"><button className="btn primary press" disabled={busy || !named} onClick={start}>Create invite code</button></div>
                </section>
                <section>
                  <h3><LogIn size={14} style={{ verticalAlign: -2, marginRight: 6 }} />Join a friend's chat</h3>
                  <div className="row">
                    <input className="input" placeholder="Paste the invite code (dual-…)" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && code.trim() && join()} aria-label="Invite code" />
                    <button className="btn secondary press" disabled={busy || !code.trim() || !named} onClick={join}>Join</button>
                  </div>
                </section>
              </>
            )}
            {err && <div className="share-err" role="alert">{err}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

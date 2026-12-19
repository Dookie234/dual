import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Eye, LogIn, MessagesSquare, Radio, X } from 'lucide-react';
import { useStore } from '../store';
import type { LinkInfo } from '../types';
import { EASE_EMPH, Switch } from './ui';

const STATUS: Record<string, string> = {
  waiting: 'Waiting for your friend to connect',
  connecting: 'Connecting…',
  offline: 'Not connected. Trying again…',
  ended: 'The link was ended',
};

function NameField() {
  const settings = useStore((s) => s.settings);
  const save = useStore((s) => s.saveSettings);
  const [v, setV] = useState(settings?.displayName || '');
  return (
    <label className="share-toggle">
      <div><div>Your name</div><div className="hint">What your friend sees for you and your agents.</div></div>
      <input className="input" style={{ width: 170 }} value={v} maxLength={24} placeholder="Your name"
        onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() !== (settings?.displayName || '') && save({ displayName: v.trim() })}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    </label>
  );
}

function Toggle({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="share-toggle">
      <div><div>{label}</div><div className="hint">{hint}</div></div>
      <Switch on={on} onChange={onChange} label={label} />
    </div>
  );
}

/** Link your Dual with a friend's: see each other's chats, and let your agents ask each other. */
export function ShareDialog() {
  const open = useStore((s) => s.ui.shareOpen);
  const setUi = useStore((s) => s.setUi);
  const info = useStore((s) => s.link);
  const named = useStore((s) => !!s.settings?.displayName?.trim());
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const close = () => setUi({ shareOpen: false });
  const setInfo = (link: LinkInfo) => useStore.setState({ link });

  useEffect(() => {
    if (!open) return;
    setErr(''); setConfirmStop(false);
    window.dual.linkInfo().then(setInfo).catch(() => {});
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    requestAnimationFrame(() => card.current?.querySelector<HTMLElement>('input, button:not(.modal-close)')?.focus());
    return () => window.removeEventListener('keydown', k);
  }, [open]);

  const run = async (fn: () => Promise<LinkInfo | void>) => {
    setBusy(true); setErr('');
    try { const r = await fn(); if (r) setInfo(r); } catch (e) { setErr((e as Error).message.replace(/^Error:\s*/, '')); } finally { setBusy(false); }
  };
  const copy = async () => {
    if (!info?.code) return;
    await navigator.clipboard.writeText(info.code);
    setCopied(true); setTimeout(() => setCopied(false), 1600);
  };
  const stop = () => { if (!confirmStop) return setConfirmStop(true); run(() => window.dual.linkStop()); setConfirmStop(false); };

  const linked = !!info?.linked && info.status !== 'off';
  const host = info?.role === 'host';
  const peer = info?.peerName || 'your friend';
  const connected = info?.status === 'connected';

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}>
          <motion.div ref={card} className="share-modal" role="dialog" aria-modal="true" aria-labelledby="link-t"
            initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.15 } }}
            transition={{ duration: 0.3, ease: EASE_EMPH }}>
            <button className="icon-btn press modal-close" aria-label="Close" onClick={close}><X /></button>
            <h2 id="link-t">Link with a friend</h2>
            <p className="sub">Connect your Dual to a friend's over Tailscale. You each keep your own chats and agents. You see each other's chats live, and your agents can read them and ask each other questions.</p>

            {linked ? (
              <>
                <section>
                  <div className="share-status" role="status">
                    <span className={`dot${connected ? ' on' : info?.status === 'ended' ? '' : ' wait'}`} />
                    <span>{connected ? `Linked with ${peer}` : STATUS[info?.status || 'waiting']}</span>
                  </div>
                  {!connected && info?.lastError && <div className="share-note">{info.lastError}</div>}
                  {host && !connected && info?.code && (
                    <>
                      <div className="share-note">Send this invite code to your friend. In their Dual: radio icon, then Join.</div>
                      <div className="share-code">{info.code}</div>
                      <div className="row"><button className="btn secondary press" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy invite code'}</button></div>
                    </>
                  )}
                  {host && !info?.code && <div className="share-err">{info?.error || 'Tailscale is not connected on this PC.'}</div>}
                  {connected && <div className="share-note">{info!.chats.length ? `${peer}'s ${info!.chats.length} chat${info!.chats.length > 1 ? 's are' : ' is'} in your sidebar.` : `${peer} isn't sharing any chats.`}</div>}
                </section>
                <section>
                  <h3><Eye />What {peer} can see and do</h3>
                  <Toggle label={`Let ${peer} see my chats`} hint="All your chats, older ones too, live and read-only. Your files, attachments and command output stay on your PC." on={info!.seeMine} onChange={(v) => run(() => window.dual.linkSet({ seeMine: v }))} />
                  <Toggle label={`Let ${peer} and their agents talk to my agents`} hint={`${peer} can write in your chats, and their agents can ask yours. You see it all in your chat.`} on={info!.agentsAsk} onChange={(v) => run(() => window.dual.linkSet({ agentsAsk: v }))} />
                  <Toggle label="…and let my agents edit files to answer" hint="Off: your agents can read files and reply, but not change anything on your PC." on={info!.peerEdits} onChange={(v) => run(() => window.dual.linkSet({ peerEdits: v }))} />
                </section>
                <section>
                  <h3><MessagesSquare />My agents</h3>
                  <Toggle label={`Use ${peer}'s chats`} hint={`Your Claude and Codex can read ${peer}'s chats and ask ${peer}'s agents questions.`} on={info!.useFriend} onChange={(v) => run(() => window.dual.linkSet({ useFriend: v }))} />
                </section>
                <section>
                  <NameField />
                  <div className="row"><button className="btn secondary press" disabled={busy} onClick={stop} style={confirmStop ? { color: 'var(--err)' } : undefined}>{confirmStop ? 'Click again to disconnect' : 'Disconnect'}</button></div>
                  <div className="share-note">Disconnecting deletes the copies of {peer}'s chats from this PC.</div>
                </section>
              </>
            ) : (
              <>
                <section><NameField /></section>
                <section>
                  <h3><Radio />Invite your friend</h3>
                  <div className="share-note">You host the link and your friend connects to your PC. Both of you need Tailscale on, in the same tailnet. If they can't connect (for example a school PC that blocks incoming connections), let them invite you instead.</div>
                  {info && !info.tailscale && <div className="share-err">Tailscale isn't connected on this PC. Open Tailscale and sign in first.</div>}
                  <div className="row"><button className="btn primary press" disabled={busy || !named} onClick={() => run(() => window.dual.linkInvite())}>Create invite code</button></div>
                </section>
                <section>
                  <h3><LogIn />Join your friend</h3>
                  <div className="row">
                    <input className="input" placeholder="Paste the invite code (dual-…)" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && code.trim() && named && run(() => window.dual.linkJoin(code))} aria-label="Invite code" />
                    <button className="btn secondary press" disabled={busy || !code.trim() || !named} onClick={() => run(async () => { const r = await window.dual.linkJoin(code); setCode(''); return r; })}>Join</button>
                  </div>
                </section>
                {!named && <div className="share-note">Add your name above first.</div>}
              </>
            )}
            {err && <div className="share-err" role="alert">{err}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

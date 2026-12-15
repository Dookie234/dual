// The update dialog. It only visualizes the backend updater's state (store.update, pushed over
// events); every button calls the backend, which decides what really happens.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Copy, Check } from 'lucide-react';
import { useStore } from '../store';
import type { UpdateStatus } from '../types';
import { UpdateLogo } from './UpdateLogo';
import { UpdateProgress } from './UpdateProgress';
import { AnimatedPercentage } from './AnimatedPercentage';
import { StageText } from './StageText';

const EMPH = [0.333, 0, 0, 1] as const;

function mb(bytes: number) {
  const v = bytes / (1024 * 1024);
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} MB`;
}
function speed(bps: number) {
  const v = bps / (1024 * 1024);
  return v >= 1 ? `${v.toFixed(1)} MB/s` : `${Math.max(1, Math.round(bps / 1024))} KB/s`;
}
function eta(s: number) {
  if (s < 10) return 'A few seconds remaining';
  if (s < 60) return `About ${Math.round(s / 5) * 5} seconds remaining`;
  const m = Math.round(s / 60);
  return `About ${m} minute${m === 1 ? '' : 's'} remaining`;
}

interface StageCopy { title: string; body: string }
function copyFor(u: UpdateStatus, slow: boolean): StageCopy {
  const t = u.targetVersion;
  switch (u.stage) {
    case 'checking': return { title: 'Checking for updates', body: 'Looking for the latest version of Dual.' };
    case 'none': return { title: "You're up to date", body: 'You have the latest version of Dual.' };
    case 'available': return { title: 'A new version is available', body: `Dual ${t} is ready to install.` };
    case 'downloading': return { title: 'Updating Dual', body: "We're getting the latest version ready for you." };
    case 'verifying': return { title: 'Verifying update', body: 'Checking the downloaded files before installation.' };
    case 'ready':
      if (u.waitingForIdle) return { title: 'Update ready', body: 'Dual will restart as soon as the agents finish their current turn.' };
      if (u.busy) return { title: 'Update ready', body: 'Dual can restart once your current session finishes.' };
      return { title: 'Update ready', body: `Dual ${t} has been downloaded. Restart to finish updating.` };
    case 'installing': return slow
      ? { title: 'Installing update', body: "This is taking longer than usual. If Dual doesn't come back, open it from the Start menu." }
      : { title: 'Installing update', body: 'Dual will restart automatically when everything is ready.' };
    case 'completed': return { title: "You're up to date", body: 'Dual is ready with the latest improvements.' };
    case 'failed': return { title: "Update couldn't be completed", body: `${u.errorMessage || 'Something went wrong.'}${u.currentStillAvailable && u.category !== 'source' ? ' Your current version is still available.' : ''}` };
    case 'cancelled': return { title: 'Update cancelled', body: 'Nothing was changed. You can update any time from Settings.' };
    default: return { title: '', body: '' };
  }
}

/** Animates its height to fit the content, so the dialog grows and shrinks smoothly between stages. */
function AutoHeight({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<number | 'auto'>('auto');
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <motion.div animate={{ height: h }} initial={false} transition={{ duration: 0.28, ease: EMPH }} style={{ overflow: 'hidden' }}>
      <div ref={inner}>{children}</div>
    </motion.div>
  );
}

export function UpdateDialog() {
  const u = useStore((s) => s.update);
  const offline = useStore((s) => s.offline);
  const [details, setDetails] = useState(false);
  const [copied, setCopied] = useState(false);
  const [slow, setSlow] = useState(false);
  const [pending, setPending] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const prevFocus = useRef<Element | null>(null);

  const open = !!u && u.visible && u.stage !== 'idle';
  const stage = u?.stage;

  // installing: the server restarts. If it hasn't come back after 90 s, say so honestly.
  useEffect(() => {
    setSlow(false);
    if (stage !== 'installing') return;
    const t = setTimeout(() => setSlow(true), 90000);
    return () => clearTimeout(t);
  }, [stage]);
  useEffect(() => { setDetails(false); setCopied(false); setPending(false); }, [stage]);

  // focus: move into the dialog on open, restore on close
  useEffect(() => {
    if (open) {
      prevFocus.current = document.activeElement;
      const t = setTimeout(() => dialog.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus() ?? dialog.current?.focus(), 60);
      return () => clearTimeout(t);
    }
    (prevFocus.current as HTMLElement | null)?.focus?.();
  }, [open]);
  useEffect(() => { if (open) dialog.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(); }, [stage, open]);

  if (!u) return <AnimatePresence />;

  const run = async (fn: () => Promise<unknown>) => {
    if (pending) return;
    setPending(true);
    try { await fn(); } catch (e) { useStore.getState().toast('error', (e as Error).message); setPending(false); }
  };
  const api = window.dual;
  const close = () => {
    if (stage === 'available' || stage === 'ready') return run(() => api.updateLater());
    if (stage === 'none' || stage === 'completed' || stage === 'failed' || stage === 'cancelled') return run(() => api.updateDismiss());
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key === 'Tab' && dialog.current) { // keep focus inside the dialog
      const items = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled])')];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  const c = copyFor(u, slow);
  const showProgress = stage === 'downloading' || stage === 'verifying' || stage === 'installing' || (stage === 'ready' && u.waitingForIdle);
  const progressValue = stage === 'verifying' ? 1 : stage === 'downloading' ? u.progress : undefined;
  const progressLabel = stage === 'downloading' ? 'Downloading update' : stage === 'verifying' ? 'Verifying download' : stage === 'installing' ? (offline ? 'Restarting Dual' : 'Installing') : 'Waiting for the agents';
  const versions = u.targetVersion && u.targetVersion !== u.currentVersion ? `${u.currentVersion} → ${u.targetVersion}` : '';
  const techText = `Dual update ${u.currentVersion}${u.targetVersion ? ` → ${u.targetVersion}` : ''}\nStage: failed (${u.category || 'unknown'})\n${u.details || ''}`;

  return (
    <AnimatePresence>
      {open && (
        <motion.div key="up-overlay" className="up-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.18 } }} exit={{ opacity: 0, transition: { duration: 0.16, delay: 0.02 } }}>
          <motion.div
            ref={dialog}
            className="up-dialog"
            role="dialog" aria-modal="true" aria-labelledby="up-title" aria-describedby="up-body" tabIndex={-1}
            onKeyDown={onKeyDown}
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.28, ease: EMPH } }}
            exit={{ opacity: 0, scale: 0.98, y: 4, transition: { duration: 0.15, ease: [0.4, 0, 1, 1] } }}
          >
            <AutoHeight>
              <div className="up-inner">
                <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, delay: 0.03, ease: EMPH }}>
                  <UpdateLogo stage={u.stage} progress={u.progress} />
                </motion.div>

                <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.045, ease: EMPH }}>
                  <StageText k={c.title} className="up-title-wrap"><h2 id="up-title" className="up-title">{c.title}</h2></StageText>
                  <StageText k={c.body} className="up-body-wrap"><p id="up-body" className="up-body">{c.body}</p></StageText>
                </motion.div>
                {/* screen readers hear each new stage once */}
                <div className="sr-only" aria-live="polite">{c.title}. {c.body}</div>

                {showProgress && (
                  <motion.div className="up-progress-block" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, delay: 0.075, ease: EMPH }}>
                    <UpdateProgress value={progressValue} label={progressLabel} tone={stage === 'downloading' || stage === 'installing' || stage === 'ready' ? 'active' : 'done'} />
                    <div className="up-progress-row">
                      <StageText k={progressLabel} className="up-status"><span>{progressLabel}</span></StageText>
                      {typeof progressValue === 'number' && <AnimatedPercentage value={progressValue * 100} />}
                    </div>
                    {stage === 'downloading' && (
                      <div className="up-stats">
                        <span>
                          {u.totalBytes ? `${mb(u.downloadedBytes || 0)} of ${mb(u.totalBytes)}` : `${mb(u.downloadedBytes || 0)} downloaded`}
                          {u.bytesPerSecond ? ` · ${speed(u.bytesPerSecond)}` : ''}
                        </span>
                        <span>{u.estimatedSecondsRemaining ? eta(u.estimatedSecondsRemaining) : ' '}</span>
                      </div>
                    )}
                  </motion.div>
                )}

                {stage === 'available' && !!u.notes?.length && (
                  <div className="up-notes">
                    <div className="up-notes-label">What's new</div>
                    <ul>{u.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                  </div>
                )}

                {stage === 'ready' && u.busy && !u.waitingForIdle && (
                  <p className="up-hint">Restarting now stops the agents' current turn. Your chats are saved.</p>
                )}

                {stage === 'failed' && (
                  <AnimatePresence initial={false}>
                    {details && (
                      <motion.div className="up-details" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2, ease: EMPH }}>
                        <pre>{techText}</pre>
                        <button className="up-copy press" onClick={() => { navigator.clipboard.writeText(techText).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); }}>
                          {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy details'}
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                )}

                <Actions u={u} pending={pending} run={run} close={close} details={details} setDetails={setDetails} />

                {(versions || stage === 'completed' || stage === 'none' || stage === 'downloading' || stage === 'installing') && (
                  <div className="up-footer">
                    <div className="up-rule" />
                    {stage === 'completed' || stage === 'none'
                      ? <span className="mono">Version {u.currentVersion}</span>
                      : versions && <span className="mono">{versions}</span>}
                    {(stage === 'downloading' || stage === 'verifying') && <span>Dual will restart to finish the update.</span>}
                  </div>
                )}
              </div>
            </AutoHeight>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Actions({ u, pending, run, close, details, setDetails }: {
  u: UpdateStatus; pending: boolean; run: (fn: () => Promise<unknown>) => void; close: () => void; details: boolean; setDetails: (v: boolean) => void;
}) {
  const api = window.dual;
  const primary = (label: string, fn: () => Promise<unknown>) => <button className="up-btn primary press" data-autofocus disabled={pending} onClick={() => run(fn)}>{label}</button>;
  const secondary = (label: string, fn: () => Promise<unknown>) => <button className="up-btn secondary press" disabled={pending} onClick={() => run(fn)}>{label}</button>;
  const quiet = (label: string, fn: () => void, autofocus = false) => <button className="up-link press" data-autofocus={autofocus || undefined} disabled={pending} onClick={fn}>{label}</button>;

  let body: ReactNode = null;
  switch (u.stage) {
    case 'available':
      body = <>{primary('Update now', () => api.updateDownload())}{quiet('Later', close)}</>; break;
    case 'downloading':
      body = u.canCancel ? quiet('Cancel', () => run(() => api.updateCancel()), true) : null; break;
    case 'ready':
      body = u.waitingForIdle
        ? <>{secondary('Restart now', () => api.updateInstall('now'))}{quiet('Later', close)}</>
        : u.busy
          ? <>{primary('Restart after current task', () => api.updateInstall('after'))}{secondary('Restart now', () => api.updateInstall('now'))}{quiet('Later', close)}</>
          : <>{primary('Restart now', () => api.updateInstall('now'))}{quiet('Later', close)}</>;
      break;
    case 'completed': body = primary('Continue', () => api.updateDismiss()); break;
    case 'none': case 'cancelled': body = primary('Done', () => api.updateDismiss()); break;
    case 'failed':
      body = <>
        {u.category === 'source' ? primary('Close', () => api.updateDismiss()) : primary('Try again', () => api.updateRetry())}
        {u.category !== 'source' && quiet('Continue using Dual', close)}
        {u.details && quiet(details ? 'Hide technical details' : 'View technical details', () => setDetails(!details))}
      </>;
      break;
    default: body = null;
  }
  if (!body) return null;
  return <div className="up-actions">{body}</div>;
}

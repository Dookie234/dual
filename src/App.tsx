import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { PanelLeft, PanelRight, Radio, Settings as SettingsIcon , Loader2 } from 'lucide-react';
import { ShareDialog } from './components/ShareDialog';
import { FileViewer } from './components/FileViewer';
import { isRemoteClient, androidApp } from './webapi';
import { useStore } from './store';
import { Sidebar } from './components/Sidebar';
import { Conversation } from './components/Conversation';
import { ActivityPanel } from './components/ActivityPanel';
import { SettingsModal } from './components/SettingsModal';
import { UpdateDialog } from './updater/UpdateDialog';
import { EASE_EMPH, Logo, Toasts } from './components/ui';

function useWidth() {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return w;
}

export default function App() {
  const offline = useStore((s) => s.offline);
  // while an update installs, the server restarts on purpose: the update dialog explains it instead
  const updating = useStore((s) => s.update?.visible && s.update.stage === 'installing');
  const ready = useStore((s) => s.ready);
  const settings = useStore((s) => s.settings);
  const ui = useStore((s) => s.ui);
  const setUi = useStore((s) => s.setUi);
  const activeTitle = useStore((s) => (s.activeId ? s.meta[s.activeId]?.title : undefined));
  const link = useStore((s) => s.link);
  const friendTitle = useStore((s) => (s.friendActive ? s.link?.chats.find((c) => c.id === s.friendActive)?.title : undefined));
  const width = useWidth();
  const sideOverlay = width < 900;
  const actOverlay = width < 1200;
  const firstTheme = useRef(true);

  // While an update installs, keep asking: as soon as the new version answers, init() reloads into it.
  const installing = useStore((s) => s.update?.stage === 'installing');
  useEffect(() => {
    if (!installing) return;
    const t = setInterval(() => { useStore.getState().init().catch(() => {}); }, 2000);
    return () => clearInterval(t);
  }, [installing]);

  // Dual Remote (Android): tell the app what is running, for its status-bar chip and "done" notifications,
  // and let a tapped notification open its chat.
  useEffect(() => {
    const a = androidApp();
    if (!ready || !a || !a.status) return;
    (window as unknown as { __dualOpen?: (id: string) => void }).__dualOpen = (id) => { useStore.getState().open(id); useStore.getState().setUi({ sidebar: false, settingsOpen: false }); };
    let last = '';
    const send = () => {
      const list = useStore.getState().sessions;
      const json = JSON.stringify({
        running: list.filter((s) => s.running).map((s) => ({ id: s.id, title: s.title || 'New session' })),
        recent: list.slice(0, 30).map((s) => ({ id: s.id, title: s.title || 'New session', preview: (s.preview || '').slice(0, 300) })),
      });
      if (json !== last) { last = json; try { a.status!(json); } catch { /* app went away */ } }
    };
    send();
    return useStore.subscribe((st, prev) => { if (st.sessions !== prev.sessions) send(); });
  }, [ready]);

  // Phones: keep the app inside the visible area when the keyboard opens (iPhone pans the page up
  // instead of resizing it), and close the keyboard when you scroll the chat up while typing.
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const sync = () => {
      if (!vv) return;
      const moved = vv.height < window.innerHeight - 1 || vv.offsetTop > 0.5;
      if (moved) { root.style.setProperty('--vv-h', vv.height + 'px'); root.style.setProperty('--vv-top', vv.offsetTop + 'px'); }
      else { root.style.removeProperty('--vv-h'); root.style.removeProperty('--vv-top'); }
    };
    vv?.addEventListener('resize', sync); vv?.addEventListener('scroll', sync); sync();
    let y0 = 0, armed = false;
    const typing = () => { const el = document.activeElement as HTMLElement | null; return !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'checkbox')); };
    const start = (e: TouchEvent) => { armed = typing() && !(e.target as Element).closest?.('.composer, .friend-composer-row, input, textarea'); y0 = e.touches[0]?.clientY ?? 0; };
    const move = (e: TouchEvent) => {
      if (!armed) return;
      // finger moving down = scrolling up through the chat
      if ((e.touches[0]?.clientY ?? 0) - y0 > 18) { armed = false; (document.activeElement as HTMLElement | null)?.blur(); }
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: true });
    return () => {
      vv?.removeEventListener('resize', sync); vv?.removeEventListener('scroll', sync);
      document.removeEventListener('touchstart', start); document.removeEventListener('touchmove', move);
    };
  }, []);

  const [unpaired, setUnpaired] = useState(false);
  useEffect(() => {
    const onUnpaired = () => setUnpaired(true);
    window.addEventListener('dual-unpaired', onUnpaired);
    const off = window.dual.onEvent((ev) => useStore.getState().apply(ev));
    useStore.getState().init().catch(() => {});
    return () => { off(); window.removeEventListener('dual-unpaired', onUnpaired); };
  }, []);

  // theme / density / motion on <html>, with an animated (not flashing) theme switch
  useEffect(() => {
    const root = document.documentElement;
    if (!firstTheme.current) { root.classList.add('theme-anim'); setTimeout(() => root.classList.remove('theme-anim'), 400); }
    firstTheme.current = false;
    root.dataset.theme = ui.dark ? 'dark' : 'light';
  }, [ui.dark]);
  useEffect(() => {
    if (!settings) return;
    document.documentElement.dataset.density = settings.density;
    document.documentElement.dataset.reduced = String(settings.reducedMotion);
    document.title = settings.appName;
  }, [settings]);

  // collapse panels when the window gets narrow
  useEffect(() => { if (sideOverlay) setUi({ sidebar: false }); }, [sideOverlay, setUi]);
  useEffect(() => { if (actOverlay) setUi({ activity: false }); }, [actOverlay, setUi]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'n') { e.preventDefault(); useStore.getState().newSession(); }
      else if (key === ',') { e.preventDefault(); setUi({ settingsOpen: true }); }
      else if (key === 'b') { e.preventDefault(); setUi({ sidebar: !useStore.getState().ui.sidebar }); }
      else if (key === 'j') { e.preventDefault(); setUi({ activity: !useStore.getState().ui.activity }); }
      else if (key === 'k') { e.preventDefault(); setUi({ sidebar: true }); setTimeout(() => document.getElementById('session-search')?.focus(), 50); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [setUi]);

  if (unpaired) return (
    <div className="unpaired">
      <div className="unpaired-card">
        <h1>This phone isn't paired</h1>
        <p>On your PC, open Dual and go to <b>Settings → Remote</b>, then tap <b>Show QR code</b> and scan it{androidApp() ? '' : ' with your camera'}. If you removed this phone there, pair it again the same way.</p>
        {androidApp() && <button className="btn primary press" onClick={() => androidApp()!.rescan()}>Scan QR code</button>}
      </div>
    </div>
  );

  if (!ready || !settings) return <div className="app" />;
  const panel = { duration: 0.32, ease: EASE_EMPH };


  return (
    <MotionConfig reducedMotion={settings.reducedMotion ? 'always' : 'user'}>
      <div className="app">
        <header className={`titlebar${navigator.userAgent.includes('Windows') && !(window.dual as { isWeb?: boolean }).isWeb ? ' win' : ''}`}>
          <button className="icon-btn press" aria-label="Toggle sidebar (Ctrl+B)" title="Toggle sidebar (Ctrl+B)" onClick={() => setUi({ sidebar: !ui.sidebar })}><PanelLeft /></button>
          <div className="brand"><Logo size={20} /><span>{settings.appName}</span></div>
          <div className="title-center">
            {friendTitle ? <><span className="t">{friendTitle}</span><span className="sep">·</span><span>{link?.peerName}'s chat</span></> : activeTitle && activeTitle !== 'New session' ? <><span className="t">{activeTitle}</span><span className="sep">·</span></> : null}
            {!friendTitle && 
            <span>Claude × Codex</span>}
          </div>
          <div className="spacer" />
          <button className="icon-btn press has-dot" aria-label="Link with a friend" title={link?.linked ? (link.status === 'connected' ? `Linked with ${link.peerName}` : 'Friend link (not connected)') : 'Link with a friend'} onClick={() => setUi({ shareOpen: true })}>
            <Radio />{link?.linked && <span className={`share-dot${link.status === 'connected' ? ' on' : ''}`} />}
          </button>
          <button className={`icon-btn press${ui.activity ? ' on' : ''}`} aria-label="Toggle activity panel (Ctrl+J)" title="Activity (Ctrl+J)" onClick={() => setUi({ activity: !ui.activity })}><PanelRight /></button>
          <button className="icon-btn press" aria-label="Settings (Ctrl+,)" title="Settings (Ctrl+,)" onClick={() => setUi({ settingsOpen: true })}><SettingsIcon /></button>
        </header>

        <div className="body">
          {sideOverlay ? (
            <AnimatePresence>
              {ui.sidebar && <motion.div key="s-scrim" className="scrim" onClick={() => setUi({ sidebar: false })} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.22 } }} />}
              {ui.sidebar && (
                <motion.div key="s-panel" style={{ position: 'absolute', inset: '0 auto 0 0', zIndex: 40, width: width < 560 ? 'min(86vw, 340px)' : 'var(--sidebar-w)' }} initial={{ x: '-105%' }} animate={{ x: 0 }} exit={{ x: '-105%', transition: { duration: 0.22, ease: [0.3, 0, 0.8, 0.15] } }} transition={panel}>
                  <Sidebar overlay />
                </motion.div>
              )}
            </AnimatePresence>
          ) : (
            <motion.div className="sidebar-wrap" initial={false} animate={{ width: ui.sidebar ? 248 : 0, opacity: ui.sidebar ? 1 : 0 }} transition={panel}>
              <Sidebar overlay={false} />
            </motion.div>
          )}

          <main className="main"><Conversation /></main>

          {actOverlay ? (
            <AnimatePresence>
              {ui.activity && <motion.div key="a-scrim" className="scrim" onClick={() => setUi({ activity: false })} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}
              {ui.activity && (
                <motion.div key="a-panel" style={{ position: 'absolute', inset: width < 560 ? 'auto 0 0 0' : '0 0 0 auto', height: width < 560 ? '72%' : undefined, zIndex: 40 }}
                  initial={width < 560 ? { y: '100%' } : { x: 300 }} animate={width < 560 ? { y: 0 } : { x: 0 }} exit={width < 560 ? { y: '100%', transition: { duration: 0.2 } } : { x: 300, transition: { duration: 0.2 } }} transition={panel}>
                  <ActivityPanel overlay />
                </motion.div>
              )}
            </AnimatePresence>
          ) : (
            <motion.div className="activity-wrap" initial={false} animate={{ width: ui.activity ? 288 : 0, opacity: ui.activity ? 1 : 0 }} transition={panel}>
              <ActivityPanel overlay={false} />
            </motion.div>
          )}
        </div>
        <SettingsModal />
        <FileViewer />
      <ShareDialog />
        <Toasts />
        <UpdateDialog />
        {offline && !updating && (
          <div className="offline" role="alertdialog" aria-labelledby="offline-t">
            <div className="offline-card">
              <Loader2 className="offline-spin" />
              <h2 id="offline-t">Can't reach Dual</h2>
              {isRemoteClient()
                ? <p>Trying to reconnect… Make sure Dual is open on your PC, and Tailscale is on on both the PC and this phone.</p>
                : <p>Trying to reconnect… If Dual was closed (for example while the PC slept), close this window and open <b>Dual</b> again from the Start menu. Your chats are saved.</p>}
              {!isRemoteClient() && <button className="btn primary press" onClick={() => window.close()}>Close this window</button>}
            </div>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
